/**
 * SA4E-445 v2.6 — `worker_findings_recall` peer tool (facade).
 *
 * The implementation lives in worker-findings-tool-execute.ts (tool wiring
 * and the host-side recall budget) and worker-findings-tool-params.ts (the
 * schemas) after the fix #9 split; this module keeps the public entry point
 * stable for every consumer.
 */
export { buildWorkerFindingsRecallTool } from './worker-findings-tool-execute.js';
