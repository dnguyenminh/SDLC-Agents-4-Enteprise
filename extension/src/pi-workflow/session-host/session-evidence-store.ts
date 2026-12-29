/**
 * SessionEvidenceStore — Accumulative evidence storage for Map-Reduce analysis.
 * Stores valuable findings (compiler errors, test failures, violations, bugs, AST symbols)
 * across turns and sessions to prevent amnesia during context compaction.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import type {
  EvidenceCategory,
  EvidenceRecord,
  NewEvidenceInput,
} from './session-evidence-types.js';
import {
  purgeSessionEvidence as purgeInternal,
  cleanupExpiredEvidenceStores as cleanupInternal,
} from './session-evidence-purge.js';

export * from './session-evidence-types.js';
export { cleanupExpiredEvidenceStores } from './session-evidence-purge.js';

export class SessionEvidenceStore {
  private readonly records: EvidenceRecord[] = [];
  private counter = 0;
  private readonly storagePath?: string;

  constructor(
    public readonly sessionId: string,
    public readonly workspaceRoot?: string
  ) {
    if (workspaceRoot && sessionId) {
      this.storagePath = path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'evidence-store.json');
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    if (!this.storagePath) return;
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = fs.readFileSync(this.storagePath, 'utf8');
        const data = JSON.parse(raw) as { records?: EvidenceRecord[]; counter?: number };
        if (Array.isArray(data.records)) {
          const recordsWithSession = data.records.map((r) => ({
            ...r,
            sessionId: r.sessionId ?? this.sessionId,
          }));
          this.records.push(...recordsWithSession);
          this.counter = data.counter ?? this.records.length;
        }
      }
    } catch (err) {
      logger.warn('[SessionEvidenceStore] failed to load from disk', { error: String(err) });
    }
  }

  private saveToDisk(): void {
    if (!this.storagePath) return;
    try {
      const dir = path.dirname(this.storagePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const payload = JSON.stringify({ records: this.records, counter: this.counter }, null, 2);
      fs.writeFileSync(this.storagePath, payload, 'utf8');
    } catch (err) {
      logger.warn('[SessionEvidenceStore] failed to save to disk', { error: String(err) });
    }
  }

  addEvidence(input: NewEvidenceInput): EvidenceRecord {
    this.counter++;
    const record: EvidenceRecord = {
      id: input.id ?? `ev-${this.counter}`,
      sessionId: input.sessionId ?? this.sessionId,
      timestamp: input.timestamp ?? Date.now(),
      category: input.category,
      title: input.title,
      description: input.description,
      ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
      ...(input.filePath ? { filePath: input.filePath } : {}),
      ...(input.lineNumber !== undefined ? { lineNumber: input.lineNumber } : {}),
      ...(input.snippet ? { snippet: input.snippet } : {}),
    };
    this.records.push(record);
    this.saveToDisk();
    return record;
  }

  getEvidence(category?: EvidenceCategory): readonly EvidenceRecord[] {
    const sessionRecords = this.records.filter((r) => r.sessionId === this.sessionId);
    return category ? sessionRecords.filter((r) => r.category === category) : [...sessionRecords];
  }

  getExemptEvidenceIds(): Set<string> {
    const ids = new Set<string>();
    for (const rec of this.records) {
      ids.add(rec.id);
      if (rec.toolCallId) ids.add(rec.toolCallId);
    }
    return ids;
  }

  clear(): void {
    this.records.length = 0;
    this.counter = 0;
    this.saveToDisk();
  }
}

const stores = new Map<string, SessionEvidenceStore>();

/**
 * SA4E-445 (S1) — SINGLE SOURCE OF TRUTH for SessionEvidenceStore keys.
 *
 * Every writer AND every reader of the store MUST resolve its key through this
 * helper. The canonical key is the owning chat TAB ID (webview UUID):
 *  - it is what the adapter passes to the stream loop (batch / synthesis /
 *    recovery readers), the eviction hook, the peer spawn/close tools and the
 *    purge lifecycle already use;
 *  - a pi `AgentSession.sessionId` is a DIFFERENT UUID (transcript id), so
 *    deriving the write key from the session object made every checkpoint land
 *    in a store no reader ever queried.
 *
 * Resolution order: explicit tabId → session.sessionId (real AgentSession) →
 * session.id (legacy callers / test doubles) → transcript file basename.
 */
