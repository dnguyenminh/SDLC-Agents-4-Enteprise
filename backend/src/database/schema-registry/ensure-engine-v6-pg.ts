/**
 * SA4E-411 (DEFECT-01a) — PostgreSQL bootstrap for 16K Engine V6/V7/V8 schema.
 *
 * Ensures all 16K snapshot/agent/SSE/staged-patch tables exist on PostgreSQL
 * startup (chat_session, code_index_snapshot, agent_event + run_seq, staged_patch, ...).
 * Idempotent and a no-op on non-PostgreSQL or disconnected adapters.
 */

import pino from 'pino';
import type { DatabaseAdapter } from '../adapters/DatabaseAdapter.js';
import { applyMigrationV6Pg } from '../../engine/db/migration-v6-pg.js';
import { applyMigrationV7V8Pg } from '../../engine/db/migration-v7-v8-pg.js';
import { applyMigrationV10FkIndexesPg } from '../../engine/db/migration-v10-fk-indexes-pg.js';

const logger = pino({ name: 'engine-v6-pg' });

export async function ensureEngineV6Pg(adapter: DatabaseAdapter): Promise<void> {
  if (adapter.getEngine() !== 'postgresql' || !adapter.isConnected()) return;
  const exec = (sql: string) => adapter.execAsync(sql);
  await applyMigrationV6Pg(exec);
  await applyMigrationV7V8Pg(exec);
  await applyMigrationV10FkIndexesPg(exec);
  logger.info('[engine-v6-pg] 16K engine schema (V6/V7/V8 + FK indexes) ensured on PostgreSQL');
}
