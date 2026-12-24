/**
 * SA4E-469 AC-C.7 — short-TTL rerank cache keyed by sha256(query hash + candidate ids).
 * Keys are hashes only: the query text and the document text are never stored or logged.
 */
import { createHash } from 'node:crypto';
/** Hash of the query + ordered candidate ids. */
export function rerankCacheKey(query: string, ids: readonly number[]): string {
  const q = createHash('sha256').update(query).digest('hex');
  return createHash('sha256').update(`${q}|${ids.join(',')}`).digest('hex');
}
interface Slot { readonly expiresAt: number; readonly scores: readonly number[] }
/** Small in-memory TTL cache (bounded: oldest slot evicted past MAX_SLOTS). */
export class RerankCache {
  /** Bound keeps the memory flat under a long-lived server. */
  private static readonly MAX_SLOTS = 500;
  private readonly slots = new Map<string, Slot>();
  constructor(private readonly now: () => number = Date.now) {}
  /** Cached scores, or undefined when absent/expired. */
  get(key: string): readonly number[] | undefined {
    const slot = this.slots.get(key);
    if (!slot) return undefined;
    if (slot.expiresAt <= this.now()) { this.slots.delete(key); return undefined; }
    return slot.scores;
  }
  /** Store scores for ttlSec seconds (0 = do not cache). */
  set(key: string, scores: readonly number[], ttlSec: number): void {
    if (ttlSec <= 0) return;
    if (this.slots.size >= RerankCache.MAX_SLOTS) this.slots.delete(this.slots.keys().next().value as string);
    this.slots.set(key, { expiresAt: this.now() + ttlSec * 1000, scores });
  }
  /** Drop everything (tests, model change). */
  clear(): void { this.slots.clear(); }
}
