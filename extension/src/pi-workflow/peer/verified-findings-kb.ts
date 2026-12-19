/**
 * B1 Phase 2 (SA4E-449) — verified findings ↔ backend KB bridge.
 *
 * Host-verified findings live in the session's verified-findings.json; this
 * file MIRRORS each accepted finding into the backend Memory KB so a session's
 * findings can be listed/cleaned by session:
 *   - KB type: VERIFIED_FINDING (distinct from raw WORKER_FINDING evidence).
 *   - KB source: verified-findings/<sessionId>/<findingId> — the session
 *     prefix (trailing slash) is the isolation key (`ses-1` never matches
 *     `ses-10`), and the UNIQUE (source, project_id) upsert makes a re-store
 *     of the same finding id an in-place update.
 *   - The summary carries the sessionId so the prefix purge can find the rows
 *     (mem_search is FTS — the query must match the stored text).
 * The mirror is fire-and-forget: a KB outage must never break verification.
 */
import { debugError } from '../../debug-logger.js';
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import { tryWorkerFindingsKb } from './worker-findings-kb-port.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';

export const VERIFIED_FINDING_KB_TYPE = 'VERIFIED_FINDING';
export const VERIFIED_FINDINGS_SOURCE = 'verified-findings';

/** Minimal MCP tool caller (the registered KB port or an EvidenceKbBridge). */
interface KbCaller {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

/** The registered KB port, or the passed bridge when it exposes callTool. */
function resolveKbCaller(bridge?: unknown): KbCaller | undefined {
  if (bridge && typeof (bridge as KbCaller).callTool === 'function') return bridge as KbCaller;
  return tryWorkerFindingsKb();
}

/** KB source of one verified finding — session-scoped, unique per finding id. */
export function verifiedFindingKbSource(sessionId: string, record: VerifiedFindingRecord): string {
  return `${VERIFIED_FINDINGS_SOURCE}/${sessionId}/${record.id}`;
}

/** The mem_ingest arguments of one verified finding (summary carries sessionId). */
export function verifiedFindingIngestArgs(sessionId: string, record: VerifiedFindingRecord): Record<string, unknown> {
  return {
    content: JSON.stringify(record, null, 2),
    summary: `Verified finding ${record.id} (session ${sessionId}) — ${record.file_path}:${record.start_line}-${record.end_line} (${record.role})`,
    type: VERIFIED_FINDING_KB_TYPE,
    scope: 'PROJECT',
    source: verifiedFindingKbSource(sessionId, record),
    tags: ['verified-findings', sessionId, record.role, `round-${record.round}`].join(','),
    agent_name: record.role,
  };
}

/**
 * Mirror ONE accepted verified finding into the KB (fire-and-forget,
 * fail-open): no registered bridge or a KB outage is logged, never thrown —
 * the sync <5ms verification path must not depend on the backend.
 */
export function mirrorVerifiedFindingToKb(sessionId: string, record: VerifiedFindingRecord, bridge?: unknown): void {
  const kb = resolveKbCaller(bridge);
  if (!kb || !sessionId || !record?.id) return;
  void kb.callTool('mem_ingest', verifiedFindingIngestArgs(sessionId, record)).catch((err) => {
    debugError('[VerifiedFindingsKb] mirror ingest failed — finding kept locally only',
      err instanceof Error ? err : new Error(String(err)));
  });
}

/** Extract numeric entry ids from a mem_search result ("  ID: 12 | Tier: …"). */
export function parseKbIds(result: unknown): number[] {
  return [...(extractText(result) ?? '').matchAll(/ID: (\d+)/g)].map((m) => Number(m[1]));
}

/**
 * Delete EVERY VERIFIED_FINDING entry of one session (B1 Phase 2 cleanup).
 * The list is narrowed by type + the session's source prefix — the Phase 1
 * mechanics — so sibling sessions are never at risk. Best-effort per entry.
 */
export async function purgeVerifiedFindingsFromKb(sessionId: string, bridge?: unknown): Promise<number> {
  const kb = resolveKbCaller(bridge);
  if (!kb || !sessionId) return 0;
  let ids: number[];
  try {
    ids = parseKbIds(await kb.callTool('mem_search', {
      query: sessionId,
      limit: 200,
      type: VERIFIED_FINDING_KB_TYPE,
      source_prefix: `${VERIFIED_FINDINGS_SOURCE}/${sessionId}/`,
    }));
  } catch (err) {
    debugError('[VerifiedFindingsKb] purge list failed — KB entries left in place',
      err instanceof Error ? err : new Error(String(err)));
    return 0;
  }
  let deleted = 0;
  for (const id of ids) {
    try {
      await kb.callTool('mem_delete', { id });
      deleted++;
    } catch (err) {
      debugError(`[VerifiedFindingsKb] purge delete failed for #${id}`,
        err instanceof Error ? err : new Error(String(err)));
    }
  }
  return deleted;
}
