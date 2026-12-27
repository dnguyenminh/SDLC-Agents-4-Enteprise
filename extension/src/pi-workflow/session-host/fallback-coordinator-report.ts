/**
 * SA4E-445 V4/X8/BB3 — the fallback coordinator report when the model returns
 * empty, fabricates from an empty context, or runs out of thinking budget.
 *
 * UAT 2026-11-28 (msg[47]) + 2026-11-29 (#45): the coordinator's turn was cut
 * by circuit-breaker / thinking_budget_exceeded, `turn-pump.ts:95` swallowed all
 * events, and the user received `_(The model returned no output)_` — or a
 * fabricated codebase. This module builds a DETERMINISTIC report from the REAL
 * worker findings (KB index + localPath copies + verifyFinding) so the user
 * ALWAYS gets a grounded summary with 0% fabrication.
 *
 * BB3: the report follows the LANGUAGE of the original request, carries the
 * REAL session date and prefers `verified-findings.json` (the host-verified
 * findings) over the raw worker replies.
 */
import { readWorkerFindingsIndex } from './worker-findings-index.js';
import { readVerifiedFindings } from '../peer/verified-findings-store.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import {
  aliveSection,
  isVietnameseTask,
  reportFooter,
  reportHeader,
  scopeSection,
  verifiedSection,
} from './fallback-coordinator-sections.js';
import { findingsDetailSection } from './fallback-coordinator-findings.js';
import { hostRecallFindings } from './host-findings-recall.js';

/**
 * Build the fallback report of a coordinator session.
 *
 * SA4E-445 UAT follow-up (Lane B): the HOST recalls the findings ITSELF
 * (no model, no output tokens, no model recall budget) and ATTACHES them to
 * the report — the user never has to call `worker_findings_recall` from the
 * chat. The recall is fail-open: a dead KB only degrades the detail section.
 *
 * @param workspaceRoot - The workspace root (the local copies live there).
 * @param tabId - The coordinator tab id (the session key of the index).
 * @param originalTask - The ORIGINAL user request (the report language).
 */
export async function buildFallbackCoordinatorReport(
  workspaceRoot: string,
  tabId: string,
  originalTask?: string,
): Promise<string | undefined> {
  const index = readWorkerFindingsIndex(tabId, workspaceRoot);
  const verified = readVerifiedFindings(tabId, workspaceRoot);
  if (index.length === 0 && verified.length === 0) return undefined;
  const vi = isVietnameseTask(originalTask);
  const runs = getAgentRuns().list({ parentTabId: tabId });
  const recallText = await hostRecallFindings(tabId, workspaceRoot);
  const lines = [
    ...reportHeader(vi),
    ...verifiedSection(verified, vi),
    // SA4E-454 dot 8.4: the registry runs are passed too — a dead verifier
    // with no index entry (stop=length, textLen=0) still gets its row.
    ...scopeSection(index, vi, verified.length > 0, runs),
    ...findingsDetailSection(index, recallText, vi),
    ...aliveSection(runs, vi),
    ...reportFooter(vi),
  ];
  return lines.join('\n');
}
