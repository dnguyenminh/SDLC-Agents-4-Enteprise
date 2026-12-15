/**
 * AssistantRepetitionMonitor — stream-level breaker for degenerate generation.
 *
 * Root cause (UAT 17/10, run 19:12): after the last tool call the local model
 * fell into a generation loop and printed the same file-name pair (~120 chars)
 * ~500 times inside ONE paragraph — 71 KB streamed over ~11 minutes. The
 * block-perseveration scan (splitCompletedBlocks) can never see this: a
 * paragraph with no blank line is a single block and it never "repeats".
 *
 * Short cycle fix: local models also degenerate into short cycles (1-8 chars,
 * e.g. ".\n\n", ".\n", ". ", ")\n") repeating consecutively >= 15 times.
 * Short cycle detection trips immediately within ~20-80 chars instead of
 * requiring 1280+ chars. Pure newlines or whitespace are explicitly ignored.
 */
export interface RepetitionMonitorOptions {
  /** Max chars of streamed text kept for matching (default 20_000). */
  windowChars?: number;
  /** Probe length taken from the end of the stream (default 64). */
  unitChars?: number;
  /** Occurrences of the probe in the window that count as degeneration (default 20). */
  minRepeats?: number;
  /** Occurrences of word-length units (L >= 3) that count as short cycle degeneration (default 5). */
  minWordRepeats?: number;
}

export const DEFAULT_REPETITION_WINDOW_CHARS = 20_000;
export const DEFAULT_REPETITION_UNIT_CHARS = 64;
export const DEFAULT_REPETITION_MIN_REPEATS = 20;

const BORDER_CHARS = new Set(['─', '━', '═', '-', '=', '_', '~', '*', '#', '|', ':', ' ', '\t']);

function isIgnoredBorder(unit: string): boolean {
  if (unit.includes('\n')) return false;
  for (let i = 0; i < unit.length; i++) {
    if (!BORDER_CHARS.has(unit[i])) return false;
  }
  return true;
}

function isIgnoredCycle(unit: string, L: number): boolean {
  if (isIgnoredBorder(unit)) return true;
  // Ignore units consisting purely of whitespace, newlines, carriage returns, or tabs.
  // Consecutive newlines or blank lines must NEVER be treated as a degenerate generation loop.
  if (/^[\r\n\s]+$/.test(unit)) return true;
  // Unit must contain at least one visible non-whitespace char.
  if (!/[^\r\n\s]/.test(unit)) return true;
  if (L === 1 && /[a-zA-Z0-9]/.test(unit)) return true;
  if (/^[a-zA-Z0-9]$/.test(unit[0]) && unit.split('').every((c) => c === unit[0])) return true;
  return false;
}

function fundamentalLength(unit: string): number {
  for (let subLen = 1; subLen <= 2; subLen++) {
    if (unit.length > subLen && unit.length % subLen === 0) {
      if (unit.slice(0, subLen).repeat(unit.length / subLen) === unit) return subLen;
    }
  }
  return unit.length;
}

export const DEFAULT_SHORT_CYCLE_MIN_REPEATS = 15;
export const DEFAULT_WORD_CYCLE_MIN_REPEATS = 5;

/**
 * Finds if tail ends with a short cycle of length L (1..maxCycleLen) repeating >= threshold times.
 * Dynamically scales threshold: units with fundamental L >= 3 use minWordRepeats (default 5),
 * while short units with L = 1..2 use minRepeats (default 15) to prevent false-positives on punctuation.
 * Returns the cycle unit string, or null if none found.
 */
export function findShortCycleUnit(
  tail: string,
  minRepeats = DEFAULT_SHORT_CYCLE_MIN_REPEATS,
  maxCycleLen = 8,
  minWordRepeats = DEFAULT_WORD_CYCLE_MIN_REPEATS
): string | null {
  const maxNeeded = maxCycleLen * Math.max(minRepeats, minWordRepeats);
  const text = tail.length > Math.max(200, maxNeeded) ? tail.slice(-Math.max(200, maxNeeded)) : tail;
  for (let L = 1; L <= maxCycleLen; L++) {
    const unit = text.slice(-L);
    if (isIgnoredCycle(unit, L)) continue;
    const requiredRepeats = fundamentalLength(unit) >= 3 ? minWordRepeats : minRepeats;
    if (text.length < L * requiredRepeats) continue;
    if (text.endsWith(unit.repeat(requiredRepeats))) return unit;
  }
  return null;
}

