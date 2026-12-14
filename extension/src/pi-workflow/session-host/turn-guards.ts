/**
 * Turn-level guards for the AgentSession host.
 *
 * SessionTurnHooks — per-turn streaming callbacks (token / live tool event /
 * reasoning deltas); shared by the turn executor and the guard below.
 *
 * TruncationGuard — circuit breaker for the output-limit truncation loop.
 * When an assistant response hits the output token limit mid-tool-call,
 * pi-agent-core fails the call with "Re-issue the tool call with complete
 * arguments." and CONTINUES the agent loop (agent-loop.ts
 * failToolCallsFromTruncatedMessage). A model stuck in a repetition spiral
 * (observed: 10 identical oversized `write` attempts, ~11 min each — every
 * iteration a full LLM request) then re-issues the same oversized call
 * forever. The guard counts truncated tool results per session.prompt() and
 * ABORTS the session once the caps trip, so the turn settles instead of
 * burning LLM requests. Aborting (never throwing) keeps the turn on the
 * session path — a throw would fall the turn back to the legacy engine and
 * re-run it against the LLM (double execution).
 */
import { extractToolResultText, type ToolLiveEvent } from '../pi-event-mapper.js';
import { assertScratchpadBeforeToolCall, ScratchpadError } from '../transcript-compaction/scratchpad-eviction.js';
import { logger } from '../../logger.js';
import { requestSessionAbort } from './session-abort.js';

/** Per-turn streaming callbacks (token / live tool event / reasoning deltas). */
export interface SessionTurnHooks {
  onToken?: (t: string) => void;
  onToolEvent?: (e: ToolLiveEvent) => void;
  onThinking?: (t: string) => void;
  /**
   * SA4E-454 1D-1: working-bar status driven by the Pi SDK auto-retry events
   * (auto_retry_start → working:true; auto_retry_end keeps working:true on
   * success and only sends working:false on final failure). Fed by the
   * session pump; the adapter wires it to `chat:workingStatus`.
   */
  onWorkingStatus?: (working: boolean, label: string) => void;
  /**
   * SA4E-454 m3 Bug #5: REAL context usage from the Pi SDK — fired on every
   * `message_end` whose assistant message carries `usage` (realtime gauge for
   * the coordinator AND every worker tab). `usedTokens` = totalTokens ||
   * input+cacheRead+output of the live context.
   */
  onContextUsage?: (usedTokens: number, maxTokens?: number) => void;
  /** Called when the current turn is aborted (circuit-breaker, headroom, etc.).
   *  Close any in-flight tool calls and emit a synthetic tool_result with the reason. */
  onTurnAbort?: (_ctx: any) => void;
}

export {
  MAX_CONSECUTIVE_TRUNCATIONS, MAX_TOTAL_TRUNCATIONS, notifyTrip,
} from './turn-guards-shared.js';

const MARKER_NOT_EXECUTED = 'was not executed';
const MARKER_OUTPUT_LIMIT = 'hit the output token limit';

/** True only for the SDK's synthetic truncated-tool-call failure result. */
function isTruncatedToolResult(event: unknown): boolean {
  if (!event || typeof event !== 'object') return false;
  const e = event as { type?: unknown; isError?: unknown; result?: unknown };
  if (e.type !== 'tool_execution_end' || e.isError !== true) return false;
  const text = extractToolResultText(e.result) ?? '';
  return text.includes(MARKER_NOT_EXECUTED) && text.includes(MARKER_OUTPUT_LIMIT);
}

export interface TruncationGuard {
  observe(event: unknown): void;
  isTripped(): boolean;
  getTripMessage(): string | undefined;
}

/**
 * Circuit breaker over one session.prompt() pump. A successful tool result
 * resets the consecutive counter (the model may legitimately recover after
 * one truncated attempt), while the total cap still bounds alternation.
 */
export { createTruncationGuard } from './turn-guards-truncation.js';

