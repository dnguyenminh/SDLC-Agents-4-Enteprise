/**
 * SA4E-445 v2.6 — the index rows one recall request targets.
 *
 * Split out of worker-findings-recall.ts (fix #9, gap e): resolving the
 * target rows and their gaps is independent of reading the KB.
 */
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { RecallRequest } from './worker-findings-recall-types.js';

/**
 * SA4E-445 A3 — true when an index row is a COMPACTOR artefact.
 *
 * The Temp-KB compaction mirror used to append rows with role 'compactor'
 * and scope 'temp-kb:<kind>' to the worker findings index. Those rows are
 * the coordinator's OWN thinking/tool digests — never a peer worker report —
 * so they must never be recalled as findings.
 */
function isCompactorRow(e: WorkerFindingIndexEntry): boolean {
  return e.role === 'compactor' || (e.scope ?? '').startsWith('temp-kb:');
}

/**
 * SA4E-454 dot 8.5 Muc 5 — the KB ids the QUERY names inline (`#658910`).
 * The coordinator used to cite `#<kbId>` inside `query` WITHOUT `ids` — the
 * recall then returned ALL 11 entries (49.5K chars duplicated). When every
 * `#id` in the query matches a REAL index row, recall only those rows.
 */
function idsFromQuery(req: RecallRequest): number[] | undefined {
  if (req.ids?.length) return undefined;
  const named = [...req.query.matchAll(/#(\d{4,})/g)].map((m) => Number(m[1]));
  if (named.length === 0) return undefined;
  const all = readWorkerFindingsIndex(req.sessionId, req.workspaceRoot);
  const knownKbIds = new Set(all.map((e) => e.kbId).filter((id): id is number => id !== null));
  const matched = [...new Set(named)].filter((id) => knownKbIds.has(id));
  // no match ⇒ keep the old whole-index behaviour (the ids were prose, not refs)
  return matched.length > 0 ? matched : undefined;
}

/** Entries the request targets, split into recallable rows and gaps. */
export function targetEntries(req: RecallRequest): { rows: WorkerFindingIndexEntry[]; gaps: string[] } {
  const all = readWorkerFindingsIndex(req.sessionId, req.workspaceRoot).filter((e) => !isCompactorRow(e));
  const queryIds = idsFromQuery(req);
  const ids = req.ids?.length ? req.ids : queryIds;
  const wanted = ids?.length ? all.filter((e) => e.kbId !== null && ids.includes(e.kbId)) : all;
  const gaps = wanted.filter((e) => e.kbId === null).map((e) => `${e.scope} r${e.round}: not stored (${e.error ?? 'KB error'})`);
  // SA4E-445 v2.7: an id that is not in this session's index is reported as such
  // (UAT: the coordinator invented #621043 and got "No stored worker findings").
  const known = new Set(all.map((e) => e.kbId));
  const unknown = (req.ids ?? []).filter((id) => !known.has(id));
  if (unknown.length > 0) {
    const valid = all.map((e) => e.kbId).filter((id): id is number => id !== null);
    gaps.push(`ids not in this session's findings index: ${unknown.map((i) => `#${i}`).join(', ')} (valid: ${valid.map((i) => `#${i}`).join(', ') || 'none'})`);
  }
  return { rows: wanted.filter((e) => e.kbId !== null || !!e.localPath), gaps };
}
