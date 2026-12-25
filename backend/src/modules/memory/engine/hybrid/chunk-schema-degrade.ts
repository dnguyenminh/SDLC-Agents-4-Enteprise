/**
 * SA4E-461 — legacy/fresh database degrade of the hybrid path. With hybrid search ON by default, a database
 * without the controlled chunk store (migrations 010/020) must not break mem_search: the caller degrades to the
 * lexical-only legacy path, logs a structured warning and prefixes the output with an explicit warning (never a
 * raw driver error, never a silent result).
 */
import pino from 'pino';
import type { ScopeContext } from '../../models.js';
import { HybridSearchError } from './types.js';
const logger = pino({ name: 'hybrid-degrade' });
/** Error code raised by HybridSearchService when knowledge_chunk is not installed. */
export const CHUNK_SCHEMA_MISSING_CODE = 'HYBRID_CHUNK_SCHEMA_MISSING';
/** The explicit warning shown to the caller when the search degrades to lexical-only. */
export const CHUNK_SCHEMA_DEGRADE_WARNING =
  `WARNING [${CHUNK_SCHEMA_MISSING_CODE}]: hybrid search is enabled but the chunk store (migrations 010/020) is not installed; `
  + 'results below are lexical-only (BM25/FTS). Apply it with `npm run kb:chunk:migrate:apply`, or turn kbRag.hybridSearchEnabled off.';
/** True when the error is the missing-chunk-store refusal. */
export function isChunkSchemaMissing(err: unknown): err is HybridSearchError {
  return err instanceof HybridSearchError && err.code === CHUNK_SCHEMA_MISSING_CODE;
}
/** Log the degrade event (every occurrence, structured). */
export function logChunkSchemaDegrade(scopeCtx: ScopeContext): void {
  logger.warn({ operation: 'HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE', reason: CHUNK_SCHEMA_MISSING_CODE,
    project_id: scopeCtx.projectId ?? null }, 'HYBRID_SEARCH_CHUNK_SCHEMA_DEGRADE');
}
/** Prefix a lexical-only text output with the explicit warning. */
export function withChunkSchemaWarning(output: string): string {
  return `${CHUNK_SCHEMA_DEGRADE_WARNING}\n${output}`;
}
