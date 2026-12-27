/**
 * The contracts of the governed chunk ingest (TDD §5.2).
 */
import type { GovernedMasker } from '../security/GovernedMasker.js';
import type { TrustSourceKind, TrustTierClassifier } from '../security/TrustTierClassifier.js';
import type { Actor } from '../security/ActorResolver.js';
import type { QuarantineService } from '../security/QuarantineService.js';
import type { GovernedAuditWriter } from '../security/GovernedAuditWriter.js';
import type { KbChunkingService } from './KbChunkingService.js';
import type { AstBodyChunkSource } from './AstBodyChunkSource.js';
import type { ChunkModelSpaceGuard } from '../vector/chunk/ChunkModelSpaceGuard.js';
import type { ChunkEmbedder, ChunkVectorWriter } from '../vector/chunk/ChunkVectorWriter.js';

/** The input of one governed chunk ingest. */
export interface GovernedChunkIngestInput {
  entryId: number;
  text: string;
  sourceFilePath: string;
  sourceKind: TrustSourceKind;
  insideAllowedRoot?: boolean;
  signals?: readonly string[];
  /** SA4E-478: the web source passed the allowlist (the classifier then holds it as tier web). */
  webAllowlisted?: boolean;
  projectId: string;
  scope: string;
  type: string;
  tier: string;
  actor: Actor;
  page?: number | null;
  headingPath?: string;
}

/** Where a chunk sits in its source: the heading path and the page (null = the source has no page markers). */
export interface ChunkPosition {
  headingPath: string;
  page: number | null;
}
/** The result of one governed chunk ingest. */
export interface GovernedIngestResult {
  entryId: number;
  chunksCreated: number;
  vectorsWritten: number;
  chunksQuarantined: number;
  held: boolean;
  skipped: string | null;
  /** SA4E-460: true when the chunk ingest failed — the entry keeps no chunk (degraded). */
  failed?: boolean;
  /** The failure message of a failed chunk ingest. */
  error?: string;
}

/** The collaborators of the ingest — every one of them is injectable. */
export interface GovernedChunkDeps {
  masker?: GovernedMasker;
  trust?: TrustTierClassifier;
  chunking?: KbChunkingService;
  source?: AstBodyChunkSource;
  quarantine?: QuarantineService;
  audit?: GovernedAuditWriter;
  embedder?: ChunkEmbedder;
  guard?: ChunkModelSpaceGuard;
  vectors?: ChunkVectorWriter;
}
