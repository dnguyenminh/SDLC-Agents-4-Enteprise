/**
 * Active purge and passive TTL cleanup for SessionEvidenceStore.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import type { EvidenceKbBridge } from './session-evidence-types.js';
import { indexedKbIds } from './worker-findings-index.js';
import { clearTempKbStore } from './temp-kb-compaction-store.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import { purgeVerifiedFindingsFromKb } from '../peer/verified-findings-kb.js';
import { clearEvictedReads } from './evicted-reads-tracker.js';
import { clearCoveredReads } from './repetitive-guard-covered-tracker.js';

export const DEFAULT_EVIDENCE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

export type StoreDeleter = (sessionId: string) => void;

function removeSessionDiskDir(workspaceRoot: string, sessionId: string): void {
  const sessionDir = path.join(workspaceRoot, '.code-intel', 'sessions', sessionId);
  try {
    if (fs.existsSync(sessionDir)) {
      fs.rmSync(sessionDir, { recursive: true, force: true });
    }
  } catch (err) {
    logger.warn('[SessionEvidenceStore] failed to purge session dir', { sessionId, error: String(err) });
  }
}

/**
 * SA4E-445 v2.6 — delete EXACTLY this session's worker findings from the KB,
 * by the ids recorded in its index. (The old `mem_search("session:<id>")`
 * purge matched by free text and could delete unrelated entries.)
 * Must run BEFORE the session dir (holding the index) is removed.
 */
async function purgeWorkerFindings(sessionId: string, ids: readonly number[], bridge: EvidenceKbBridge): Promise<void> {
  for (const id of ids) {
    try {
      if (typeof bridge.callTool === 'function') await bridge.callTool('mem_delete', { id });
      else if (typeof bridge.delete === 'function') await bridge.delete(id);
    } catch (err) {
      logger.warn('[SessionEvidenceStore] failed to delete worker finding from KB', { sessionId, id, error: String(err) });
    }
  }
}
/**
 * The INTERNAL purge (4 parameters).
 *
 * SA4E-445 Z5: a worker that died half-way never wrote an index row, so its
 * `taskKbId` only lives in the AgentRunRegistry (host-owned, unforgeable).
 * It is collected HERE — inside the internal function — so the PUBLIC
 * 3-parameter wrapper and its 7 call-sites stay untouched.
 */
export async function purgeSessionEvidence(
  sessionId: string,
  workspaceRoot?: string,
  kbBridge?: unknown,
  deleter?: StoreDeleter
): Promise<void> {
  if (!sessionId) return;
  const extraTaskKbIds = getAgentRuns()
    .list({ parentTabId: sessionId })
    .map((r) => r.taskKbId)
    .filter((id): id is number => typeof id === 'number');
  // Read the KB ids synchronously BEFORE the session dir (holding the index)
  // is removed; local cleanup stays synchronous for fire-and-forget callers.
  const kbIds = kbBridge && workspaceRoot ? indexedKbIds(sessionId, workspaceRoot, extraTaskKbIds) : [];
  clearTempKbStore(sessionId);
  // SA4E-445 AA1: the evicted-read ranges belong to the purged session.
  clearEvictedReads(sessionId);
  // SA4E-445 Vòng 6 (Trụ cột 2): the covered-read counter is session-scoped.
  clearCoveredReads(sessionId);
  deleter?.(sessionId);
  if (workspaceRoot) {
    removeSessionDiskDir(workspaceRoot, sessionId);
  }
  if (kbBridge && kbIds.length > 0) {
    await purgeWorkerFindings(sessionId, kbIds, kbBridge as EvidenceKbBridge);
  }
  // B1 Phase 2 (SA4E-449): the KB mirrors of this session's host-verified
  // findings are NOT in worker-findings-index.json — they are purged by their
  // own session source prefix (verified-findings/<sessionId>/), never by free
  // text. Best-effort by contract: a KB outage leaves the entries in place.
  await purgeVerifiedFindingsFromKb(sessionId, kbBridge);
}

/**
 * Remove ONE expired session dir (best-effort).
 * @returns true when the dir was removed (the caller counts it).
 */
function removeExpiredSessionDir(fullPath: string, entryName: string, now: number, maxAgeMs: number): boolean {
  try {
    if (now - fs.statSync(fullPath).mtimeMs <= maxAgeMs) return false;
    fs.rmSync(fullPath, { recursive: true, force: true });
    return true;
  } catch (entryErr) {
    logger.warn('[SessionEvidenceStore] cleanup error on entry', { entry: entryName, error: String(entryErr) });
    return false;
  }
}

export function cleanupExpiredEvidenceStores(
  workspaceRoot?: string,
  maxAgeMs = DEFAULT_EVIDENCE_MAX_AGE_MS
): number {
  if (!workspaceRoot) return 0;
  const sessionsDir = path.join(workspaceRoot, '.code-intel', 'sessions');
  let cleaned = 0;
  try {
    if (!fs.existsSync(sessionsDir)) return 0;
    const now = Date.now();
    for (const entry of fs.readdirSync(sessionsDir, { withFileTypes: true })) {
      const fullPath = path.join(sessionsDir, entry.name);
      if (removeExpiredSessionDir(fullPath, entry.name, now, maxAgeMs)) cleaned++;
    }
  } catch (err) {
    logger.warn('[SessionEvidenceStore] cleanupExpiredEvidenceStores failed', { error: String(err) });
  }
  return cleaned;
}
