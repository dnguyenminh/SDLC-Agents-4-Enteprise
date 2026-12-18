/**
 * The live-embedding write contract + the B-19 masking of its text.
 *
 * SA4E-460 B-19 (TDD §7.2): the text of a live write is MASKED before it is
 * hashed — a raw secret never reaches the `knowledge_vectors` provenance
 * hash. A failed gate refuses the write (fail closed).
 */
import { MaskingGateError, safeMaskForEmbedding } from '../security/GovernedMasker.js';
import type { VectorProvenanceConfidence, VectorProvenanceSource } from './models.js';

/** The arguments of one live-embedding write. */
export interface LiveEmbeddingWrite {
  readonly entryId: number;
  readonly vector: number[];
  readonly modelId: string;
  /** The embedding text (recipe A) — the source of the `content_hash`. */
  readonly text: string;
  /** The `knowledge_entries.source` of the entry (provenance column). */
  readonly source?: string | null;
  /** Override the provenance source (the re-embed pass → `onnx_reembed`). */
  readonly provenanceSource?: VectorProvenanceSource;
  /** Override the provenance confidence (the re-embed → `verified_recompute`). */
  readonly provenanceConfidence?: 'measured' | 'verified_recompute';
}

/** The masked variant of a write — the text is the ONLY changed field. */
export async function maskWriteText(write: LiveEmbeddingWrite): Promise<LiveEmbeddingWrite> {
  if (!write.text) return write;
  const masked = await safeMaskForEmbedding(write.text);
  if (masked === null) {
    throw new MaskingGateError('the masking gate failed — the vector write is refused (fail closed)');
  }
  return { ...write, text: masked };
}
