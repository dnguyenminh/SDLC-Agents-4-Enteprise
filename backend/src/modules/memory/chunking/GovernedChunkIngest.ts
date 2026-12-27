/**
 * GovernedChunkIngest — the governed chunk ingest of the KB path (TDD §5.3).
 *
 * The order is MANDATORY: `resolve → mask → split → embed → guard → persist`.
 * Nothing raw reaches the database — the chunk bodies are the MASKED bodies.
 *
 * Two holds are possible (TDD §7.5 + the SM clarification):
 *   - an ENTRY hold (the trust tier is not `trusted`) ⇒ NO chunk row, ONE
 *     `knowledge_quarantine` row (entry_id) and the audit;
 *   - a CHUNK hold (the model space does not match) ⇒ the chunk row EXISTS
 *     (`quarantine_state = 'quarantined'`, the masked body), ZERO
 *     `knowledge_chunk_vector` rows, ONE `knowledge_quarantine` row (chunk_id)
 *     and the audit — the chunk row is NEVER deleted.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { getGovernedMasker, type GovernedMasker } from '../security/GovernedMasker.js';
import { TrustTierClassifier, persistedTrustTier, type TrustDecision, type TrustTier } from '../security/TrustTierClassifier.js';
import { QuarantineService } from '../security/QuarantineService.js';
import { detectSuspiciousContent } from '../security/SuspiciousContentDetector.js';
import { GovernedAuditWriter } from '../security/GovernedAuditWriter.js';
import { createAdapterSchemaReader } from '../migrations/chunk/ChunkSchemaReader.js';
import { ChunkModelSpaceGuard } from '../vector/chunk/ChunkModelSpaceGuard.js';
import {
  ChunkVectorWriter,
  EmbeddingServiceChunkEmbedder,
  type ChunkEmbedder,
  type ChunkEmbedding,
} from '../vector/chunk/ChunkVectorWriter.js';
import { AstBodyChunkSource, getChunkTreeProvider } from './AstBodyChunkSource.js';
import { KbChunkingService } from './KbChunkingService.js';
import { ChunkPublisher } from './chunk-publisher.js';
import { headingPathAt, locateChunkOffsets } from './heading-path.js';
import { pagesAt } from './page-markers.js';
import type { ChunkDraft } from './ChunkMetadata.js';
import type {
  ChunkPosition,
  GovernedChunkDeps,
  GovernedChunkIngestInput,
  GovernedIngestResult,
} from './chunk-types.js';

const logger = pino({ name: 'governed-chunk-ingest' });

export class GovernedChunkIngest {
  private readonly masker: GovernedMasker;
  private readonly trust: TrustTierClassifier;
  private readonly chunking: KbChunkingService;
  private readonly source: AstBodyChunkSource;
  private readonly quarantine: QuarantineService;
  private readonly embedder: ChunkEmbedder;
  private readonly guard: ChunkModelSpaceGuard;
  private readonly publisher: ChunkPublisher;

  constructor(private readonly db: DatabaseAdapter, deps: GovernedChunkDeps = {}) {
    this.masker = deps.masker ?? getGovernedMasker();
    this.trust = deps.trust ?? new TrustTierClassifier();
    this.chunking = deps.chunking ?? new KbChunkingService();
    this.source = deps.source ?? new AstBodyChunkSource(getChunkTreeProvider());
    this.quarantine = deps.quarantine ?? new QuarantineService(db);
    this.embedder = deps.embedder ?? new EmbeddingServiceChunkEmbedder();
    this.guard = deps.guard ?? new ChunkModelSpaceGuard(db);
    this.publisher = new ChunkPublisher(
      db, deps.audit ?? new GovernedAuditWriter(db), deps.vectors ?? new ChunkVectorWriter(db),
    );
  }

  /** The governed ingest of one entry. */
  async ingest(input: GovernedChunkIngestInput): Promise<GovernedIngestResult> {
    // SA4E-463 §4.2: suspicious content of an untrusted source is an ingress signal ⇒ block + audit.
    const signals = [...(input.signals ?? []), ...detectSuspiciousContent(input.text, input.sourceKind)];
    const decision = this.trust.classify({
      sourceKind: input.sourceKind,
      insideAllowedRoot: input.insideAllowedRoot,
      signals,
      webAllowlisted: input.webAllowlisted,
    });
    if (decision.action !== 'allow') return this.holdEntry(input, decision);
    const masked = await this.mask(input.text);
    const bodies = await this.source.extract(masked, input.sourceFilePath);
    const drafts = await this.buildDrafts(bodies, input, decision.tier);
    if (drafts.length === 0) return emptyResult(input.entryId, 'KB_CHUNK_EMPTY');
    return this.publish(input, drafts);
  }

  /** The MASKED text — a detector failure propagates (fail closed). */
  private async mask(text: string): Promise<string> {
    const result = await this.masker.maskForStorage(text);
    return result.maskedText;
  }

  /** The drafts of the bodies — the chunk index is unique per entry. */
  private async buildDrafts(
    bodies: string[], input: GovernedChunkIngestInput, trustTier: TrustTier,
  ): Promise<ChunkDraft[]> {
    const drafts: ChunkDraft[] = [];
    for (const body of bodies) {
      const set = await this.chunking.split({
        text: body, sourceFilePath: input.sourceFilePath, page: input.page,
        headingPath: input.headingPath, type: input.type, tier: input.tier,
        scope: input.scope, projectId: input.projectId, actor: input.actor, trustTier,
      });
      const positions = this.positions(body, set.chunks, input);
      for (const [index, chunk] of set.chunks.entries()) {
        const metadata = { ...chunk.metadata, chunkIndex: drafts.length, ...positions[index] };
        drafts.push({ ...chunk, metadata });
      }
    }
    return drafts;
  }

  /**
   * The heading path + page of every chunk. The caller's values win; otherwise the
   * real markdown headings and the converter page markers (page null when none, AC1.1).
   */
  private positions(body: string, chunks: ChunkDraft[], input: GovernedChunkIngestInput): ChunkPosition[] {
    const offsets = locateChunkOffsets(body, chunks.map((chunk) => chunk.body));
    const pages = input.page != null ? offsets.map(() => input.page!) : pagesAt(body, offsets);
    return offsets.map((offset, i) => ({ headingPath: input.headingPath || headingPathAt(body, offset), page: pages[i] }));
  }

  /** Embed + guard BEFORE the transaction — a refusal writes ZERO vectors. */
  private async publish(
    input: GovernedChunkIngestInput, drafts: ChunkDraft[],
  ): Promise<GovernedIngestResult> {
    const embeddings = await this.embedder.embed(drafts.map((draft) => draft.body));
    const verdict = await this.guard.check({
      backendKind: this.embedder.backendKind(),
      model: embeddings[0]?.modelId ?? '',
      dimensions: embeddings[0]?.vector.length ?? 0,
    });
    if (!verdict.ok) return this.publisher.publishQuarantined(input, drafts, verdict);
    return this.publisher.publishVectors(input, drafts, embeddings);
  }

  /** The ENTRY hold — NO chunk row, ONE quarantine row (entry_id) + the audit. */
  private async holdEntry(
    input: GovernedChunkIngestInput, decision: TrustDecision,
  ): Promise<GovernedIngestResult> {
    const blocked = decision.action === 'block';
    await this.quarantine.hold({
      entryId: input.entryId, chunkId: null, projectId: input.projectId, scope: input.scope,
      state: blocked ? 'blocked' : 'quarantined',
      reasonCode: blocked ? 'KB_TRUST_SUSPICIOUS' : decision.tier === 'web' ? 'KB_TRUST_WEB' : 'KB_TRUST_UNVERIFIED',
      reasonDetail: decision.reasons.join('; '), trustTier: persistedTrustTier(decision.tier), actor: input.actor,
    });
    return {
      entryId: input.entryId, chunksCreated: 0, vectorsWritten: 0,
      chunksQuarantined: 0, held: true, skipped: null,
    };
  }
}

