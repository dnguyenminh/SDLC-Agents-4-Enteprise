/**
 * SA4E-445 AA1 — the THINKING cap of a small-tier worker's SYNTHESIS turn.
 *
 * LIVE EVIDENCE (session `67fda168`, 5/6 workers): every worker burned the
 * whole `4.096` output-token budget on `<think>` at the "write your FINAL
 * report now" turn and ended with `stop = length` and `textLen = 0`. The raw
 * 14K–17K chars of internal monologue (including evicted-code hallucinations
 * and repetition collapses like `bcrypt bcrypt bcrypt`) were then shipped as
 * the "final report".
 *
 * ROOT CAUSE: the thinking cap (`thinking-budget-cap.ts`) only wrapped the
 * COORDINATOR. A worker's synthesis turn had NO ceiling, so a 16K model could
 * burn every output token before writing a single report line.
 *
 * THE FIX (two halves, both host-side):
 *   1. the synthesis thinking stream is capped at
 *      `WORKER_SYNTHESIS_MAX_THINKING_CHARS` (cut the moment it is crossed);
 *   2. the cut turn is followed by EXACTLY ONE forced turn with
 *      `WORKER_SYNTHESIS_DIRECT_PROMPT` (no speculation, no reconstruction).
 */
import { readVerifiedFindings, matchesWorkerTab } from './verified-findings-store.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';
import { synthesisEvidenceBlock } from './worker-work-loop-merge.js';
import type { WorkerLoopSessionContext, WorkerTurnResult } from './worker-work-loop-types.js';

/** The thinking budget of ONE worker synthesis turn (chars). */
export const WORKER_SYNTHESIS_MAX_THINKING_CHARS = 2400;

/**
 * SA4E-445 BB2 — the thinking budget of the FORCED (last) report turn.
 *
 * LIVE EVIDENCE (session `75098fd8`): 3/16 workers were cut a SECOND time by
 * the 2.400-char cap on the forced turn, while 3 successful workers needed
 * only 838–1.591 chars of thinking. The forced turn gets a wider cap so the
 * model can switch from thinking to the report.
 */
export const WORKER_FORCED_THINKING_CHARS = 4800;

/** SA4E-445 BB1 — the max chars of the scope + files block of the forced prompt. */
export const MAX_FORCED_SCOPE_CHARS = 1000;

/**
 * The forced prompt of the synthesis turn that ran out of thinking budget.
 * It asks for the REPORT ONLY — no internal monologue, no re-reading.
 *
 * SA4E-445 Vòng 6 — TRỤ CỘT 4 (the raw-tool-call XML rescue):
 *   - `submit_finding IDs` → `finding IDs`: the forced turn LOCKS every tool,
 *     so the tool NAME is noise — the model was told to cite a tool it can
 *     never call;
 *   - the explicit "NEVER emit <tool_call> or XML tags" clause: LIVE EVIDENCE
 *     (E2E `preuat-qwen16k-r3`) — 5/5 workers ended their forced turn with
 *     `stop=stop, thk=0` but typed the tool call as TEXT (`<tool_call>…`),
 *     so the report was invalid ⇒ `[INCOMPLETE SYNTHESIS]`.
 *
 * EVERY legacy phrase asserted by the old suites is KEPT verbatim: `Tools are
 * DISABLED`, `NO accepted finding`, `FINDINGS: 0`, `Never invent a citation`
 * and `FINDINGS: <n>`.
 */
export const WORKER_SYNTHESIS_DIRECT_PROMPT =
  'STOP internal monologue NOW. Tools are DISABLED — do NOT plan any further reads. ' +
  'Output ONLY the final report in 15 lines max: each verified bug as "file:line — symptom — root cause" ' +
  '(or list your accepted finding IDs). If you have NO accepted finding or cannot see exact lines, ' +
  'output "FINDINGS: 0" and list only files from FILES YOU READ. Never invent a citation or call placeholder tools. ' +
  'No speculation, no code reconstruction from memory. End with "FINDINGS: <n>". ' +
  'NEVER emit <tool_call> or XML tags — output plain markdown text ONLY.';

/** The state of ONE capped thinking stream. */
export interface WorkerThinkingCap {
  /** The thinking sink to hand to `promptTurn`. */
  onThinking: (delta: string) => void;
  /** True when the cap was crossed (the turn was cut). */
  capped: boolean;
  /** The thinking chars seen in this turn. */
  chars: number;
  /**
   * SA4E-454 dot 8.5 Muc 3 — reset the counter for the NEXT assistant STEP.
   * LIVE EVIDENCE (`dfbfb54d`, Verifier #1 `01a27e79`): the counter ACCUMULATED
   * across tool calls (184 + 7.009 + 2.939 = 10.132c) and the turn was cut at
   * 37% context — 9/11 workers died the same way. The cap is PER STEP: a tool
   * call boundary resets it (`chars = 0; capped = false`).
   */
  resetStep: () => void;
}