export function resolveEvidenceSessionKey(input?: {
  tabId?: string;
  session?: unknown;
  getSessionFile?: () => string | undefined;
}): string | undefined {
  const tabId = input?.tabId?.trim();
  if (tabId) return tabId;
  const session = input?.session as { sessionId?: unknown; id?: unknown } | undefined;
  if (session && typeof session === 'object') {
    if (typeof session.sessionId === 'string' && session.sessionId) return session.sessionId;
    if (typeof session.id === 'string' && session.id) return session.id;
  }
  const file = input?.getSessionFile?.();
  if (!file) return undefined;
  const base = file.replace(/\\/g, '/').split('/').pop() ?? '';
  return base.replace(/\.json$/, '') || undefined;
}

export function getOrCreateEvidenceStore(sessionId: string, workspaceRoot?: string): SessionEvidenceStore {
  const existing = stores.get(sessionId);
  if (existing) return existing;
  const store = new SessionEvidenceStore(sessionId, workspaceRoot);
  stores.set(sessionId, store);
  return store;
}

export function getExemptEvidenceIds(sessionId: string, workspaceRoot?: string): Set<string> {
  const store = getOrCreateEvidenceStore(sessionId, workspaceRoot);
  return store.getExemptEvidenceIds();
}

export function querySessionEvidence(
  sessionId: string,
  category?: EvidenceCategory,
  workspaceRoot?: string
): readonly EvidenceRecord[] {
  const store = getOrCreateEvidenceStore(sessionId, workspaceRoot);
  return store.getEvidence(category);
}

/**
 * SA4E-445 item 4 — merge a peer worker's evidence into the caller's store
 * BEFORE the worker store is purged.
 *
 * Headless workers accumulate findings (compiler/test output, AST symbols,
 * bug candidates) in their OWN evidence store keyed by the worker tabId.
 * `executeSpawnParallel` purges that store right after the worker settles —
 * so the coordinator's Final Synthesis never saw the worker findings.
 *
 * This copies every source record into the target store, re-keyed to the
 * target session (id prefixed with the source session to stay unique).
 * Returns the merged records (empty when there is nothing to merge).
 */
export function mergeEvidenceInto(
  targetSessionId: string,
  sourceSessionId: string,
  workspaceRoot?: string
): EvidenceRecord[] {
  if (!targetSessionId || !sourceSessionId || targetSessionId === sourceSessionId) return [];
  const source = getOrCreateEvidenceStore(sourceSessionId, workspaceRoot).getEvidence();
  if (source.length === 0) return [];
  const target = getOrCreateEvidenceStore(targetSessionId, workspaceRoot);
  const merged: EvidenceRecord[] = [];
  for (const rec of source) {
    merged.push(
      target.addEvidence({
        id: `${sourceSessionId}:${rec.id}`,
        sessionId: targetSessionId,
        timestamp: rec.timestamp,
        category: rec.category,
        title: rec.title,
        description: rec.description,
        ...(rec.toolCallId ? { toolCallId: rec.toolCallId } : {}),
        ...(rec.filePath ? { filePath: rec.filePath } : {}),
        ...(rec.lineNumber !== undefined ? { lineNumber: rec.lineNumber } : {}),
        ...(rec.snippet ? { snippet: rec.snippet } : {}),
      })
    );
  }
  return merged;
}

export function clearEvidenceStore(sessionId: string): void {
  const store = stores.get(sessionId);
  store?.clear();
  stores.delete(sessionId);
}

export function clearAllEvidenceStores(): void {
  for (const store of stores.values()) store.clear();
  stores.clear();
}

export async function purgeSessionEvidence(
  sessionId: string,
  workspaceRoot?: string,
  kbBridge?: unknown
): Promise<void> {
  await purgeInternal(sessionId, workspaceRoot, kbBridge, (id) => clearEvidenceStore(id));
}