/** The empty result — nothing to publish. */
function emptyResult(entryId: number, skipped: string): GovernedIngestResult {
  return {
    entryId, chunksCreated: 0, vectorsWritten: 0, chunksQuarantined: 0,
    held: false, skipped,
  };
}

/** Is the chunk schema present in the live database? */
export async function chunkSchemaAvailable(db: DatabaseAdapter): Promise<boolean> {
  const reader = createAdapterSchemaReader(db);
  // A probe failure propagates: the caller reports a degraded status (never a silent 'absent').
  return reader.tableExists('knowledge_chunk');
}

/**
 * The chunk ingest of an entry — `null` when the chunk schema is absent.
 *
 * The chunk schema arrives with the controlled migration 010 ⇒ a database
 * that has not been migrated keeps the shipped behaviour (no chunk rows).
 * A FAILED ingest is returned as a typed `failed` result — never as `null`,
 * so the caller can report a degraded status to the user (fail closed).
 */
export async function ingestChunksIfAvailable(
  db: DatabaseAdapter, input: GovernedChunkIngestInput,
): Promise<GovernedIngestResult | null> {
  try {
    if (!await chunkSchemaAvailable(db)) return null;
    return await new GovernedChunkIngest(db).ingest(input);
  } catch (err) {
    logger.error({ err, entryId: input.entryId, component: 'GovernedChunkIngest' },
      '[chunk-ingest] The governed chunk ingest failed — the entry keeps no chunk (fail closed)');
    return failedResult(input.entryId, err);
  }
}

/** The typed result of a failed chunk ingest. */
function failedResult(entryId: number, err: unknown): GovernedIngestResult {
  return {
    ...emptyResult(entryId, 'KB_CHUNK_INGEST_FAILED'),
    failed: true, error: err instanceof Error ? err.message : String(err),
  };
}
