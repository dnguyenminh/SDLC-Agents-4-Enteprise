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
 * A failure is logged with its machine-readable code but never aborts the
 * startup: the server still boots (the read path degrades to the exact scan).
 */
export async function ensureKbVectorSchema(adapter: DatabaseAdapter, logger: Logger): Promise<void> {
  try {
    const info = await migrate008KbVectorAnn(adapter);
    logger.info(
      { pgvectorVersion: info.pgvectorVersion, database: info.database },
      '[pg-schema-ensure] KB vector store v2 (pgvector/HNSW) verified/created',
    );
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'KB_VECTOR_MIGRATION_FAILED';
    logger.error({ err, code }, `[pg-schema-ensure] KB vector store v2 migration failed — ${code}`);
  }
}
