/**
 * SA4E-445 — the coalescing buffer behind `createThinkingForwarder`.
 * Flushes on a timer, when the buffer is large and at settle. Content is
 * never logged.
 */
import { logger } from '../../logger.js';
import type { PeerThinkingLiveEvent } from './models/peer-thinking-event.js';

/** Buffer that coalesces thinking deltas into one emitted event. */
export class ThinkingBuffer {
  private buffer = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  // SA4E-445 Bug #4: after dispose() the turn is over — a late delta (the
  // model still streaming after the abort) must never reach the transcript.
  private disposed = false;

  constructor(
    private readonly emit: (e: PeerThinkingLiveEvent) => void,
    private readonly tabId: string,
    private readonly flushMs: number,
    private readonly maxChars: number,
  ) {}

  /** Appends a delta; flushes immediately when the buffer is large enough. */
  push(text: string): void {
    if (this.disposed || !text) return;
    this.buffer += text;
    if (this.buffer.length >= this.maxChars) { this.flush(); return; }
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.flushMs);
  }

  /** Emits the buffered text (no-op when disposed or empty). */
  flush(): void {
    if (this.disposed) return;
    this.clear();
    if (!this.buffer) return;
    const text = this.buffer;
    this.buffer = '';
    try {
      this.emit({ tabId: this.tabId, text });
    } catch {
      logger.warn('peer thinking emit failed', { tabId: this.tabId }); // no content (BR-12)
    }
  }

  /** Emits what arrived BEFORE dispose, then makes every later push a no-op. */
  dispose(): void {
    if (this.disposed) return;
    this.flush(); // emit what arrived BEFORE dispose
    this.clear();
    this.buffer = '';
    this.disposed = true; // …and make every later push()/flush() a no-op
  }

  /** Drops the pending flush timer. */
  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
