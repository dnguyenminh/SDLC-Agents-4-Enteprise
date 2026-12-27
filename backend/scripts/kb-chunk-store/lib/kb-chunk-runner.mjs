/**
 * kb-chunk-runner.mjs — the CLI entry of the chunk schema PLAN / APPLY / VERIFY.
 *
 * SA4E-460 / C2 (TDD §3.6). Exit codes: 0 = success/reconciled, 1 = the gate ran
 * but the reconciliation failed, 2 = a guard refusal (ZERO writes).
 * SA4E-461 Wave 2: `KB_CHUNK_TARGET_VERSION` selects 10 (default) or 20.
 *
 * SA4E-479: the mode logic lives in src/.../console/executors/chunk/chunk-runner.ts
 * (shared with the admin Migrations console). This file keeps only the env guard,
 * the connection and its cleanup.
 */
import { targetDatabase } from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { getGateFamily } from '../../../src/modules/memory/migrations/console/guards/GateFamily.ts';
import { runChunkMode } from '../../../src/modules/memory/migrations/console/executors/chunk/chunk-runner.ts';
import { connectChunkDatabase, preflightChunk } from './kb-chunk-db.mjs';
import { RefusalError } from './kb-chunk-errors.mjs';

export { runChunkMode };

/** The entry of the CLI — guard, connect, pre-flight, dispatch. */
export async function runChunkMigration(context) {
  const { env, mode } = context;
  assertWriteGuards(env, mode);
  const conn = await connectChunkDatabase(env);
  try {
    await preflightChunk(conn, env, { requireWrite: mode === 'APPLY' });
    return await runChunkMode({
      mode, env, client: conn.client, measuredDatabase: conn.measuredDatabase,
    });
  } finally {
    await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}

/** The env-only guards run BEFORE the connection — a refusal never dials the DB. */
function assertWriteGuards(env, mode) {
  if (mode !== 'APPLY') return;
  // TDD D1: the same chunk-family gate the admin console's check 13 runs.
  const guard = getGateFamily('chunk').checkWrite(env);
  if (!guard.ok) throw new RefusalError(guard.code, guard.reason, { target: targetDatabase(env) });
}
