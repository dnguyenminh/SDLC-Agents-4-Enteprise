/**
 * SA4E-445 PHẦN 18 (`Q1`) — the INGEST verdict of one worker result.
 *
 * A worker that DIED leaves a TRIP BANNER (`REPETITIVE_TOOL_FAILURE`, …) as
 * its last message. The banner is NOT a finding: the verifier must never
 * stamp it `[SYSTEM-CHECK VERIFIED]` and the index row must say so, so the
 * coordinator reports a GAP instead of a "verified bug".
 *
 * The trip markers live in `failure-category.ts` (ONE registry) and the
 * verdict in `finding-verify-run.ts` — this module only JOINS them.
 */
import { verifyFinding } from './finding-verify.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';

/** The gap marker of a trip banner / unstructured fallback. */
export const GAP_UNSTRUCTURED_FALLBACK = 'GAP — unstructured thinking fallback / trip banner; not a finding';

/** What the index row of one worker result may claim. */
export type IngestVerdict =
  /** The reply is a trip banner — it declares NO finding at all. */
  | { banner: true; error: string; verifiedCount: 0 }
  /** The reply is a real report — it may count its verified findings. */
  | { banner: false; verifiedCount: number };

/**
 * The verdict of one worker result: a trip banner is NEVER a finding.
 *
 * Fail-safe: a broken workspace MUST NOT break the ingest — the reply is then
 * stored as an ordinary report (the banner check never fails the store).
 *
 * @param fullText - The FULL worker reply (the banner can be anywhere)
 * @param meta - The producer metadata (the declared verified count)
 * @param workspaceRoot - The workspace of the coordinator session
 */
export function ingestVerdict(
  fullText: string,
  meta: WorkerFindingMeta,
  workspaceRoot: string,
): IngestVerdict {
  if (isUnstructuredFallback(fullText, workspaceRoot)) {
    return { banner: true, error: GAP_UNSTRUCTURED_FALLBACK, verifiedCount: 0 };
  }
  return { banner: false, verifiedCount: meta.verifiedCount ?? 0 };
}

/** True when the verifier rejected the reply as an unstructured fallback. */
function isUnstructuredFallback(text: string, workspaceRoot: string): boolean {
  try {
    return verifyFinding(text, workspaceRoot).reason === 'unstructured-fallback';
  } catch {
    return false;
  }
}