/** Returns true if tail contains a short cycle (1-8 chars) repeating >= dynamic threshold times consecutively. */
export function detectShortCycle(
  tail: string,
  minRepeats = DEFAULT_SHORT_CYCLE_MIN_REPEATS,
  maxCycleLen = 8,
  minWordRepeats = DEFAULT_WORD_CYCLE_MIN_REPEATS
): boolean {
  return findShortCycleUnit(tail, minRepeats, maxCycleLen, minWordRepeats) !== null;
}

export class AssistantRepetitionMonitor {
  private buffer = '';
  private readonly windowChars: number;
  private readonly unitChars: number;
  private readonly minRepeats: number;
  private readonly minWordRepeats: number;

  constructor(options: RepetitionMonitorOptions = {}) {
    this.windowChars = clampInt(options.windowChars, 1_000, 200_000, DEFAULT_REPETITION_WINDOW_CHARS);
    this.unitChars = clampInt(options.unitChars, 16, 512, DEFAULT_REPETITION_UNIT_CHARS);
    this.minRepeats = clampInt(options.minRepeats, 3, 500, DEFAULT_REPETITION_MIN_REPEATS);
    this.minWordRepeats = clampInt(options.minWordRepeats, 2, 50, DEFAULT_WORD_CYCLE_MIN_REPEATS);
  }

  /** Feed one streamed text delta; true = degeneration detected (trip once). */
  push(delta: string): boolean {
    if (!delta) return false;
    this.buffer += delta;
    if (this.buffer.length > this.windowChars) {
      this.buffer = this.buffer.slice(-this.windowChars);
    }
    if (detectShortCycle(this.buffer, DEFAULT_SHORT_CYCLE_MIN_REPEATS, 8, this.minWordRepeats)) return true;
    if (this.buffer.length < this.unitChars * this.minRepeats) return false;
    return this.detectLongRepetition();
  }

  private detectLongRepetition(): boolean {
    const probe = this.buffer.slice(-this.unitChars);
    if (!/[^\r\n\s]/.test(probe)) return false;
    let count = 0;
    let from = 0;
    for (;;) {
      const at = this.buffer.indexOf(probe, from);
      if (at === -1) break;
      count++;
      if (count >= this.minRepeats) return true;
      from = at + probe.length;
    }
    return false;
  }

  /**
   * CHAT-LOOP-CONT: the text BEFORE the degenerate tail — the "last coherent
   * point" anchor for the auto-continuation prompt.
   */
  uniqueTail(maxChars = 500): string {
    const longTail = this.extractLongProbeTail(maxChars);
    if (longTail !== null) return longTail;
    const shortUnit = findShortCycleUnit(this.buffer, DEFAULT_SHORT_CYCLE_MIN_REPEATS, 8, this.minWordRepeats);
    if (shortUnit) return this.extractShortCycleTail(shortUnit, maxChars);
    return this.buffer.length > maxChars ? this.buffer.slice(-maxChars) : this.buffer;
  }

  private extractShortCycleTail(shortUnit: string, maxChars: number): string {
    const L = shortUnit.length;
    let runStart = this.buffer.length - L;
    while (runStart >= L && this.buffer.slice(runStart - L, runStart) === shortUnit) {
      runStart -= L;
    }
    const tail = this.buffer.slice(0, runStart);
    return tail.length > maxChars ? tail.slice(-maxChars) : tail;
  }

  private extractLongProbeTail(maxChars: number): string | null {
    if (this.buffer.length < this.unitChars) return null;
    const probe = this.buffer.slice(-this.unitChars);
    let runStart = this.buffer.length - probe.length;
    let runLength = 1;
    let searchEnd = runStart - 1;
    while (searchEnd >= 0) {
      const at = this.buffer.lastIndexOf(probe, searchEnd);
      if (at === -1 || at + probe.length !== runStart) break;
      runStart = at;
      runLength++;
      searchEnd = at - 1;
    }
    if (runLength < 2) return null;
    const tail = this.buffer.slice(0, runStart);
    return tail.length > maxChars ? tail.slice(-maxChars) : tail;
  }

  /** Test/debug snapshot: current window length. */
  get windowLength(): number {
    return this.buffer.length;
  }
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  const n = Math.trunc(value as number);
  return Math.min(Math.max(n, min), max);
}
