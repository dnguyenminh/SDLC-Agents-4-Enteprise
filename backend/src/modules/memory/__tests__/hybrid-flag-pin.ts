/**
 * SA4E-461 — test helper: pin the `kbRag.hybridSearchEnabled` setting for one test.
 * Shipped default is ON; suites asserting the legacy lexical contract pin it OFF explicitly,
 * suites asserting the default behaviour reset it to the shipped default (null).
 */
import { setKbRagForTest } from '../../../config/kb-rag/kb-rag-store.js';
/** true/false = admin value, null = no override (shipped default). */
export function pinHybridFlag(value: boolean | null): void {
  setKbRagForTest(value === null ? null : { hybridSearchEnabled: String(value) });
}
/** The warning every lexical-only degrade on a DB without the chunk store must carry. */
export const CHUNK_DEGRADE_WARNING = 'WARNING [HYBRID_CHUNK_SCHEMA_MISSING]';
