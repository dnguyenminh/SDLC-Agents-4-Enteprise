/**
 * Collapse a tool result that is BYTE-IDENTICAL to an earlier result of the
 * same tool in this turn.
 *
 * LIVE EVIDENCE (session `19-17-04-973Z`, 2026-12-23): the model re-ran one
 * script with invented flags (`--summary`, `--by-dir`, `--top-level-only`…).
 * The script ignores unknown flags, so all 12 calls returned the SAME output;
 * the args differed every time, so the repeat guards never saw a loop. The
 * duplicate is replaced by a short note that tells the model its argument
 * change had no effect — it stops paying for the same text and can pivot.
 */
import { createHash } from 'node:crypto';
import { eventText } from './tool-feedback-enoent.js';
import { toolsWithCategory } from './tool-capability-registry.js';
import type { FeedbackResultEvent, FeedbackResultPatch } from './models/tool-feedback.js';

/** Results shorter than this are cheap; collapsing them would only hide data. */
const MIN_DEDUPE_CHARS = 500;
/** Tools with their own dedupe (read ledger) or whose repeats are meaningful (polling). */
const EXEMPT_TOOLS: ReadonlySet<string> = toolsWithCategory('dedupeExempt');

/** Per-turn memory of the result hashes seen per tool. */
export class ResultRepeatDedupe {
  private readonly seen = new Map<string, number>();
  private calls = 0;

  /** Forget the previous turn. */
  reset(): void {
    this.seen.clear();
    this.calls = 0;
  }

  /**
   * Replace an identical repeat with a short note (non-error result only).
   * @param e the tool result event
   * @param prior the patch produced by the earlier rules (its text is the one hashed)
   */
  handle(e: FeedbackResultEvent, prior: FeedbackResultPatch | undefined): FeedbackResultPatch | undefined {
    this.calls++;
    if (e.isError || EXEMPT_TOOLS.has(e.toolName)) return prior;
    const text = prior ? prior.content.map((c) => c.text).join('\n') : eventText(e);
    if (text.length < MIN_DEDUPE_CHARS) return prior;
    const key = `${e.toolName}:${createHash('sha1').update(text).digest('hex')}`;
    const first = this.seen.get(key);
    if (first === undefined) { this.seen.set(key, this.calls); return prior; }
    return { content: [{ type: 'text', text: repeatNote(e.toolName, first, text.length) }] };
  }
}

/** The note that replaces an identical repeat. */
function repeatNote(toolName: string, firstCall: number, chars: number): string {
  return `[IDENTICAL RESULT] This ${toolName} output (${chars} chars) is byte-identical to tool call #${firstCall} of this turn — ` +
    'the arguments you changed had NO effect (unknown flags are ignored). Do not repeat it: use the earlier result, ' +
    'or change the approach (different command, a filter, or write the output to a file and read a slice).';
}
