/**
 * Tracks consecutive ENOENT misses per directory (A1). After
 * `ENOENT_LS_FORCE_AFTER` misses in one directory, further `read`s there are
 * blocked until the model lists that directory (or reads a file there).
 */
import * as path from 'node:path';

/** Consecutive ENOENT reads in one directory before `ls` is forced. */
export const ENOENT_LS_FORCE_AFTER = 2;

/** Normalized directory key (lower-case, resolved). */
export function directoryKey(filePath: string): string {
  return dirKeyOfDir(path.dirname(filePath));
}

/** Normalized key of a directory itself (used for `ls` targets). */
export function dirKeyOfDir(dir: string): string {
  return path.resolve(dir).toLowerCase();
}

/** Per-turn ENOENT counter keyed by directory. */
export class EnoentDirectoryTracker {
  private readonly misses = new Map<string, number>();

  /** Records a failed read whose file lives in `dir`. */
  recordMiss(dir: string): void {
    this.misses.set(dir, (this.misses.get(dir) ?? 0) + 1);
  }

  /** A successful `ls` of `dir` clears the state. */
  recordLs(dir: string): void {
    this.misses.delete(dir);
  }

  /** A successful read in `dir` clears the state. */
  recordHit(dir: string): void {
    this.misses.delete(dir);
  }

  /** True when the model must run `ls` on `dir` before reading there. */
  mustListFirst(dir: string): boolean {
    return (this.misses.get(dir) ?? 0) >= ENOENT_LS_FORCE_AFTER;
  }

  /** Clears everything (new turn). */
  reset(): void {
    this.misses.clear();
  }
}
