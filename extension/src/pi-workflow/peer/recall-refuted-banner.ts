/**
 * SA4E-454 dot 8.5 Muc 5.2 — the REFUTED banner of a Round-1 entry whose scope
 * family a verifier REFUTED (split out of worker-findings-recall-entry.ts).
 *
 * LIVE EVIDENCE (`dfbfb54d`): the coordinator resurrected the refuted
 * `ModuleFactory.ts:61` claim as a CONFIRMED defect — the recall text carried
 * no refutation label, so the model never learned the verdict.
 */
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { scopeFamilyRows, scopeStatus } from './worker-findings-status.js';

/** The banner the recall prefixes to a refuted Round-1 entry. */
export const REFUTED_BY_VERIFIER_BANNER = (verifierKbId: number | undefined) =>
  `[STATUS: REFUTED by verifier #${verifierKbId ?? '?'} — DO NOT report as confirmed defect]`;

/**
 * The banner of a Round-1 entry whose family the verifier REFUTED (undefined
 * when the entry is a verdict row itself or its family is not REFUTED).
 *
 * SA4E-454 dot 8.5.2 Muc 3: the verifier is looked up INSIDE the same scope
 * family (`scopeFamilyRows`) — the old `index.find(...)` picked the FIRST
 * verifier of ANY scope (a `#658938` GAP verdict labelled a `#658935` REFUTED
 * family).
 */
export function refutedBanner(e: WorkerFindingIndexEntry, sessionId: string, workspaceRoot: string): string | undefined {
  if (e.verifier === true) return undefined;
  const index = readWorkerFindingsIndex(sessionId, workspaceRoot);
  if (scopeStatus(e, index) !== 'REFUTED') return undefined;
  const verifier = scopeFamilyRows(e, index)
    .find((r) => r.verifier === true && r.round > e.round && r.kbId !== null);
  return REFUTED_BY_VERIFIER_BANNER(verifier?.kbId ?? undefined);
}