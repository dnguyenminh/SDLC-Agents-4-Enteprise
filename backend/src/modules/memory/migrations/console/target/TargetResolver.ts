/**
 * SA4E-479 — TargetResolver: identifies the server's own database, fail-closed (TDD D3, D12).
 * Accepts any non-empty PostgreSQL database name. Production = `sa4e_db` or NODE_ENV=production.
 */
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import { PROD_DATABASE, UAT_DATABASE, TEST_DATABASE } from '../../chunk/cli-contract.js';
import { ConsoleError } from '../models/ConsoleError.js';
import type { TargetInfo } from '../models/MigrationStatus.js';

/** Default known PostgreSQL names (kept for reference; any non-empty name is accepted). */
export const KNOWN_DATABASES: readonly string[] = [PROD_DATABASE, UAT_DATABASE, TEST_DATABASE];

/** Build the target for a measured PostgreSQL name. @throws ConsoleError TARGET_UNKNOWN */
export function classifyPostgres(
  name: string,
  pgvector: string | null,
  env: Record<string, string | undefined> = process.env,
): TargetInfo {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new ConsoleError('TARGET_UNKNOWN', 'cannot identify the target database');
  }
  return {
    database: trimmed,
    engine: 'postgresql',
    pgvector,
    isProduction: trimmed === PROD_DATABASE || env.NODE_ENV === 'production',
  };
}

/** Read the live database identity. @throws ConsoleError TARGET_UNKNOWN */
export async function resolveTarget(
  db: DatabaseAdapter, env: Record<string, string | undefined> = process.env,
): Promise<TargetInfo> {
  const engine = db.getEngine();
  if (engine === 'sqlite') {
    return { database: 'sqlite', engine, pgvector: null, isProduction: env.NODE_ENV === 'production' };
  }
  if (engine !== 'postgresql') throw new ConsoleError('TARGET_UNKNOWN', `engine '${engine}' is not supported`);
  return resolvePostgres(db, env);
}

/** Measure `current_database()` and the pgvector version on PostgreSQL. */
async function resolvePostgres(
  db: DatabaseAdapter,
  env: Record<string, string | undefined> = process.env,
): Promise<TargetInfo> {
  try {
    const row = await db.getAsync<{ name: string }>('SELECT current_database() AS name');
    const ext = await db.getAsync<{ v: string }>("SELECT extversion AS v FROM pg_extension WHERE extname = 'vector'");
    if (!row?.name) throw new Error('current_database() returned nothing');
    return classifyPostgres(row.name, ext?.v ?? null, env);
  } catch (err) {
    if (err instanceof ConsoleError) throw err;
    throw new ConsoleError('TARGET_UNKNOWN', 'cannot identify the target database', { cause: (err as Error).message });
  }
}
