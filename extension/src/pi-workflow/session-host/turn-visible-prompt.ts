/**
 * SA4E-445 — the VISIBLE text + the turn PROMPT of one session turn.
 *
 * Extracted from turn-executor-run.ts (the 200-line budget):
 *   - visibleTextOf — the reply the user sees (thinking fallback + the U6/V4
 *     system-check + the V4 fallback coordinator report);
 *   - promptOf — the prompt with the FIRST-TURN delegation nudge (U2).
 */
import { buildTurnStartNudge } from './delegation-nudge.js';
import { getPrewarmedLessons } from './kb-lesson-prewarm.js';
import { sanitizeVisibleReport } from './turn-report-sanitize.js';
import { deliverFallbackCoordinatorReport } from './coordinator-fallback-delivery.js';
import { reportChannelText } from './coordinator-report-channel.js';
import { isTruncatedOrEmptyDraft } from './draft-truncation.js';
import { persistDeliveredReport } from './delivered-report-store.js';
import { appendMissingVerifiedFindings, COORDINATOR_REPORT_SOURCE } from './coordinator-verified-appendix.js';
import { readWorkerFindingsIndex } from './worker-findings-index.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import { applyDirectCheckerVerdicts } from '../peer/direct-turn-checker.js';
import type { EventCollector } from '../pi-event-mapper.js';
import type { TurnState } from './turn-executor-state.js';

/**
 * SA4E-445 Vòng 2 (P0 mục 4b) — the HOST GUARD + the delivered-report artifact
 * of the NORMAL (non-fallback) path.
 *
 * The artifact was ONLY written on the FALLBACK path ⇒ the meter fell back to
 * the transcript and never saw the host appendix. The NORMAL path now writes it
 * too (source `coordinator-report`).
 *
 * FAIL-OPEN: any error ⇒ the original text, no artifact.
 */
function guardCoordinatorReport(text: string, workspaceRoot?: string, tabId?: string): string {
  if (!workspaceRoot || !tabId) return text;
  try {
    if (readWorkerFindingsIndex(tabId, workspaceRoot).length === 0) return text;
    const guarded = appendMissingVerifiedFindings(text, workspaceRoot, tabId);
    // KHÔNG ghi artifact RỖNG: nó sẽ thay thế `coord.lastText` trong bộ đo ⇒
    // I2 đo trên chuỗi rỗng ⇒ FALSE-PASS. Artifact rỗng ⇒ để artifact cũ (stale
    // ⇒ bộ đo tự fallback về transcript) hoặc không có artifact.
    if (guarded.trim().length === 0) return text;
    persistDeliveredReport(workspaceRoot, tabId, guarded, COORDINATOR_REPORT_SOURCE);
    return guarded;
  } catch {
    return text;
  }
}

/**
 * The collector fields the PEER visible-text rule reads.
 *
 * `toolCalls` + `finalStepText` are OPTIONAL — a collector without them keeps
 * the OLD behaviour (the whole text channel).
 */
type PeerTextCollector = Pick<EventCollector, 'text'>
  & Partial<Pick<EventCollector, 'finalStepText' | 'toolCalls'>>;

/**
 * SA4E-445 Vòng 6.1 (A1) — the VISIBLE text of a PEER (worker) turn.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r6`): a worker turn wrote 119 (or
 * 692) chars BEFORE its first tool call, then the turn was cut
 * (`stop=aborted`) with NOTHING after the last call ⇒ the old code returned
 * the PRE-TOOL narration as the worker's report (the coordinator read a
 * scratchpad as a finding).
 *
 * THE RULE: when the turn called a tool, the visible text is ONLY the text
 * emitted AFTER the last tool call (`finalStepText`) — the pre-tool narration
 * is NEVER the report. `finalStepText` undefined ⇒ the OLD behaviour (the
 * whole text channel) — backward compatible.
 */
function peerVisibleText(collector: PeerTextCollector): string {
  if ((collector.toolCalls?.length ?? 0) > 0 && collector.finalStepText !== undefined) {
    return collector.finalStepText;
  }
  return collector.text ?? '';
}