export {
  createRepetitiveToolCallGuard,
  type RepetitiveToolCallGuard,
  type RepetitiveGuardOptions,
  REPETITIVE_TOOL_LOOP_MESSAGE,
  REPETITIVE_EMPTY_SEARCH_MESSAGE,
  MAX_TOTAL_TOOL_CALLS_PER_TURN,
  DEFAULT_TOOL_CALL_BUDGET,
  TOOL_BUDGET_REACHED_MESSAGE,
  TOKEN_HEADROOM_REACHED_MESSAGE,
  resolveDynamicToolBudget,
  extractUsableTokens,
  formatToolBudgetMessage,
} from './repetitive-tool-call-guard.js';

export interface ScratchpadGuardOptions {
  strict?: boolean;
  session?: unknown;
}

export interface ScratchpadGuard {
  observe(event: unknown): void;
}

function extractAssistantToolInfo(msg: unknown): { text: string; toolNames: string[] } | null {
  if (!msg || typeof msg !== 'object') return null;
  const m = msg as { role?: unknown; content?: unknown };
  if (m.role !== 'assistant' || !Array.isArray(m.content)) return null;
  const texts: string[] = [];
  const toolNames: string[] = [];
  for (const b of m.content) {
    const blk = b as { type?: unknown; text?: unknown; name?: unknown };
    if (blk?.type === 'text' && typeof blk.text === 'string') texts.push(blk.text);
    else if (blk?.type === 'toolCall' && typeof blk.name === 'string') toolNames.push(blk.name);
  }
  return { text: texts.join('\n'), toolNames };
}

function verifyScratchpad(text: string, meta: Record<string, unknown>, strict: boolean, session?: unknown): void {
  try {
    assertScratchpadBeforeToolCall(text);
  } catch (err) {
    const reason = err instanceof ScratchpadError ? err.reason : String(err);
    logger.warn('PI_SCRATCHPAD_MISSING', { ...meta, reason });
    if (strict) {
      requestSessionAbort(session);
      throw err;
    }
  }
}

interface ScratchpadState { text: string; checked: boolean; pending: number; }

function stepScratchpadState(state: ScratchpadState, e: Record<string, unknown>, strict: boolean, session?: unknown): void {
  if (e.type === 'message_start') { state.text = ''; state.checked = false; state.pending = 0; return; }
  const ame = e.assistantMessageEvent as { type?: unknown; delta?: unknown } | undefined;
  if (e.type === 'message_update' && ame?.type === 'text_delta' && typeof ame.delta === 'string') { state.text += ame.delta; return; }
  if (e.type === 'message_end') {
    const info = extractAssistantToolInfo(e.message);
    if (!info || info.toolNames.length === 0 || state.checked) return;
    state.checked = true;
    state.pending = info.toolNames.length;
    verifyScratchpad(info.text || state.text, { toolName: info.toolNames[0], toolNames: info.toolNames }, strict, session);
    // SA4E-445 JJ2 fix: live-context calibration belongs to the repetitive
    // guard (its own `message_end` dispatch), never to the scratchpad state.
    return;
  }
  if (e.type === 'tool_execution_start' && !state.checked) {
    state.checked = true;
    verifyScratchpad(state.text, { toolName: String(e.toolName ?? '?'), toolCallId: String(e.toolCallId ?? '') }, strict, session);
  } else if (e.type === 'tool_execution_end') {
    if (state.pending > 0) state.pending--;
    if (state.pending === 0) { state.text = ''; state.checked = false; }
  }
}

/**
 * SA4E-421 (Wave 4): observes assistant messages before tool calls and logs
 * PI_SCRATCHPAD_MISSING when `<scratchpad>` is missing/invalid (non-blocking by
 * default; opt-in `strict` mode aborts and throws ScratchpadError).
 */
export function createScratchpadGuard(opts: ScratchpadGuardOptions = {}): ScratchpadGuard {
  const strict = Boolean(opts.strict);
  const state: ScratchpadState = { text: '', checked: false, pending: 0 };
  return {
    observe(event) {
      if (!event || typeof event !== 'object') return;
      stepScratchpadState(state, event as Record<string, unknown>, strict, opts.session);
    },
  };
}
