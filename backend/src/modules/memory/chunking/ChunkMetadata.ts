/**
 * ChunkMetadata — the metadata of one grounded chunk (TDD §5.2).
 *
 * The metadata describes WHERE a chunk comes from (source path, page, heading
 * path), HOW it was produced (chunk index, token count, content hash, ingest
 * time) and WHO published it (type, tier, scope, project id, actor, trust
 * tier). The BODY of a chunk is never part of the metadata — only the MASKED
 * body reaches the database (B-19).
 */
import { createHash } from 'crypto';
import type { Actor } from '../security/ActorResolver.js';
import type { TrustTier } from '../security/TrustTierClassifier.js';

/** The publication state of a chunk (TDD §7.5). */
export type ChunkQuarantineState = 'none' | 'quarantined' | 'blocked';

/** The metadata of one chunk. */
export interface ChunkMetadata {
  sourceFilePath: string;
  page: number | null;
  headingPath: string;
  chunkIndex: number;
  tokenCount: number;
  contentHash: string;
  ingestedAt: string;
  type: string;
  tier: string;
  scope: string;
  projectId: string;
  /** SA4E-481: optional normalized git branch/worktree ref name. */
  refName?: string | null;
  actor: Actor;
  trustTier: TrustTier;
  quarantineState: ChunkQuarantineState;
  masked: boolean;
}

/** One chunk — the metadata + the MASKED body. */
export interface ChunkDraft {
  metadata: ChunkMetadata;
  body: string;
}

/** The result of one split. */
export interface ChunkSet {
  chunks: ChunkDraft[];
}

/** The sha256 of a text — the `content_hash` of the chunk (64 hex chars). */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
