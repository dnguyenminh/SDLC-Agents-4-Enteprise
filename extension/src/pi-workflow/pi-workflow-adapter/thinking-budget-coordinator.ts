/**
 * SA4E-445 X8 — the COORDINATOR anti-fabrication lines of the thinking
 * continuation prompt.
 *
 * Split out of `thinking-budget-cap.ts` so that file stays inside the repo
 * standard (≤200 lines/file, ≤20 logical SLOC/function). The behaviour is
 * UNCHANGED — only the file boundary moved.
 */
import { WORKER_FINDINGS_CITATION_CONTRACT } from '../peer/findings-directive.js';

/** SA4E-445 X8: the anti-fabrication rule for a Coordinator's final report. */
export const STRICT_GROUNDING_RULE =
  'STRICT GROUNDING RULE: If no verified findings remain in your current context (or the recall budget is exhausted), ' +
  'you MUST report "INSUFFICIENT VERIFIED DATA" and list the uncovered scopes as GAPs. NEVER invent file paths, line ' +
  'numbers, ticket IDs (T-xxx), commands you did not run (e.g. tsc --noEmit), or dates.';

/** SA4E-445 X8: the context of the turn (coordinator vs single agent). */
export interface ThinkingContinuationCtx {
  isCoordinator?: boolean;
  recallExhausted?: boolean;
  groundedFindings?: string;
  /** JJ29: on the coordinator's LAST continuation, don't abort on thinking cap — allow the report to complete. */
  abortOnCap?: boolean;
}

/**
 * SA4E-445 X8: the FIXED anti-fabrication lines of the Coordinator's report.
 *
 * MODEL-FACING ONLY (never shown to the user): the coordinator model may
 * still use its own `worker_findings_recall` tool-call. The USER-facing
 * fallback report carries the findings itself (Lane B) — see
 * `session-host/fallback-coordinator-report.ts`.
 *
 * SA4E-445 AA7: the report language follows the ORIGINAL USER REQUEST and
 * the date comes from the session header (the coordinator invented one).
 *
 * SA4E-445 Vòng 2 (P0): the citation contract of the final report — the
 * `[CONFIRMED]` line carries its `file:line` ON THE SAME LINE (UAT
 * `6b8fcb54` r1: the citation sat on the NEXT line ⇒ scorecard `I2`
 * violated) and NO `verified:true` entry of the index is dropped (`G3`).
 */
const COORDINATOR_BASE_LINES: string[] = [
  'STOP prolonged internal monologue immediately. Do NOT summarize or repeat the reasoning.',
  STRICT_GROUNDING_RULE,
  'Write your FINAL consolidated report NOW using ONLY the worker findings you already recalled via worker_findings_recall.',
  'Write the FINAL report in the EXACT language of the ORIGINAL USER REQUEST (e.g. Vietnamese if the request is Vietnamese); use the Session date from the header and NEVER invent a date.',
  WORKER_FINDINGS_CITATION_CONTRACT,
  'Do NOT call peer_send, execute_dynamic_tool, grep, ls, find, read, or read_code_block — your role is to SYNTHESIZE, not explore.',
];

/**
 * SA4E-445 X8: the CONTEXT lines of the Coordinator (the exhausted recall
 * budget + the verified findings it may still use). Appended IN ORDER after
 * the fixed base lines.
 */
function appendGroundedLines(lines: string[], ctx: ThinkingContinuationCtx): void {
  if (ctx.recallExhausted) lines.push('The recall budget is EXHAUSTED — do NOT recall again; report INSUFFICIENT VERIFIED DATA for any scope you have no verified finding for.');
  if (ctx.groundedFindings?.trim()) lines.push(`VERIFIED FINDINGS you may use (from the session index):\n${ctx.groundedFindings.slice(0, 4000)}`);
}

/** SA4E-445 X8: the Coordinator's anti-fabrication lines. */
export function coordinatorLines(ctx: ThinkingContinuationCtx): string[] {
  const lines = [...COORDINATOR_BASE_LINES];
  appendGroundedLines(lines, ctx);
  return lines;
}