/** The options of the worker thinking cap. */
export interface WorkerThinkingCapOptions {
  /** The cap in chars (default: `WORKER_SYNTHESIS_MAX_THINKING_CHARS`). */
  cap?: number;
  /** Cut the turn (the host aborts the in-flight model call). */
  abort: () => void | Promise<void>;
  /** The downstream thinking sink (the transcript). */
  onThinking?: (text: string) => void;
  /**
   * SA4E-445 PHẦN 16 (`II2` L2) — kill the turn when the cap is crossed?
   *
   * `true` (default) = the SYNTHESIS turn: the monologue is cut so the output
   * budget survives for the report. `false` = the FORCED report turn: the cap
   * is still COUNTED but NOT killed (an abort ALWAYS ends the turn with
   * `textLen = 0` — live UAT 2026-12-01: BOTH turns died `textLen = 0`).
   */
  abortOnCap?: boolean;
}

/** Wrap the thinking stream with the cap of a worker synthesis turn. */
export function withWorkerThinkingCap(opts: WorkerThinkingCapOptions): WorkerThinkingCap {
  const cap = opts.cap ?? WORKER_SYNTHESIS_MAX_THINKING_CHARS;
  const state: WorkerThinkingCap = { onThinking: () => undefined, capped: false, chars: 0, resetStep: () => undefined };
  state.onThinking = (delta: string): void => {
    if (!delta) return;
    state.chars += delta.length;
    if (state.chars >= cap && !state.capped) {
      state.capped = true;
      if (opts.abortOnCap !== false) void opts.abort();
    }
    opts.onThinking?.(delta);
  };
  // SA4E-454 dot 8.5 Muc 3: a NEW assistant step owns a FRESH output budget.
  state.resetStep = (): void => { state.chars = 0; state.capped = false; };
  return state;
}

/**
 * The ACCEPTED host-verified findings of the worker session (Z3).
 *
 * SA4E-445 PHẦN 11 (EE2) — THE LEDGER IS THE COORDINATOR'S:
 *   `verified-findings.json` holds the findings of EVERY worker of the
 *   session. Without the `workerTabId` filter, worker B's forced prompt
 *   carried worker A's finding ids and `applyVerifiedFindings` REPLACED
 *   worker B's report with worker A's findings. The filter is optional so
 *   the coordinator (which owns the whole ledger) keeps the full view.
 */
export function acceptedFindings(
  parentTabId?: string, workspaceRoot?: string, workerTabId?: string,
): VerifiedFindingRecord[] {
  if (!parentTabId || !workspaceRoot) return [];
  try {
    const all = readVerifiedFindings(parentTabId, workspaceRoot);
    if (!workerTabId) return all;
    // dot 8.7.2 Muc 1: the Doer AND its confirmer both see the finding (EE2
    // isolation between OTHER workers is unchanged).
    return all.filter((f) => matchesWorkerTab(f, workerTabId));
  } catch { return []; }
}

/** The finding ids the worker already submitted (the forced prompt cites them). */
export function findingIdList(findings: readonly VerifiedFindingRecord[]): string {
  if (findings.length === 0) return '';
  return ` ACCEPTED FINDING IDS: ${findings.map((f) => f.id).join(', ')}.`;
}

/**
 * SA4E-445 BB1 — the context of the forced synthesis prompt.
 *
 * The forced turn used to carry 252 chars of directive only: the worker's
 * context was compressed to `in = 79 tok`, it forgot its scope and invented
 * `kiro/src/api/.../server.ts`. The scope + the files it really read travel
 * with the prompt, so the report can only cite real paths.
 */
export interface ForcedSynthesisContext {
  /** The narrow scope of the worker (e.g. `backend/src/modules/memory/task-queue`). */
  scope?: string;
  /** The files the worker really read (they EXIST on disk). */
  verifiedFiles?: readonly string[];
  /** The ACCEPTED host-verified findings of the worker session (Z3). */
  acceptedFindings?: readonly VerifiedFindingRecord[];
  /** Actual tool trace and session Temp-KB used by the shared digest builder. */
  result?: WorkerTurnResult;
  sessionCtx?: WorkerLoopSessionContext;
}

/** The scope + the verified files block (the anti-hallucination anchor). */
export function forcedScopeBlock(ctx: ForcedSynthesisContext): string {
  const lines: string[] = [];
  if (ctx.scope) lines.push(`SCOPE: ${ctx.scope}`);
  const files = (ctx.verifiedFiles ?? []).filter((f) => !!f && f.trim().length > 0);
  if (files.length > 0) {
    lines.push('FILES YOU READ (cite ONLY from these; NEVER invent paths outside this list):');
    for (const f of files) lines.push(`- ${f}`);
  }
  return lines.join('\n').slice(0, MAX_FORCED_SCOPE_CHARS);
}

/**
 * The forced synthesis prompt (the report-only directive + the scope + the ids).
 *
 * Backwards compatible: an ARRAY of findings is still accepted.
 */
export function forcedSynthesisPrompt(ctx: ForcedSynthesisContext | readonly VerifiedFindingRecord[]): string {
  const norm: ForcedSynthesisContext = Array.isArray(ctx)
    ? { acceptedFindings: ctx as readonly VerifiedFindingRecord[] }
    : ctx as ForcedSynthesisContext;
  const scope = forcedScopeBlock(norm);
  const ids = findingIdList(norm.acceptedFindings ?? []);
  const evidence = norm.result ? synthesisEvidenceBlock(norm.result, norm.sessionCtx) : '';
  return [WORKER_SYNTHESIS_DIRECT_PROMPT + ids, scope, evidence].filter((s) => s.length > 0).join('\n');
}
