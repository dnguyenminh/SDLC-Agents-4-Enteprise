/**
 * SA4E-445 v2.6 — on-demand recall of worker findings from the KB (facade).
 *
 * The implementation lives in worker-findings-recall-entry.ts (the per-entry
 * recall), worker-findings-recall-target.ts (the targeted index rows) and
 * worker-findings-recall-types.ts (the request/result contracts) after the
 * fix #9 split; this module keeps the public API stable.
 */
export type { RecallRequest, RecallResult } from './worker-findings-recall-types.js';
export { recallWorkerFindings } from './worker-findings-recall-entry.js';
