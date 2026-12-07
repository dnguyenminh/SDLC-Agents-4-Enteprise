/**
 * SA4E-445 BB8 — the consecutive-newline clamp of ONE token stream.
 *
 * LIVE EVIDENCE (session `75098fd8`, 2026-11-30): the coordinator bubbles
 * carried 80–280 consecutive `\n` (the markdown renderer showed a huge gap).
 * The clamp runs across the CHUNK boundaries of the same stream, so a token
 * stream cannot rebuild a wall of blank lines.
 *
 * (Split out of stream-handler.ts — one concern per file.)
 *
 * SA4E-445 PHẦN 11 (EE1) — THE TWO LEAKS OF THE CLAMP:
 *   1. the early return (`!content.includes('\n')`) did NOT reset the trailing
 *      newline run: the chunk `"Đoạn 1\n\n"` left `run = 2`, the chunk
 *      `"Đoạn 2"` returned early (the run stayed 2) and the next chunk
 *      `"\n\n"` was clamped AWAY (`run` 3, 4 > 2) ⇒ the paragraph break
 *      BETWEEN two paragraphs was lost ("Đoạn 1\n\nĐoạn 2Đoạn 3");
 *   2. a CRLF wall (`"\r\n\r\n\r\n"`) reset the run on every `\r` ⇒ the wall
 *      passed the clamp completely.
 *
 * SA4E-445 PHẦN 12 (FF7) — THE CRLF SPLIT ACROSS TWO CHUNKS:
 *   a `\r` at the end of a chunk and the `\n` at the start of the next one
 *   are ONE newline, but the clamp counted them as TWO ⇒ the paragraph
 *   break was clamped away one newline too early. The pending `\r` is now
 *   remembered per stream and the `\n` that completes it does NOT open a
 *   new newline.
 */

/** The max consecutive newlines of ONE bubble. */
export const MAX_STREAM_NEWLINES = 2;

/** The pending CR of a stream (a `\r` at the end of a chunk may become a CRLF). */
type PendingCR = 'emitted' | 'dropped';

/** The per-stream state of the clamp. */
interface ClampState {
  /** The trailing newline run after the last chunk. */
  run: number;
  /** The last char was a `\r` (the next chunk may start with the `\n`). */
  pendingCR?: PendingCR;
}

/** The result of ONE clamped chunk (the state travels in and out). */
interface ClampResult extends ClampState {
  /** The clamped text. */
  text: string;
}

/** ONE newline token of the clamp. */
interface NewlineStep {
  /** The text to emit (empty when the newline was clamped away). */
  text: string;
  /** The run after the newline. */
  run: number;
  /** The pending CR (a lone `\r` may still become a CRLF). */
  pendingCR?: PendingCR;
  /** The number of characters consumed. */
  size: number;
}

/** The step of a lone `\r` (it may still become the first half of a CRLF). */
function crStep(run: number): NewlineStep {
  const next = run + 1;
  const kept = next <= MAX_STREAM_NEWLINES;
  return { text: kept ? '\r' : '', run: next, pendingCR: kept ? 'emitted' : 'dropped', size: 1 };
}

/** The step of a lone `\n` (it may be the second half of a split CRLF). */
function lfStep(run: number, pendingCR?: PendingCR): NewlineStep {
  if (pendingCR) return { text: pendingCR === 'emitted' ? '\n' : '', run, size: 1 };
  const next = run + 1;
  return { text: next <= MAX_STREAM_NEWLINES ? '\n' : '', run: next, size: 1 };
}

/** The step of ONE newline token (a CRLF counts as ONE newline). */
function newlineStep(content: string, i: number, run: number, pendingCR?: PendingCR): NewlineStep {
  if (content[i] === '\r' && content[i + 1] === '\n') {
    const next = run + 1;
    return { text: next <= MAX_STREAM_NEWLINES ? '\r\n' : '', run: next, size: 2 };
  }
  if (content[i] === '\r') return crStep(run);
  return lfStep(run, pendingCR);
}

/** Clamp ONE chunk (the trailing newline run travels in and out). */
function clampChunk(content: string, state: ClampState): ClampResult {
  let text = '';
  let run = state.run;
  let pendingCR = state.pendingCR;
  let i = 0;
  while (i < content.length) {
    const ch = content[i]!;
    if (ch === '\r' || ch === '\n') {
      const step = newlineStep(content, i, run, pendingCR);
      text += step.text;
      run = step.run;
      pendingCR = step.pendingCR;
      i += step.size;
      continue;
    }
    run = 0;
    pendingCR = undefined;
    text += ch;
    i++;
  }
  return { text, run, pendingCR };
}

/** The per-stream state of the clamp (the trailing newline run of each stream). */
export class StreamNewlineClamp {
  private states = new Map<string, ClampState>();

  /** Clamp the consecutive newlines of a token chunk. */
  clamp(streamId: string, content: string): string {
    if (!content) return content;
    // A chunk WITHOUT any newline ends the previous run (the paragraph break
    // is over) — the old code kept the stale run and ate the NEXT break.
    if (!content.includes('\n') && !content.includes('\r')) {
      this.states.set(streamId, { run: 0 });
      return content;
    }
    const next = clampChunk(content, this.states.get(streamId) ?? { run: 0 });
    this.states.set(streamId, next);
    return next.text;
  }

  /** The stream is closed — the next one starts fresh. */
  close(streamId: string): void {
    this.states.delete(streamId);
  }

  /** Drop the clamp state of the closed streams. */
  clear(): void {
    this.states.clear();
  }
}
