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
import { KNOWN_MUTATING_TOOLS, toolsWithCategory } from './tool-capability-registry.js';
import { deriveDedupeMinChars, deriveLoopThresholds, type GuardPolicy } from './parametric-guards.js';
import type { FeedbackResultEvent, FeedbackResultPatch } from './models/tool-feedback.js';

/** Tools with their own dedupe (read ledger) or whose repeats are meaningful (polling). */
const EXEMPT_TOOLS: ReadonlySet<string> = toolsWithCategory('dedupeExempt');

function isLoopBreakExempt(e: FeedbackResultEvent): boolean {
  // Only exempt submit_finding; byte-identical kb_batch_index(action="status") repeats
  // within the same turn are a spin-loop (no progress between calls), not valid polling.
  return e.toolName === 'submit_finding';
}

/** Per-turn memory of result hashes seen per tool (ROI dedupe + Bayesian loop break). */
export class ResultRepeatDedupe {
  private readonly seen = new Map<string, { first: number; count: number }>();
  private calls = 0;
  private readonly policy?: Partial<GuardPolicy>;

  constructor(policy?: Partial<GuardPolicy>) {
    this.policy = policy;
  }

  /** Forget the previous turn. */
  reset(): void {
    this.seen.clear();
    this.calls = 0;
  }

  /**
   * Replace an identical repeat with a short note (non-error result only).
   * Byte-dedupe uses `deriveDedupeMinChars(stubLength, roiRatio)`; once repeat
   * count hits Bayesian `kWarn`, the 0-char loop-break applies (except polling
   * `kb_batch_index(action="status")` and `submit_finding`). Mutating tools reset.
   */
  handle(e: FeedbackResultEvent, prior: FeedbackResultPatch | undefined): FeedbackResultPatch | undefined {
    this.calls++;
    if (!e.isError && KNOWN_MUTATING_TOOLS.has(e.toolName)) {
      this.seen.clear();
      return prior;
    }
    if (e.isError || EXEMPT_TOOLS.has(e.toolName)) return prior;
    const text = prior ? prior.content.map((c) => c.text).join('\n') : eventText(e);
    const key = `${e.toolName}:${createHash('sha1').update(text).digest('hex')}`;
    const prev = this.seen.get(key);
    if (!prev) {
      this.seen.set(key, { first: this.calls, count: 1 });
      return prior;
    }
    prev.count += 1;
    const { kWarn } = deriveLoopThresholds(this.policy);
    const note = repeatNote(e.toolName, prev.first, text.length, prev.count >= kWarn);
    const minChars = prev.count >= kWarn && !isLoopBreakExempt(e)
      ? 0
      : deriveDedupeMinChars(note.length, this.policy?.dedupeRoiRatio);
    if (text.length < minChars) return prior;
    if (prev.count >= kWarn && isLoopBreakExempt(e)) return prior;
    return { content: [{ type: 'text', text: note }] };
  }
}

/** The note that replaces an identical repeat. */
function repeatNote(toolName: string, firstCall: number, chars: number, loopBreak: boolean): string {
  const prefix = loopBreak ? '[IDENTICAL RESULT] [LOOP BREAK]' : '[IDENTICAL RESULT]';
  return `${prefix} This ${toolName} output (${chars} chars) is byte-identical to tool call #${firstCall} of this turn — ` +
    'repeating the call had NO effect. Do not repeat it: use the earlier result or change approach.';
}
