/**
 * SA4E-445 — the REPORT channel of a coordinator turn.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k`, 2026-12-06, model `qwen-text`):
 * the coordinator's turn ended `stop=aborted` then `stop=length` with **0
 * visible text** and thousands of REASONING chars. The host substituted the
 * reasoning as the coordinator's report ⇒ the user received the internal
 * monologue and the artifact was persisted as `coordinator-report` (the
 * monologue!). The meter then measured `G1=0` / `I3=VIOLATED` — the user got
 * NO report, and the run was (correctly) rejected by the Pre-UAT gate.
 *
 * THE RULE: the REPORT is the TEXT channel — for EVERY stop reason.
 *
 * The reasoning channel is the model's PRIVATE monologue: it is never the
 * user's report (not even when the turn ended normally — the reasoning is
 * already streamed to the user as the "thinking" bubble while the turn runs,
 * so repeating it as the final answer only duplicates it and makes the
 * delivery meter read a monologue as a report).
 */
import type { EventCollector } from '../pi-event-mapper.js';

/** The stop reasons of a turn that produced NO usable answer. */
const DEAD_STOP_REASONS = new Set(['length', 'aborted', 'error']);

/**
 * True when the turn ended in a dead stop (the model died mid-answer).
 *
 * @param stopReason - The terminal assistant message's stop reason
 */
export function isDeadStop(stopReason?: string): boolean {
  return DEAD_STOP_REASONS.has(String(stopReason ?? '').toLowerCase());
}

/**
 * The collector fields the REPORT channel reads.
 *
 * SA4E-445 vòng 6 (P0-1): `toolCalls` + `finalStepText` are OPTIONAL — a
 * collector without them keeps the OLD behaviour (the whole `text` channel).
 */
export type ReportChannelCollector =
  Pick<EventCollector, 'text' | 'thinking' | 'stopReason'>
  & Partial<Pick<EventCollector, 'finalStepText' | 'toolCalls'>>;

/**
 * The report the coordinator MAY deliver: the TEXT channel ONLY.
 *
 * SA4E-445 vòng 6 (P0-1) — THE TOOL-CALL RULE.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r3`, coordinator `0a8fb22d`): the
 * turn wrote 113 chars BEFORE the first tool call, then called
 * `worker_findings_recall` TWICE and produced NOTHING after the last call
 * (`stop=length`). The old code returned the 113 pre-tool chars ⇒ the host
 * treated a TOOL-NARRATION as the user's report (and the empty final step was
 * never seen).
 *
 * THE RULE: when the turn called a tool, the report is ONLY the text emitted
 * AFTER the LAST tool call (`finalStepText`) — the pre-tool narration is the
 * model's own scratchpad, NEVER the user's answer. When that text is empty
 * the report is EMPTY ⇒ `isTruncatedOrEmptyDraft` is true ⇒ the deterministic
 * fallback report answers instead.
 *
 * @param collector - The turn's event collector
 * @param finalStepText - Optional override of the post-tool text
 * @param toolCalls - Optional override of the turn's tool calls
 * @returns The report text (empty when the turn produced no visible text)
 */
export function reportChannelText(
  collector: ReportChannelCollector,
  finalStepText?: string,
  toolCalls?: readonly unknown[],
): string {
  const calls = toolCalls ?? collector.toolCalls;
  if ((calls?.length ?? 0) > 0) {
    // AFTER a tool call the report is ONLY the post-tool text — NEVER the
    // pre-tool narration (`collector.text`).
    return finalStepText ?? collector.finalStepText ?? '';
  }
  const text = collector.text ?? '';
  if (text.trim().length > 0) return text;
  // No visible text: the turn produced NO report. The reasoning (if any) is
  // the model's private monologue — NEVER the user's answer.
  return '';
}
