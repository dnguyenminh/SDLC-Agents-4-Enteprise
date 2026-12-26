/**
 * SA4E-479 — JobLogBuffer: the in-memory ring buffer of a job log (TDD 5). Keeps the last 500
 * redacted lines and tells the runner when to flush to the job row (every 1 s or 50 lines).
 */
import { redactSecrets } from './redactor.js';

/** Ring capacity (TDD 5). */
export const LOG_CAPACITY = 500;
/** Flush after this many new lines. */
export const FLUSH_LINES = 50;
/** Flush after this many ms since the last flush. */
export const FLUSH_INTERVAL_MS = 1000;

/** A bounded, redacting log buffer. */
export class JobLogBuffer {
  private readonly lines: string[] = [];
  private pending = 0;
  private flushedOnce = false;
  private lastFlush: number;

  /** @param now clock, injectable for tests */
  constructor(private readonly now: () => number = Date.now) {
    this.lastFlush = now();
  }

  /** Append one line (redacted, multi-line input split). */
  append(line: string): void {
    for (const part of redactSecrets(line).split(/\r?\n/)) {
      this.lines.push(part);
      if (this.lines.length > LOG_CAPACITY) this.lines.shift();
      this.pending += 1;
    }
  }

  /** True when there are unflushed lines waiting in memory. */
  get hasPending(): boolean {
    return this.pending > 0;
  }

  /** True when the buffer should be written to the job row. */
  shouldFlush(): boolean {
    if (!this.flushedOnce && this.pending > 0) return true;
    return this.pending >= FLUSH_LINES || (this.pending > 0 && this.now() - this.lastFlush >= FLUSH_INTERVAL_MS);
  }

  /** The tail to persist; marks the buffer flushed. */
  takeTail(): string {
    this.pending = 0;
    this.flushedOnce = true;
    this.lastFlush = this.now();
    return this.lines.join('\n');
  }

  /** Current line count. */
  get size(): number {
    return this.lines.length;
  }
}
