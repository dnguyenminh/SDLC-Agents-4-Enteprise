/**
 * Semantic cache for RAG answers (SA4E-445 / B1).
 *
 * - The cache key is SHA-256 over the UTF-8 normalised query, so Unicode text
 *   (e.g. Vietnamese) keeps its distinct meaning instead of collapsing into
 *   the same key as an unrelated query.
 * - Every entry remembers the document it was produced from, so
 *   `invalidate(docId)` drops exactly the answers derived from that document.
 */
import { createHash } from 'node:crypto';

export interface CacheEntry {
  answer: string;
  source_layer: string;
  created_at: number;
  ttl: number;
  /** Document this answer was produced from (drives invalidate). */
  doc_id: string;
}

/** Entry fields supplied by the caller; the cache owns the rest. */
export type CacheEntryInput = Omit<CacheEntry, 'created_at' | 'doc_id'>;

export class SemanticCache {
  private readonly store = new Map<string, CacheEntry>();

  /**
   * Unicode-safe normalisation: every Unicode letter and digit survives
   * (NFKC), everything else folds to a single space.
   */
  private sanitize(input: string): string {
    return input.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').toLowerCase().trim();
  }

  private hashKey(docId: string, intent: string, query: string): string {
    const raw = `${docId}:${intent}:${this.sanitize(query)}`;
    return createHash('sha256').update(raw, 'utf8').digest('hex');
  }

  async get(docId: string, intent: string, query: string): Promise<CacheEntry | null> {
    const key = this.hashKey(docId, intent, query);
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.created_at + entry.ttl) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  async set(docId: string, intent: string, query: string, entry: CacheEntryInput): Promise<void> {
    const key = this.hashKey(docId, intent, query);
    this.store.set(key, { ...entry, doc_id: docId, created_at: Date.now() });
  }

  /** Drop every cached answer derived from `docId` (re-ingest invalidation). */
  async invalidate(docId: string): Promise<void> {
    for (const [key, entry] of this.store) {
      if (entry.doc_id === docId) this.store.delete(key);
    }
  }
}
