/**
 * SA4E-445 Vòng 6 (Trụ cột 4) + r25 (F2) — the ONE-SHOT FORMAT-REPAIR turn.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r3`): 5/5 workers ended their FORCED
 * report turn with `stop=stop, thk=0` — but the "report" was raw text:
 *
 *     <tool_call>
 *     <function=read_code_block>…</function>
 *     </tool_call>
 *
 * Raw tool-call XML carries no citation ⇒ the report is invalid ⇒ every one
 * of those workers fell back to `[INCOMPLETE SYNTHESIS]` (an honest, known
 * degradation — the report is LOST, never faked).
 *
 * THE RESCUE (ADDITIVE — NO guard is relaxed): the FIRST forced turn is NOT
 * changed (it still runs, it still locks the tools, it still counts the cap).
 * ONLY when that turn shipped raw tool-call XML AND the stripped text is
 * still NOT a report, ONE extra turn runs — the FORMAT REPAIR: report-only
 * (`lockAllTools: true`) + reasoning-off (`disableThinking: true`), and the
 * files the worker already read as its ONLY source. The repair NEVER invents a
 * finding (its text must pass the SAME `needsVerifiedReport` gate; an EMPTY
 * repair is NEVER valid) and, when it is still invalid, the OLD path is kept
 * — the `[INCOMPLETE SYNTHESIS]` fallback is NOT weakened. AT MOST ONE repair
 * turn per forced turn — NO repair loop.
 *
 * SA4E-445 r25 (F2) — THE REPAIR CARRIES EVIDENCE: the repair prompt now
 * carries the evidence block of the forced turn (the files the worker really
 * read + the session Temp-KB digest) AND the REAL source of the range the
 * worker asked for in its raw XML. Before r25 the repair received ONLY the
 * file NAMES ⇒ the model had no source in context, re-emitted the tool call
 * and the scope was LOST (live r24, worker `e698fab5`).
 */
import { debugLog } from '../../debug-logger.js';
import { hasRawToolCallXml, stripRawToolCallXml } from './worker-raw-tool-call.js';
import { needsVerifiedReport } from './worker-work-loop-k1-fallback.js';
import { verifiedReadFiles } from './worker-work-loop-merge.js';
import { buildFormatRepairContext, type FormatRepairContext } from './worker-format-repair-context.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from './types.js';
import type { SynthesisTurnOptions } from './worker-forced-turn.js';
import type { WorkerFinalResult, WorkerLoopSessionContext, WorkerLoopState } from './worker-work-loop-types.js';

/**
 * The prompt of the format-repair turn.
 *
 * The THREE base lines name the already-read files; the evidence sections
 * (r25/F2) add the verified evidence + the source excerpt — they are appended
 * ONLY when there is something to carry, so the prompt of a worker without
 * evidence stays the historical THREE lines.
 */
export function formatRepairPrompt(files: readonly string[], ctx?: FormatRepairContext): string {
  const list = files.length > 0 ? files.join(', ') : '(none)';
  const head = [
    'FORMAT REPAIR: your previous reply was raw tool-call XML, not a report.',
    'Reply with PLAIN MARKDOWN TEXT ONLY — no <tool_call>, no XML tags, no tool calls.',
    `Report ONLY what you verified in these already-read files (or "FINDINGS: 0" if none): ${list}`,
  ];
  const extra = repairEvidenceSections(ctx);
  return extra.length > 0 ? [...head, ...extra].join('\n') : head.join('\n');
}

/** The evidence sections of the repair prompt (the tools are LOCKED). */
function repairEvidenceSections(ctx?: FormatRepairContext): string[] {
  if (!ctx || (!ctx.evidence && !ctx.excerpt)) return [];
  const out: string[] = [
    'TOOLS ARE LOCKED — you cannot call any tool. The source excerpt below is the SOURCE OF TRUTH.',
  ];
  if (ctx.evidence) {
    out.push(`VERIFIED EVIDENCE (the files you really read + the session KB digest):\n${ctx.evidence}`);
  }
  if (ctx.excerpt) {
    out.push(`SOURCE EXCERPT (the exact lines you asked for — quote a CONTIGUOUS excerpt of them and cite its line numbers):\n${ctx.excerpt}`);
  }
  return out;
}

/** True when the forced turn shipped raw XML AND the stripped text is NOT a report. */
export function needsFormatRepair(text: string | undefined): boolean {
  const t = text ?? '';
  if (!hasRawToolCallXml(t)) return false;
  return needsVerifiedReport(stripRawToolCallXml(t));
}

/** The options of the format-repair turn (report-only + the reasoning OFF). */
export function formatRepairOptions(
  opts: SynthesisTurnOptions,
): SynthesisTurnOptions & { synthesisMode: true; lockAllTools: true; disableThinking: true } {
  return { ...opts, synthesisMode: true, lockAllTools: true, disableThinking: true };
}

/** Adopt the repair text — ONLY when it is a VALID (non-empty) report. */
function adoptRepairText(state: WorkerLoopState, raw: string, usedTokens?: number): boolean {
  const plain = stripRawToolCallXml(raw);
  if (!plain || needsVerifiedReport(plain)) return false;
  state.result = { ...state.result, text: plain, usedTokens: usedTokens ?? state.result.usedTokens };
  state.usedTokens = usedTokens ?? state.usedTokens;
  debugLog('[WorkerFormatRepair] the repair turn rescued the report (plain text)');
  return true;
}

/** Run the ONE format-repair turn (the additive rescue of the raw XML report). */
export async function runFormatRepair(
  host: PeerSessionTurnExecutor,
  state: WorkerLoopState,
  opts: SynthesisTurnOptions,
  onToolEvent: ((e: ToolLiveEvent) => void) | undefined,
  sessionCtx: WorkerLoopSessionContext | undefined,
): Promise<boolean> {
  if (!needsFormatRepair(state.result.text)) return false;
  const files = verifiedReadFiles(state.result, sessionCtx?.workspaceRoot, sessionCtx);
  const ctx = buildFormatRepairContext(state.result, sessionCtx);
  const repair = await host.promptTurn(formatRepairPrompt(files, ctx), formatRepairOptions(opts), onToolEvent, undefined);
  return adoptRepairText(state, repair.text ?? '', repair.usedTokens);
}

export type { WorkerFinalResult };