/**
 * The visible text of one turn.
 *
 * SA4E-445: the report of a USER turn is the TEXT channel — NEVER the
 * reasoning. A turn that ended in a dead stop (`length` / `aborted` / `error`)
 * produced NO report, and a turn whose only output was REASONING produced no
 * report either (the reasoning is the model's private monologue — it is
 * already streamed as the "thinking" bubble while the turn runs; live run
 * `preuat-qwen16k`) ⇒ the deterministic fallback report answers instead.
 * U6: the FINAL report goes through the SAME system-check as a worker reply.
 * V4: an empty report with worker findings in the index becomes a
 * deterministic fallback report.
 *
 * BB6: a PEER turn NEVER substitutes the raw thinking for its report — the
 * raw monologue bypassed `isRawThinkingText` and reached the coordinator as
 * a "finding" (session `75098fd8`: `240eda58`, `68b82380` spawned useless
 * Round-2 verifiers). `worker-work-loop-finalize.ts` owns that order
 * (Z3 verified findings → Y3 sanitized thinking).
 *
 * SA4E-445 UAT follow-up (Lane B): the fallback report is delivered AS IS
 * (the findings are attached — the user needs no tool call) and the delivery
 * is persisted for the Round-0 meter.
 *
 * SA4E-445 Vòng 2 (P0 mục 4b): the COORDINATOR report (both paths) carries the
 * host appendix of the verified findings it dropped; a PEER turn NEVER does.
 */
/**
 * The deterministic fallback of a TRUNCATED / empty draft (undefined = the
 * raw text is still the best visible text).
 *
 * A TRUNCATED draft ("**", "---", "…") is NOT a report: the coordinator died
 * mid-answer (`stop=length`) and the host must deliver the deterministic
 * fallback report instead of the stub + the patched appendix (live run #5
 * `4aff80cd`: the stub was persisted as `coordinator-report` ⇒ G1=100).
 * A turn with NO visible text is the same case: the REASONING monologue is
 * not a report (live run `preuat-qwen16k`: the monologue was persisted as
 * `coordinator-report` and the user got no report at all).
 */
async function fallbackOrUndefined(
  collector: EventCollector, raw: string, workspaceRoot?: string, tabId?: string,
): Promise<string | undefined> {
  if (!isTruncatedOrEmptyDraft(raw, collector.stopReason) || !workspaceRoot || !tabId) return undefined;
  const delivered = await deliverFallbackCoordinatorReport(workspaceRoot, tabId);
  if (delivered) return delivered;
  // NO deterministic report: the turn produced nothing to deliver. The
  // reasoning is the model's PRIVATE monologue — it is NEVER the answer.
  return raw ? undefined : '';
}

export async function visibleTextOf(
  collector: EventCollector,
  workspaceRoot?: string,
  tabId?: string,
  turnOrigin?: string,
): Promise<string> {
  if (turnOrigin === 'peer') {
    return sanitizeVisibleReport(peerVisibleText(collector), workspaceRoot, tabId);
  }
  const raw = reportChannelText(collector);
  const fallback = await fallbackOrUndefined(collector, raw, workspaceRoot, tabId);
  if (fallback !== undefined) return fallback;
  // SA4E-454 M2 (H2): the ADVERSARIAL Direct-Mode Checker runs BEFORE the
  // sanitizer. The gate inside (`applyDirectCheckerVerdicts`) is a no-op for
  // a peer turn / a delegated turn / fast mode / an answer without claims —
  // every skipped path stays BYTE-IDENTICAL.
  const checked = await applyDirectCheckerVerdicts(raw, { workspaceRoot, tabId, turnOrigin });
  const visible = sanitizeVisibleReport(checked, workspaceRoot, tabId);
  return guardCoordinatorReport(visible, workspaceRoot, tabId);
}

/** True when the tab already spawned at least one worker run. */
function hasDelegatedRuns(tabId: string | undefined): boolean {
  if (!tabId) return false;
  return getAgentRuns().list({ parentTabId: tabId }).length > 0;
}

/** True when the turn may receive the delegation nudge. */
function shouldNudge(turnOriginTag: string, state: TurnState): boolean {
  if (turnOriginTag === 'peer') return false; // workers never get it
  return state.historyTokens === 0 && !hasDelegatedRuns(state.tabId);
}

/**
 * The prompt of the turn (the delegation nudge is prepended for the FIRST
 * user turn of a tab that never delegated — SA4E-445 U2).
 */
export function promptOf(state: TurnState, text: string, turnOriginTag: string): string {
  const parts: string[] = [];
  if (turnOriginTag !== 'peer' && state.historyTokens === 0) {
    const lessons = getPrewarmedLessons(state.tabId ?? state.workspaceRoot ?? '');
    if (lessons) parts.push(`[PREWARMED LESSON_LEARNED]\n${lessons}`);
  }
  const nudge = shouldNudge(turnOriginTag, state) ? buildTurnStartNudge(text, state.tier) : undefined;
  if (nudge) parts.push(nudge);
  parts.push(text);
  return parts.join('\n\n');
}