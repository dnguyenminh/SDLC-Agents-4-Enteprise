/**
 * DEFECT-CHAT16K-06 — Detect terminal LLM errors (`stopReason === 'error'` or
 * non-empty `errorMessage`) after `session.prompt()` so provider failures like
 * `HTTP 400 exceed_context_size_error` are never swallowed as `ok: true`.
 */
import type { EventCollector } from '../pi-event-mapper.js';

export const SESSION_PROMPT_ERROR_CODE = 'PI_SESSION_LLM_ERROR';
export const OUTPUT_TRUNCATED_EMPTY_MESSAGE =
  'PI_OUTPUT_TRUNCATED_EMPTY: Model output was cut off at token limit (stopReason=length) before producing any response.';

export class SessionPromptError extends Error {
  readonly code = SESSION_PROMPT_ERROR_CODE;
  constructor(message: string) {
    super(message);
    this.name = 'SessionPromptError';
  }
}

export function isSessionPromptError(err: unknown): err is SessionPromptError {
  return err instanceof SessionPromptError || (err as { code?: unknown })?.code === SESSION_PROMPT_ERROR_CODE;
}

/**
 * True when the error is "the model was cut off BEFORE any visible text".
 *
 * SA4E-445 (live run `preuat-qwen16k`, 2026-12-06): the coordinator's turn
 * hit the token limit while it was still REASONING ⇒ `stopReason=length` and
 * NO visible text ⇒ this error aborted the turn BEFORE the delivery path ⇒
 * the deterministic fallback report (P0-A) was NEVER delivered ⇒ the user got
 * NO report (`G1=0`, `I3=VIOLATED`). The coordinator recovery delivers the
 * deterministic report instead — the error stays loud only when there is
 * nothing to report.
 *
 * @param err - The thrown error
 */
export function isOutputTruncatedEmptyError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return message.includes('PI_OUTPUT_TRUNCATED_EMPTY');
}

interface SessionMsgLike {
  role?: unknown;
  content?: unknown;
  stopReason?: unknown;
  errorMessage?: unknown;
}

function readSessionMessages(session: unknown): SessionMsgLike[] {
  const s = session as { messages?: unknown; state?: { messages?: unknown } } | null | undefined;
  if (Array.isArray(s?.messages)) return s.messages as SessionMsgLike[];
  if (Array.isArray(s?.state?.messages)) return s.state.messages as SessionMsgLike[];
  return [];
}

/** Snapshot of current session transcript length before invoking `session.prompt()`. */
export function getSessionMessageCount(session: unknown): number {
  return readSessionMessages(session).length;
}

function extractVisibleText(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => {
      const blk = b as { type?: unknown; text?: unknown };
      return blk?.type === 'text' && typeof blk.text === 'string' ? blk.text : '';
    })
    .join('')
    .trim();
}

function hasAnyVisibleReply(
  msgs: ReadonlyArray<SessionMsgLike>,
  startIdx: number,
  collectorText?: string,
): boolean {
  if (typeof collectorText === 'string' && collectorText.trim().length > 0) return true;
  for (let i = startIdx; i < msgs.length; i++) {
    if (msgs[i]?.role === 'assistant' && extractVisibleText(msgs[i].content).length > 0) return true;
  }
  return false;
}

function errorFromAssistant(stopReason: unknown, errorMessage: unknown, hasVisibleText: boolean): string | undefined {
  if (stopReason === 'aborted') return undefined;
  const errText = typeof errorMessage === 'string' && errorMessage.trim() ? errorMessage.trim() : undefined;
  if (stopReason === 'error') return errText ?? 'LLM request failed (stopReason=error)';
  if (errText) return errText;
  if (stopReason === 'length' && !hasVisibleText) return OUTPUT_TRUNCATED_EMPTY_MESSAGE;
  return undefined;
}

/**
 * Inspects the latest assistant message produced by this `session.prompt()` call
 * (both newly appended session messages and event collector) and returns the
 * error message when the provider failed or cut off with an empty response.
 */
export function extractSessionPromptError(
  session: unknown,
  beforeMsgCount: number,
  collector: Pick<EventCollector, 'stopReason' | 'errorMessage' | 'text'>,
): string | undefined {
  const msgs = readSessionMessages(session);
  const startIdx = Math.max(0, beforeMsgCount);
  const visible = hasAnyVisibleReply(msgs, startIdx, collector.text);
  for (let i = msgs.length - 1; i >= startIdx; i--) {
    if (msgs[i]?.role !== 'assistant') continue;
    return errorFromAssistant(msgs[i].stopReason, msgs[i].errorMessage, visible);
  }
  return errorFromAssistant(collector.stopReason, collector.errorMessage, visible);
}
