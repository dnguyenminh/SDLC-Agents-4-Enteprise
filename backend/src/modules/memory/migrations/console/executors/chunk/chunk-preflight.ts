/**
 * SA4E-460 / SA4E-479 — the pre-flight of the controlled chunk migration (moved from
 * scripts/kb-chunk-store/lib/kb-chunk-db.mjs). Target guard and prerequisite guard in every
 * mode, write + backup guards in APPLY. A refusal never reaches a DDL statement.
 */
import { checkTargetDatabase, checkWriteGuards, targetDatabase } from '../../../chunk/cli-contract.js';
import { checkPrerequisites } from '../../../chunk/cli-prerequisites.js';
import type { ExecEnv, PgQueryClient } from '../../models/ExecutorContract.js';
import { RefusalError } from './chunk-errors.js';
import { hasVectorExtension, readPendingTaskColumns } from './chunk-schema.js';

/** The measured connection the pre-flight checks. */
export interface ChunkConnection {
  readonly client: PgQueryClient;
  readonly measuredDatabase: string;
  readonly pgVersion?: string;
  readonly source?: string;
}

/** Run the pre-flight. @throws RefusalError on the first failing guard */
export async function preflightChunk(conn: ChunkConnection, env: ExecEnv, { requireWrite }: { requireWrite: boolean }) {
  assertTargetGuard(env, conn.measuredDatabase);
  await assertPrerequisiteGuard(conn.client);
  if (requireWrite) assertWriteGuard(env);
  return { database: conn.measuredDatabase, pgVersion: conn.pgVersion, target: targetDatabase(env), source: conn.source };
}

/** Migration 009 + pgvector must be present; a failing probe is a refusal too. */
async function assertPrerequisiteGuard(client: PgQueryClient): Promise<void> {
  let guard;
  try {
    const [columns, vectorExtension] = await Promise.all([readPendingTaskColumns(client), hasVectorExtension(client)]);
    guard = checkPrerequisites(columns, vectorExtension);
  } catch (err) {
    throw new RefusalError('KB_CHUNK_PREREQUISITE_MISSING',
      `cannot verify the prerequisites of migration 010: ${(err as Error)?.message ?? err}`);
  }
  if (!guard.ok) throw new RefusalError(guard.code ?? 'KB_CHUNK_PREREQUISITE_MISSING', guard.reason ?? 'prerequisite missing');
}

/** The target-database guard. */
function assertTargetGuard(env: ExecEnv, measuredDatabase: string): void {
  const guard = checkTargetDatabase(env as Record<string, string | undefined>, measuredDatabase);
  if (!guard.ok) throw new RefusalError(guard.code ?? 'KB_CHUNK_REFUSED', guard.reason ?? 'refused', { measuredDatabase });
}

/** The write + backup guards (APPLY only). */
function assertWriteGuard(env: ExecEnv): void {
  const guard = checkWriteGuards(env as Record<string, string | undefined>);
  if (!guard.ok) {
    throw new RefusalError(guard.code ?? 'KB_CHUNK_REFUSED', guard.reason ?? 'refused',
      { target: targetDatabase(env as Record<string, string | undefined>) });
  }
}
