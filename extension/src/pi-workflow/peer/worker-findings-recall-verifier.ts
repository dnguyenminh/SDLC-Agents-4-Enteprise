/** SA4E-445 JJ31 — pullLatestVerifierSummary: when recalling entries by `ids`,
 * pull in any newer verifier entry from the same scope family that has
 * `verifier: true` and `kbId !== null` and `!error`, so the coordinator sees
 * the latest verdict (e.g. REFUTED) even if the requested entry is an older
 * reviewer copy.
 *
 * Split out of worker-findings-recall-entry.ts (the 200-line / 20-line repo
 * standard).
 */
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { RecallRequest } from './worker-findings-recall-types.js';

/** True when `entry` is a newer verifier for the same scope family (other round). */
function isNewerVerifierEntry(
  entry: WorkerFindingIndexEntry,
  myScope: string,
  myRound: number,
): boolean {
  return entry.verifier === true &&
    entry.kbId !== null &&
    !entry.error &&
    entry.scope === myScope &&
    entry.round !== myRound;
}

/** Verdict label for a verifier entry (REFUTED / VERIFIED). */
function verdictLabelOf(e: WorkerFindingIndexEntry): string {
  return e.verifiedCount === 0
    ? 'REFUTED'
    : e.verifiedCount && (e.declaredCount ?? 0) > 0
    ? 'VERIFIED'
    : 'REFUTED';
}

/** Pull the newest verifier summary for the same scope family (other rounds). */
export async function pullLatestVerifierSummary(
  e: WorkerFindingIndexEntry,
  req: RecallRequest,
  workspaceRoot: string
): Promise<string> {
  if (!req.ids || req.ids.length === 0) return '';
  const index = readWorkerFindingsIndex(req.sessionId, workspaceRoot);
  const myScope = e.scope;
  if (!myScope) return '';

  const verifierEntries = index.filter((entry) => isNewerVerifierEntry(entry, myScope, e.round));
  if (verifierEntries.length === 0) return '';

  const newest = verifierEntries.reduce((a, b) => (a.kbId ?? 0) > (b.kbId ?? 0) ? a : b);
  return ` [SYSTEM-CHECK VERIFIED — ${verdictLabelOf(newest)} / FINDINGS: ${newest.declaredCount ?? 0}]`;
}
