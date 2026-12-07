/**
 * SA4E-445 v2.6 — render the findings index for the parent prompt.
 *
 * Split out of worker-findings-kb.ts (fix #9, gap e): the prompt rendering
 * never touches the KB.
 *
 * SA4E-445 PHẦN 16 (`II3`) — the row carries the MACHINE-READABLE facts the
 * coordinator's per-scope table is built from: the DECLARED count (the
 * `FINDINGS: <n>` sentinel), the host-verified count and the STATUS of the
 * scope. The coordinator COPIES them — it never re-derives them from prose.
 */
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';

/** The resolver of the scope status (SA4E-445 `II3`). */
type StatusResolver = (entry: WorkerFindingIndexEntry) => string;

/** The status values that already carry the verdict (never print the error). */
const RESOLVED_STATUSES = new Set(['VERIFIED', 'REFUTED', 'QUOTE-MATCHED']);

/**
 * The error suffix of a row — NEVER a duplicated status.
 *
 * SA4E-445 PHẦN 18 (`R1`): the old code appended ` — ${e.error}` right after
 * ` — STATUS: ${status}` and produced `STATUS: GAP — GAP — worker reply
 * contains no structured finding`. The prefix of the error is stripped (the
 * status already says it) and a resolved status prints no error at all.
 */
function errorSuffix(e: WorkerFindingIndexEntry, resolved?: string): string {
  if (e.kbId === null || !e.error) return '';
  if (resolved && RESOLVED_STATUSES.has(resolved)) return '';
  const reason = resolved === 'GAP' ? e.error.replace(/^(?:UNVERIFIED|GAP) — /, '') : e.error;
  return ` — ${reason}`;
}

/**
 * The claim-check trace of a row.
 *
 * SA4E-445 Z5: the worker tab id + the task pointer — the two-way
 * traceability of the claim-check (the coordinator must be able to say WHICH
 * worker produced a row, not just which scope it covers). They go at the END
 * of the row so the `#id — scope — round N kind` prefix stays a contract.
 * SA4E-445 AA4: the `finished` marker tells the coordinator that this worker
 * is DONE — it must NOT call peer_send into it again just to read a reply
 * that already sits in the KB.
 */
function traceSuffix(e: WorkerFindingIndexEntry): string {
  const tab = e.workerTabId ? ` [tab:${e.workerTabId.slice(0, 8)}, finished]` : '';
  const task = typeof e.taskKbId === 'number' ? ` (task:#${e.taskKbId})` : '';
  return `${tab}${task}`;
}

/** One index row: the pointer + the machine-readable facts of the scope. */
function indexRow(e: WorkerFindingIndexEntry, statusOf?: StatusResolver): string {
  const kind = e.verifier ? 'verdicts' : 'findings';
  const where = e.kbId !== null ? `#${e.kbId}` : `NOT STORED (${e.error ?? 'KB error'})`;
  const resolved = statusOf ? statusOf(e) : undefined;
  // SA4E-445 PHẦN 18 (`JJ32`): the label says QUOTE-MATCHED — the quote was
  // matched against the file on disk, the CLAIM is still unchecked.
  const quoteMatched = e.verifiedCount ? ` quote-matched:${e.verifiedCount}` : '';
  // SA4E-445 PHẦN 16 (`II3`): what the worker DECLARED (`FINDINGS: <n>`).
  const declared = typeof e.declaredCount === 'number' ? ` declared:${e.declaredCount}` : '';
  const status = resolved ? ` — STATUS: ${resolved}` : '';
  const head = `- ${where} — ${e.scope} — round ${e.round} ${kind}, ${e.chars} chars`;
  return `${head}${declared}${quoteMatched}${status}${errorSuffix(e, resolved)}${traceSuffix(e)}`;
}

/**
 * Render index rows for the parent prompt — pointers only, never findings text.
 * @param entries - Index rows of the session
 * @param statusOf - Optional resolver of the scope status (SA4E-445 `II3`)
 */
export function formatFindingsIndex(
  entries: readonly WorkerFindingIndexEntry[],
  statusOf?: StatusResolver,
): string {
  if (entries.length === 0) return '(no worker findings stored)';
  return entries.map((e) => indexRow(e, statusOf)).join('\n');
}
