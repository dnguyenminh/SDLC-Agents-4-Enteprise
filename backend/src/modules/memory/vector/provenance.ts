/**
 * Legacy-vector provenance — SA4E-467 (TDD §4.6).
 *
 * The verdict function decides WHICH VECTOR SPACE a legacy `bytea` belongs to.
 * It is the ONLY runtime criterion (TDD §4.6.2):
 *   - a negative component present  → the ONNX space (migratable)
 *   - no negative component at all   → the `sin-hash-fallback` pseudo space
 *   - an L2 norm outside ±1e-3      → not comparable
 *
 * `content_hash` is NOT a provenance proof (audit #2, TDD §4.6.1b): it is the
 * re-index / dedupe key of the CURRENT text, recipe A.
 */

import { createHash } from 'node:crypto';
import type {
  DecodedVector,
  ProvenanceVerdict,
  VectorBackendKind,
  VectorProvenanceSource,
} from './models.js';

/** The active ONNX model id (TDD §4.6.3). */
export const DEFAULT_ACTIVE_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** The pseudo-space model id of the hash backend (TDD §4.6.3). */
export const HASH_BACKEND_MODEL = 'sin-hash-fallback';

/** The embedding-text budget of recipe A (TDD §4.6.1b). */
export const EMBEDDING_TEXT_LIMIT = 4000;

/**
 * Recipe A — the current production embedding recipe:
 * `` `${summary} ${content}`.slice(0, 4000) `` (`crud-ingest.ts:87`).
 *
 * KNOWN DIVERGENCE (reported to the SA — the fix belongs to the ingest path,
 * NOT to this ticket):
 *
 *   - `crud-ingest.ts:87` builds the embedding text from the IN-MEMORY
 *     `f.summary` / `f.content`;
 *   - `crud-ingest-file.ts:111` builds it from the IN-MEMORY `summary`
 *     (the first line of the first section, trimmed and truncated to 120
 *     chars) and `cleanText` (the file content with the NUL bytes removed);
 *   - THIS function rebuilds the text from the STORED ROW
 *     (`knowledge_entries.summary` + `knowledge_entries.content`).
 *
 * The three texts are equal ONLY while the stored row still holds exactly the
 * values of the insert. They diverge as soon as the row is rewritten (a
 * re-ingest, the enrichment pass, a manual edit) or when the summary/content
 * are normalised by the engine ⇒ the `content_hash` of the stored row and the
 * `content_hash` of the queued task describe two different texts.
 *
 * Consequence for the re-embed detection (TDD §4.6.5): the hash comparison
 * can report "the text changed" for a row whose text did NOT change (and the
 * opposite). The SA4E-467 scripts therefore treat the hash as a RE-INDEX KEY
 * (never as a provenance proof) — the decision is escalated to the SA to
 * align the ingest recipe with the stored-row recipe.
 */
export function buildEmbeddingText(
  summary: string | null | undefined,
  content: string | null | undefined,
): string {
  return `${summary ?? ''} ${content ?? ''}`.slice(0, EMBEDDING_TEXT_LIMIT);
}

/** sha256 hex of the exact embedding text — the re-index / dedupe key. */
export function contentHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Classify a decoded legacy vector (TDD §4.6.2).
 *
 * Measured outcome on the current corpus: 2,010 migratable (ONNX) and 581
 * skipped with `hash_backend_signature_not_comparable`.
 */
export function classifyLegacyVector(
  decoded: DecodedVector | null,
  activeModel: string,
): ProvenanceVerdict {
  if (!decoded) return { kind: 'skip', reason: 'byte_length_or_not_finite' };
  if (!decoded.hasNegativeComponent) {
    // Every component is non-negative → sin-hash signature → a DIFFERENT
    // vector space than the ONNX one. It must not be compared with ONNX
    // vectors, so it is skipped with needs_reindex=true (AC-A.7).
    return { kind: 'skip', reason: 'hash_backend_signature_not_comparable' };
  }
  if (Math.abs(decoded.norm - 1) > 1e-3) {
    return { kind: 'skip', reason: `l2_norm_out_of_range:${decoded.norm.toFixed(6)}` };
  }
  return { kind: 'migratable', backendKind: 'onnx', model: activeModel, confidence: 'measured' };
}

/**
 * The identity a SKIPPED row carries (TDD §4.6.2 "skip does not mean not
 * written"): the hash reason ⇒ the pseudo space, any other reason ⇒ unknown.
 *
 * The `provenanceSource` separates the two skip families: a row that was
 * classified into the hash pseudo-space is `legacy_bytea_hash_space`, a row
 * whose bytea could not be classified at all (undecodable / out-of-range
 * norm) is `legacy_bytea_unclassified` — it was NOT converted, so it must
 * never claim `legacy_bytea_converted`.
 */
export function skipRowIdentity(reason: string): {
  backendKind: VectorBackendKind;
  model: string | null;
  needsReindex: boolean;
  provenanceSource: VectorProvenanceSource;
} {
  if (reason === 'hash_backend_signature_not_comparable') {
    return {
      backendKind: 'hash',
      model: HASH_BACKEND_MODEL,
      needsReindex: true,
      provenanceSource: 'legacy_bytea_hash_space',
    };
  }
  return {
    backendKind: 'unknown',
    model: null,
    needsReindex: true,
    provenanceSource: 'legacy_bytea_unclassified',
  };
}
