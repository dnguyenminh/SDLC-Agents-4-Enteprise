/**
 * SA4E-445 UAT follow-up (Lane B) — the HOST's OWN recall of the findings.
 *
 * The coordinator (host) recalls the worker findings ITSELF — the user never
 * has to call `worker_findings_recall` from the chat. The recall is the SAME
 * mechanism the peer tool uses (`recallWorkerFindings`), called WITHOUT a
 * model (`llm` is undefined) ⇒ a deterministic excerpt, no output tokens
 * spent, and the MODEL's recall budget is NOT consumed (`consumeRecallCall`
 * belongs to the tool layer only).
 */
import { recallWorkerFindings } from '../peer/worker-findings-recall.js';
import { logger } from '../../logger.js';

/** The deterministic query of the host recall (the sections the report needs). */
export const HOST_RECALL_QUERY = 'findings: file:line, symptom, root cause, verdict';

/** Max chars of the host recall (the report caps every entry body anyway). */
export const HOST_RECALL_MAX_CHARS = 6000;

/** Run the recall (the model is NOT passed ⇒ a deterministic excerpt). */
async function runHostRecall(sessionId: string, workspaceRoot: string): Promise<string> {
  const result = await recallWorkerFindings({
    sessionId, workspaceRoot, query: HOST_RECALL_QUERY, maxChars: HOST_RECALL_MAX_CHARS,
  });
  if (result.gaps.length > 0) {
    logger.warn('[HostFindingsRecall] the host recall returned gaps — the local copies carry the report', {
      sessionId, gaps: result.gaps,
    });
  }
  return result.text ?? '';
}

/**
 * Recall the findings of a session on the HOST's behalf.
 *
 * FAIL-OPEN: a dead KB / a timeout / any recall error MUST NOT kill the tab —
 * the report is then built from the local copies only. The failure is NEVER
 * swallowed silently (a warn line is always written).
 *
 * @returns The recall text ('' when the recall failed).
 */
export async function hostRecallFindings(sessionId: string, workspaceRoot: string): Promise<string> {
  if (!sessionId || !workspaceRoot) return '';
  try {
    return await runHostRecall(sessionId, workspaceRoot);
  } catch (err) {
    logger.warn('[HostFindingsRecall] the host recall failed — the report uses the local copies only', {
      sessionId, error: String(err),
    });
    return '';
  }
}
