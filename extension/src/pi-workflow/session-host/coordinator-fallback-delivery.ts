/**
 * SA4E-445 — the ONE delivery of the deterministic coordinator report.
 *
 * TWO call sites, ONE policy:
 *   - `visibleTextOf` — the coordinator's draft is empty or truncated (P0-A);
 *   - the truncated-empty recovery — the model was cut off BEFORE any visible
 *     text (live run `preuat-qwen16k`: `PI_OUTPUT_TRUNCATED_EMPTY` aborted
 *     the turn before the delivery path ⇒ the user got NO report).
 *
 * Build the report from the REAL worker findings → append the host appendix →
 * persist the artifact (the Round-0 meter must be able to PROVE that the user
 * received it).
 */
import { buildFallbackCoordinatorReport } from './fallback-coordinator-report.js';
import { appendMissingVerifiedFindings } from './coordinator-verified-appendix.js';
import { persistDeliveredReport } from './delivered-report-store.js';

/**
 * Build + deliver (persist) the deterministic fallback report.
 *
 * @param workspaceRoot - The workspace root (the local copies live there)
 * @param tabId - The coordinator tab id (the session key of the index)
 * @param originalTask - The ORIGINAL user request (the report language)
 * @returns The delivered report, or undefined when there is NOTHING to report
 */
export async function deliverFallbackCoordinatorReport(
  workspaceRoot: string,
  tabId: string,
  originalTask?: string,
): Promise<string | undefined> {
  const fallback = await buildFallbackCoordinatorReport(workspaceRoot, tabId, originalTask);
  if (!fallback) return undefined;
  const guarded = appendMissingVerifiedFindings(fallback, workspaceRoot, tabId);
  persistDeliveredReport(workspaceRoot, tabId, guarded);
  return guarded;
}
