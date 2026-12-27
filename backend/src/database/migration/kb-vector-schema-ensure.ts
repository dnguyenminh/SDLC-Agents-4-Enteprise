/**
 * The startup hook of the KB vector store v2 — SA4E-467 (TDD §4.3, §4.8.2.1).
 *
 * Extracted from `pg-schema-ensure.ts` so the schema-ensure file keeps its
 * size budget. The migration itself is idempotent; its version gate aborts
 * loudly (ZERO writes) when pgvector is missing or too old.
 */

import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { migrate008KbVectorAnn } from '../../modules/memory/migrations/008-kb-vector-ann.js';

/**
 * Verify / create the pgvector schema of the KB vector store.
 *
 * M12 (TDD §4.3 N6): the startup ensure creates the COLUMNS and the
 * operational indexes only — the HNSW index is built (or REINDEXed) AFTER
 * the backfill and the re-embed by the migration script, so the index is
 * never created on an empty table and then filled row-by-row (a weaker graph
 * ⇒ a pessimistic recall).
 *
 * G-6 (TDD v3.0): the startup ensure NEVER creates the `vector` extension
 * (`createExtensionIfMissing: false`) — the installation of an extension is a
 * DBA action, executed out-of-band. A target without pgvector therefore fails
 * with `KB_VECTOR_EXTENSION_MISSING` (the code of the startup-ensure path);
 * the script pre-flight keeps its own code, `KB_VECTOR_NO_PGVECTOR`.
 *
 * A failure is logged with its machine-readable code but never aborts the
 * startup: the server still boots (the read path degrades to the exact scan).
 */
export async function ensureKbVectorSchema(adapter: DatabaseAdapter, logger: Logger): Promise<void> {
  try {
    const info = await migrate008KbVectorAnn(adapter, {
      buildAnnIndex: false,
      createExtensionIfMissing: false,
    });
    logger.info(
      { pgvectorVersion: info.pgvectorVersion, database: info.database },
      '[pg-schema-ensure] KB vector store v2 (pgvector/HNSW) verified/created',
    );
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'KB_VECTOR_MIGRATION_FAILED';
    logger.error({ err, code }, `[pg-schema-ensure] KB vector store v2 migration failed — ${code}`);
  }
}
