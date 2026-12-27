/**
 * SA4E-369 / SA4E-445 — the per-TURN contracts of the session host.
 *
 * (Split out of session-host/types.ts — the repo standard keeps every file
 * inside 200 lines; `types.ts` re-exports every symbol below, so the public
 * API is unchanged.)
 */
import type { PeerTurnOrigin } from '../peer/types.js';
import type { TurnTripReason } from '../turn-trip.js';
import type { NormalizedToolCall } from '../types/executor.types.js';

/** SA4E-391 multimodal: one image attached to a user turn (pi-ai ImageContent). */
export interface TurnImage {
  /** base64 data WITHOUT the `data:<mime>;base64,` prefix. */
  data: string;
  /** e.g. "image/png", "image/jpeg". */
  mimeType: string;
}

/**
 * SA4E-369 SEC-01/C1 L2: per-turn options — `turnOrigin` tags the executing
 * turn ('user' default keeps every existing caller unchanged, FR-10/AC8).
 * SA4E-391: `images` carries user-attached images into the model prompt.
 */
export interface SessionTurnOptions {
  turnOrigin?: PeerTurnOrigin;
  images?: TurnImage[];
  /**
   * SA4E-445 S3 — the per-turn repetitive-tool-call guard, created once by the
   * stream loop and reused across its batch/continuation prompts. When absent
   * the host creates a fresh guard for the turn.
   */
  repetitiveGuard?: import('./repetitive-tool-call-guard.js').RepetitiveToolCallGuard;
  /**
   * SA4E-445 FIX — the context counter the PREVIOUS turns of the same worker
   * loop ended at. The guard starts from it, so the 70% token headroom is a
   * budget of the WHOLE worker run: before the fix every checkpoint
   * continuation created a FRESH guard and the budget reset to 0 (the live
   * worker looped 4× on the same 4 files).
   */
  priorUsedTokens?: number;
  /** EBV: 'verify' enables evidence-backed verification (ledger + cursor) for this turn. */
  ebvMode?: 'verify';
  /**
   * SA4E-445 BB2 — a REPORT-ONLY synthesis turn.
   *
   * The turn locks ALL tools at the SDK layer (`setActiveToolsByName([])`) and
   * disables the exploration headroom brake: the worker must write its report,
   * never explore again. LIVE EVIDENCE (session `75098fd8`): 8/16 workers died
   * with `stop=error err=This operation was aborted` because the brake killed
   * the synthesis turn, and 7/16 called `read_code_block` on the forced report
   * turn because the preamble still demanded a tool call.
   */
  synthesisMode?: boolean;
  /**
   * SA4E-445 JJ11 — the FORCED synthesis turn locks 100% of tools
   * (`setActiveToolsByName([])`). `submit_finding` is NOT available on the
   * forced turn — it is kept only for Synth 1 (`synthesisMode: true` without
   * `lockAllTools`).
   */
  lockAllTools?: boolean;
  /**
   * SA4E-445 — the turn must run WITHOUT the reasoning channel.
   *
   * LIVE EVIDENCE (E2E run `preuat-qwen16k`, 2026-12-06, `qwen-text` 16K): the
   * coordinator's LAST continuation (the thinking-cap trip that granted
   * `abortOnCap = false`) kept `thinkingLevel: 'medium'` ⇒ it burned 8.811
   * REASONING chars and died `stop=length` with **0 visible text** ⇒ the user
   * got no synthesis of the coordinator at all.
   *
   * The flag turns the reasoning OFF for THAT turn only (the level is restored
   * in the `finally` of `runOwnTurn`). It does NOT lock the tools: the
   * coordinator keeps `worker_findings_recall` if it still needs it.
   */
  disableThinking?: boolean;
  /** SA4E-454: invoked after each completed (non-aborted) SDK compaction_end event. */
  onCompactionEnd?: () => void;
}

export interface SessionTurnResult {
  text: string;
  /** SA4E-445 Y7: the text after the LAST tool call (the final answer only). */
  finalStepText?: string;
  toolCalls: NormalizedToolCall[];
  sessionFile?: string;
  /** CHAT-LOOP-CONT: stopReason from the terminal assistant message — "length" = output token limit. */
  stopReason?: string;
  /**
   * SA4E-445 S2: set by the pump when a budget/headroom/circuit-breaker guard
   * stopped the turn. Downstream recovery MUST use this flag (never the text —
   * the ⚠️ warning is appended AFTER any prose the model already streamed).
   */
  tripped?: boolean;
  /** Which guard tripped (machine-readable companion of `tripped`). */
  tripReason?: TurnTripReason;
  /**
   * SA4E-445 FIX — the ABSOLUTE context estimate of the session after the
   * turn (the counter the 70% headroom brake itself uses: prompt + tool args
   * + tool results + prose). The worker loop carries it into the next turn,
   * so the token headroom stays a budget of the WHOLE worker run instead of
   * resetting on every checkpoint.
   */
  usedTokens?: number;
}
