/**
 * KSA-169: Chunker — Split text into overlapping chunks for embedding.
 * Uses token-based splitting with configurable overlap.
 *
 * SA4E-460 (TDD §5.3): the KB chunk path extends the chunker with an
 * INJECTABLE token counter and an optional CHARACTER ceiling. The shipped
 * behaviour (a constructor without options) is UNCHANGED — the existing
 * callers keep the overlap semantics.
 *
 * The governed path is SPLIT-ONLY: a text is NEVER truncated. A unit that is
 * longer than the character ceiling is FRAGMENTED — every character is kept,
 * the unit is split. No `slice` ever drops a tail.
 */

export interface Chunk {
  text: string;
  index: number;
  tokenCount: number;
  startOffset: number;
  endOffset: number;
}

/** Counts the model tokens of a text — injected so the count matches the model. */
export type TokenCounter = (text: string) => number;

/** The options of the governed (KB) chunking path. */
export interface ChunkerOptions {
  /** The token counter — the count of a chunk must match the embedding model. */
  tokenCounter?: TokenCounter;
  /** The hard character ceiling of ONE chunk (4000 in the KB path). */
  maxChars?: number;
}

export class Chunker {
  private maxTokens: number;
  private overlap: number;
  private tokenCounter: TokenCounter;
  private maxChars: number | null;
  private governed: boolean;

  constructor(maxTokens: number = 512, overlap: number = 128, options: ChunkerOptions = {}) {
    this.maxTokens = maxTokens;
    this.overlap = overlap;
    this.tokenCounter = options.tokenCounter ?? countWords;
    this.maxChars = options.maxChars ?? null;
    this.governed = options.tokenCounter !== undefined || options.maxChars !== undefined;
  }

  /** Split text into chunks. Returns single chunk if <= maxTokens. */
  chunk(text: string): Chunk[] {
    if (!this.governed) return this.chunkWithOverlap(text);
    return this.chunkWithinCeiling(text);
  }

  getMaxTokens(): number {
    return this.maxTokens;
  }

  getOverlap(): number {
    return this.overlap;
  }

  /** The shipped path — the overlapping word windows (UNCHANGED). */
  private chunkWithOverlap(text: string): Chunk[] {
    const words = text.split(/\s+/).filter(Boolean);
    const totalTokens = words.length;

    if (totalTokens <= this.maxTokens) {
      return [{
        text,
        index: 0,
        tokenCount: totalTokens,
        startOffset: 0,
        endOffset: text.length,
      }];
    }

    const chunks: Chunk[] = [];
    let start = 0;
    let chunkIndex = 0;

    while (start < words.length) {
      const end = Math.min(start + this.maxTokens, words.length);
      const chunkWords = words.slice(start, end);
      const chunkText = chunkWords.join(' ');

      chunks.push({
        text: chunkText,
        index: chunkIndex,
        tokenCount: chunkWords.length,
        startOffset: start,
        endOffset: end,
      });

      chunkIndex++;
      start += this.maxTokens - this.overlap;

      if (start >= words.length) break;
    }

    return chunks;
  }

  /**
   * The governed path — a greedy packing under the token + character ceiling.
   *
   * The offsets refer to the WHITESPACE-NORMALISED text (the units are joined
   * by one space) — the coverage of the source is never reduced.
   */
  private chunkWithinCeiling(text: string): Chunk[] {
    const chunks: Chunk[] = [];
    let buffer = '';
    let offset = 0;
    for (const piece of this.units(text)) {
      const candidate = buffer.length > 0 ? `${buffer} ${piece}` : piece;
      if (buffer.length > 0 && !this.fits(candidate)) {
        chunks.push(this.toChunk(chunks.length, buffer, offset));
        offset += buffer.length + 1;
        buffer = piece;
        continue;
      }
      buffer = candidate;
    }
    if (buffer.length > 0) chunks.push(this.toChunk(chunks.length, buffer, offset));
    return chunks;
  }

  /** The units of the text — an oversized unit is fragmented, never dropped. */
  private *units(text: string): Generator<string> {
    for (const unit of text.split(/\s+/).filter(Boolean)) {
      if (this.withinChars(unit)) {
        yield unit;
        continue;
      }
      yield* this.fragment(unit);
    }
  }

  /** The fragments of an oversized unit — every character is kept. */
  private *fragment(unit: string): Generator<string> {
    let rest = unit;
    while (rest.length > 0) {
      const size = this.pieceSize(rest);
      yield rest.substring(0, size);
      rest = rest.substring(size);
    }
  }

  /** The size of the next fragment — the largest prefix that fits the ceilings. */
  private pieceSize(text: string): number {
    let size = Math.min(text.length, this.maxChars ?? text.length);
    while (size > 1 && this.tokenCounter(text.substring(0, size)) > this.maxTokens) {
      size = Math.floor(size / 2);
    }
    return size;
  }

  /** Does the candidate fit under BOTH ceilings? */
  private fits(candidate: string): boolean {
    return this.withinChars(candidate) && this.tokenCounter(candidate) <= this.maxTokens;
  }

  /** Is the text under the character ceiling? */
  private withinChars(text: string): boolean {
    return this.maxChars === null || text.length <= this.maxChars;
  }

  /** The chunk of a packed buffer. */
  private toChunk(index: number, text: string, offset: number): Chunk {
    return {
      text,
      index,
      tokenCount: this.tokenCounter(text),
      startOffset: offset,
      endOffset: offset + text.length,
    };
  }
}

/** The shipped token estimate — the word count (the legacy semantics). */
function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}
