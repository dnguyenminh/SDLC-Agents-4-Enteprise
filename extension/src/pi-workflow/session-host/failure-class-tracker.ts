/**
 * Same-tool, same-error-class failure tracker (A3).
 * Counts CONSECUTIVE failures of one tool with one error class regardless of
 * arguments, e.g. `read` ENOENT with a different path every time.
 *
 * SA4E-411 (12-Factor P1-2) — the tracker also owns the shared ErrorLedger and
 * feeds it in parallel with the streak count. When the ledger crosses the
 * escalation threshold it emits a `[ESCALATE TO HUMAN]` notification (it NEVER
 * throws — a throw would fall the turn back to the legacy engine).
 */
import { logger } from '../../logger.js';
import { ErrorLedger } from './error-ledger.js';

export type FailureClass = 'ENOENT' | 'PERMISSION' | 'BLOCKED_LS_FIRST' | 'INVALID_ARGS' | 'TIMEOUT' | 'OTHER';

/** Consecutive same-class failures before the circuit breaker trips. */
export const SAME_CLASS_FAILURE_LIMIT = 5;
/** Limit for a model that keeps ignoring the "run ls first" block. */
export const BLOCKED_LS_FIRST_LIMIT = 3;

/** Marker present in the tool_call block reason produced by A1. */
export const LS_FIRST_MARKER = 'Run ls on';

/** Corrective message for a class-based trip. */
export const REPETITIVE_TOOL_FAILURE_CLASS_MESSAGE = (failureClass: FailureClass, count: number): string =>
  `REPETITIVE_TOOL_FAILURE_CLASS: ${count} consecutive ${failureClass} failures of the same tool with different arguments. ` +
  'STOP guessing: list the parent directory with ls, copy exact names from the listing; do not guess paths.';

/** SA4E-411 (12-Factor P1-2) — active-entry count that triggers escalation. */
export const ERROR_LEDGER_ESCALATE_LIMIT = 3;
/** SA4E-411 — the soft notification emitted when the ledger crosses the limit. */
export const ERROR_LEDGER_ESCALATE_MESSAGE =
  '[ESCALATE TO HUMAN] Repeated same-class tool failures crossed the error-ledger threshold; a human should intervene.';
/** Sink for the escalation notification (the peer bus in production). */
export type EscalationHandler = (message: string) => void;

/** Flattens a tool result (string or `{content:[{text}]}`) into plain text. */
export function resultToText(result: unknown): string {
  if (typeof result === 'string') return result;
  const content = (result as { content?: unknown } | null | undefined)?.content;
  if (!Array.isArray(content)) return '';
  return content.map((c) => (typeof (c as { text?: unknown })?.text === 'string' ? (c as { text: string }).text : '')).join('\n');
}

/** Classifies the text of a FAILED tool result into an error class. */
export function classifyFailure(_toolName: string, resultText: string): FailureClass {
  if (resultText.includes(LS_FIRST_MARKER) && /ENOENT/.test(resultText)) return 'BLOCKED_LS_FIRST';
  // SA4E-445 P4: recognize FILE_NOT_FOUND (with underscore) & ALREADY_MISSING as ENOENT errors
  if (/\bENOENT\b|FILE_NOT_FOUND|ALREADY_MISSING|no such file|not found|does not exist/i.test(resultText)) return 'ENOENT';
  if (/EACCES|EPERM|permission denied/i.test(resultText)) return 'PERMISSION';
  if (/invalid|required|missing .*param|schema|validation/i.test(resultText)) return 'INVALID_ARGS';
  if (/timed? ?out|ETIMEDOUT/i.test(resultText)) return 'TIMEOUT';
  return 'OTHER';
}

/** Verdict of one observation. */
export interface FailureClassVerdict {
  trip: boolean;
  failureClass?: FailureClass;
  count: number;
}

/** Tracks the current (tool, class) streak. */
export class FailureClassTracker {
  /** SA4E-411 (12-Factor P1-2) — the shared per-session error ledger. */
  readonly ledger = new ErrorLedger();
  private tool: string | null = null;
  private cls: FailureClass | null = null;
  private count = 0;
  /** The current escalation episode already fired (emit once per episode). */
  private escalated = false;
  /** The escalation sink (defaults to a warning log). */
  private onEscalate: EscalationHandler = (m) => logger.warn(m);

  /** Wire a sink (e.g. the peer bus) for the human-escalation notification. */
  setEscalationHandler(fn: EscalationHandler): void { this.onEscalate = fn; }

  /** Feeds one finished tool call. */
  observe(toolName: string, failed: boolean, text: string): FailureClassVerdict {
    if (!failed) {
      this.ledger.resolve(toolName);
      if (this.tool === toolName) this.reset();
      this.escalateIfNeeded();
      return { trip: false, count: 0 };
    }
    const failureClass = classifyFailure(toolName, text);
    this.ledger.recordFailure(toolName, failureClass, text);
    const same = this.tool === toolName && this.cls === failureClass;
    this.tool = toolName;
    this.cls = failureClass;
    this.count = same ? this.count + 1 : 1;
    this.escalateIfNeeded();
    const limit = failureClass === 'BLOCKED_LS_FIRST' ? BLOCKED_LS_FIRST_LIMIT : SAME_CLASS_FAILURE_LIMIT;
    return { trip: this.count >= limit, failureClass, count: this.count };
  }

  /** Emit the escalation notification once when the ledger crosses the limit. */
  private escalateIfNeeded(): void {
    const hot = this.ledger.shouldEscalate(ERROR_LEDGER_ESCALATE_LIMIT);
    if (hot && !this.escalated) { this.escalated = true; this.onEscalate(ERROR_LEDGER_ESCALATE_MESSAGE); }
    else if (!hot) this.escalated = false;
  }

  /** Clears the streak. */
  reset(): void {
    this.tool = null;
    this.cls = null;
    this.count = 0;
  }
}
