/**
 * ChunkModelSpaceGuard — the model-space guard of the chunk vectors (TDD §5.3).
 *
 * The guard runs BEFORE the first INSERT of a chunk vector:
 *   - the backend must be `onnx` (the hash fallback can never publish a
 *     publishable chunk vector — TDD §6.1);
 *   - the dimensions must be 384;
 *   - the model must match the searchable chunk corpus — a second vector space
 *     is never created.
 *
 * A refusal is a QUARANTINE + ZERO vector — the guard never writes.
 */
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { EMBEDDING_DIMENSIONS } from '../../../../engine/parsers/embedding/EmbeddingBackend.js';
import { EmbeddingService } from '../../../../engine/parsers/embedding/EmbeddingService.js';

/** The measured state of one write. */
export interface ChunkGuardInput {
  backendKind: string;
  model: string;
  dimensions: number;
}

/** The verdict of the guard. */
export interface ChunkGuardResult {
  ok: boolean;
  code: string | null;
  reason: string | null;
  corpusModels: string[];
}

export class ChunkModelSpaceGuard {
  constructor(private readonly db: DatabaseAdapter) {}

  /**
   * The ACTIVE embedding backend kind — the guard never loads the model.
   *
   * AC1.5: the health payload reports this value SEPARATELY from the LLM
   * health — the embedding backend runs in-process and is never gated by the
   * LLM server.
   */
  backendKind(): string {
    return EmbeddingService.getInstance().getBackendKind();
  }

  /** The verdict of one write — the corpus is measured before the decision. */
  async check(input: ChunkGuardInput): Promise<ChunkGuardResult> {
    const backend = this.checkBackend(input.backendKind);
    if (backend) return backend;
    const dimensions = this.checkDimensions(input.dimensions);
    if (dimensions) return dimensions;
    return this.checkCorpus(input.model);
  }

  /** The backend must be the ONNX runtime. */
  private checkBackend(backendKind: string): ChunkGuardResult | null {
    if (backendKind === 'onnx') return null;
    return refuse('KB_CHUNK_BACKEND_MISMATCH',
      `the ${backendKind} backend can never publish a chunk vector`);
  }

  /** The dimensions must match the pgvector / BLOB layout. */
  private checkDimensions(dimensions: number): ChunkGuardResult | null {
    if (dimensions === EMBEDDING_DIMENSIONS) return null;
    return refuse('KB_CHUNK_DIMENSION_MISMATCH',
      `the vector has ${dimensions} dimensions — ${EMBEDDING_DIMENSIONS} are required`);
  }

  /** The model must match the searchable chunk corpus. */
  private async checkCorpus(model: string): Promise<ChunkGuardResult> {
    const corpusModels = await this.readCorpusModels();
    if (corpusModels.length === 0 || corpusModels.includes(model)) {
      return { ok: true, code: null, reason: null, corpusModels };
    }
    return refuse('KB_CHUNK_MODEL_MISMATCH',
      `the model ${model} does not match the chunk corpus (${corpusModels.join(', ')})`);
  }

  /** The distinct models of the searchable chunk corpus. */
  private async readCorpusModels(): Promise<string[]> {
    // Fail closed: a corpus that cannot be read propagates — the caller refuses the write
    // (a swallowed probe would publish a vector into an unknown model space).
    const rows = await this.db.allAsync<{ model: string }>(
      'SELECT DISTINCT model FROM knowledge_chunk_vector WHERE needs_reindex = FALSE',
    );
    return rows.map((row) => row.model).filter(Boolean).sort();
  }
}

/** The refusal verdict of the guard. */
function refuse(code: string, reason: string): ChunkGuardResult {
  return { ok: false, code, reason, corpusModels: [] };
}
