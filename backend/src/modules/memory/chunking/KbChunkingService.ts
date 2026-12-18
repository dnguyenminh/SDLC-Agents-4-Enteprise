/**
 * KbChunkingService — the split-only chunking of the KB path (TDD §5.3).
 *
 * The service REUSES the shipped `Chunker` (overlap 0, `maxTokens` 512, the
 * hard character ceiling 4000) and NEVER truncates: the 4,000 characters /
 * 512 tokens are the limits of ONE chunk AFTER the split, not a cut of the
 * document. A text longer than the ceiling is SPLIT into several chunks — no
 * character is dropped.
 *
 * The token counter is INJECTED so the count of a chunk matches the embedding
 * model. A counter failure is `KB_CHUNKING_FAILED` — an incompatible fallback
 * count is never used silently.
 */
import { Chunker, type TokenCounter } from '../../../engine/parsers/embedding/chunker.js';
import { CONSERVATIVE_CHARS_PER_TOKEN } from '../../../engine/enrichment/token-estimator.js';
import type { Actor } from '../security/ActorResolver.js';
import type { TrustTier } from '../security/TrustTierClassifier.js';
import { sha256Hex, type ChunkDraft, type ChunkMetadata, type ChunkSet } from './ChunkMetadata.js';

/** The token ceiling of one chunk (TDD §7.7). */
export const KB_CHUNK_MAX_TOKENS = 512;

/** The character ceiling of one chunk (TDD §7.7). */
export const KB_CHUNK_MAX_CHARS = 4000;

/** The fail-closed error of the chunking (TDD §5.4). */
export class KbChunkingError extends Error {
  readonly code = 'KB_CHUNKING_FAILED';

  constructor(message: string) {
    super(message);
    this.name = 'KbChunkingError';
  }
}

/** The context of one split — the attribution of the chunks. */
export interface KbChunkingInput {
  text: string;
  sourceFilePath: string;
  page?: number | null;
  headingPath?: string;
  type: string;
  tier: string;
  scope: string;
  projectId: string;
  actor: Actor;
  trustTier: TrustTier;
}

/**
 * The conservative token counter — the shipped estimator (3 characters per
 * token). It NEVER under-estimates, so the stored `token_count` is safe for
 * the `token_count <= 512` constraint of the chunk schema.
 */
export const conservativeTokenCounter: TokenCounter = (text: string): number =>
  Math.ceil((text?.length ?? 0) / CONSERVATIVE_CHARS_PER_TOKEN);

export class KbChunkingService {
  private readonly chunker: Chunker;

  constructor(options: { tokenCounter?: TokenCounter } = {}) {
    this.chunker = new Chunker(KB_CHUNK_MAX_TOKENS, 0, {
      tokenCounter: options.tokenCounter ?? conservativeTokenCounter,
      maxChars: KB_CHUNK_MAX_CHARS,
    });
  }

  /** Split the text — the chunks cover the WHOLE text (split-only). */
  async split(input: KbChunkingInput): Promise<ChunkSet> {
    const chunks = this.chunk(input.text);
    return { chunks: chunks.map((chunk) => this.toDraft(chunk.text, chunk.tokenCount, input)) };
  }

  /** The chunks of the text — a counter failure is KB_CHUNKING_FAILED. */
  private chunk(text: string): { text: string; tokenCount: number }[] {
    try {
      return this.chunker.chunk(text);
    } catch {
      throw new KbChunkingError('the token counter failed — the chunking is refused');
    }
  }

  /** The draft of one chunk — the content hash is the hash of the MASKED body. */
  private toDraft(
    body: string, tokenCount: number, input: KbChunkingInput,
  ): ChunkDraft {
    const metadata: ChunkMetadata = {
      sourceFilePath: input.sourceFilePath,
      page: input.page ?? null,
      headingPath: input.headingPath ?? '',
      chunkIndex: 0,
      tokenCount,
      contentHash: sha256Hex(body),
      ingestedAt: new Date().toISOString(),
      type: input.type,
      tier: input.tier,
      scope: input.scope,
      projectId: input.projectId,
      actor: input.actor,
      trustTier: input.trustTier,
      quarantineState: 'none',
      masked: true,
    };
    return { metadata, body };
  }
}
