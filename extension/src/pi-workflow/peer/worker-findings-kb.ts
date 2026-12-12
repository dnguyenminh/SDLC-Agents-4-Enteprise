/**
 * SA4E-445 v2.6 — worker findings → KB (single source of truth) (facade).
 *
 * The implementation lives in worker-findings-kb-ingest.ts (the KB ingest and
 * the index rows) and worker-findings-kb-format.ts (the prompt rendering)
 * after the fix #9 split; this module keeps the public API stable.
 */
export {
  GAP_NO_STRUCTURED_FINDING,
  workerFindingSource,
  ingestWorkerFindings,
} from './worker-findings-kb-ingest.js';
export { formatFindingsIndex } from './worker-findings-kb-format.js';
