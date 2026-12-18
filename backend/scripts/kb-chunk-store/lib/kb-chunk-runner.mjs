/**
 * kb-chunk-runner.mjs — the PLAN / APPLY / VERIFY runner of the chunk schema.
 *
 * SA4E-460 / C2 (TDD §3.6). The three npm aliases share this runner and
 * select a FIXED mode. Exit codes: 0 = success/reconciled, 1 = the gate ran
 * but the reconciliation failed, 2 = a guard refusal (ZERO writes).
 */
import {
  appliedBy, backupRef, checkWriteGuards, targetDatabase,
} from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { computeChunkSchemaChecksum } from '../../../src/modules/memory/migrations/chunk/ChunkSchemaLedger.ts';
import { applyChunkSchema } from './kb-chunk-apply.mjs';
import { connectChunkDatabase, preflightChunk } from './kb-chunk-db.mjs';
import { ChunkMigrationFailure, RefusalError } from './kb-chunk-errors.mjs';
import {
  canonicalPostgresStatements, checkMemoryModuleReadOnly, reconcileChunkSchema,
} from './kb-chunk-schema.mjs';

/** The entry of the CLI — guard, connect, pre-flight, dispatch. */
export async function runChunkMigration(context) {
  const { argv, env, mode } = context;
  assertWriteGuards(env, mode);
  const conn = await connectChunkDatabase(env);
  try {
    await preflightChunk(conn, env, { requireWrite: mode === 'APPLY' });
    return await runChunkMode({
      mode, env, client: conn.client, measuredDatabase: conn.measuredDatabase,
    });
  } finally {
    await conn.client.end().catch(() => {});
  }
}

/** The env-only guards run BEFORE the connection — a refusal never dials the DB. */
function assertWriteGuards(env, mode) {
  if (mode !== 'APPLY') return;
  const guard = checkWriteGuards(env);
  if (!guard.ok) throw new RefusalError(guard.code, guard.reason, { target: targetDatabase(env) });
}

/** The mode logic — testable without a live database. */
export async function runChunkMode({ mode, env, client, measuredDatabase, bootSources }) {
  const bootGuard = checkMemoryModuleReadOnly(bootSources);
  if (!bootGuard.ok) {
    throw new RefusalError(bootGuard.code, `${bootGuard.reason} (${bootGuard.file})`);
  }
  const statements = canonicalPostgresStatements();
  const plan = buildPlan({ mode, env, measuredDatabase, statements, bootGuard });
  if (mode === 'PLAN') return reportPlan(plan, await reconcileChunkSchema(client));
  if (mode === 'VERIFY') return reportVerify(plan, await reconcileChunkSchema(client));
  return runApply({ env, client, statements, plan });
}

/** The read-only plan — the drift + the statement list of the version. */
async function reportPlan(plan, verdict) {
  print('plan', { ...plan, verdict: verdict.verdict, reconciled: verdict.reconciled });
  return { exitCode: 0, payload: { ...plan, verdict: verdict.verdict } };
}

/** The read-only verdict — the live schema against the ledger. */
async function reportVerify(plan, verdict) {
  print('verify', { ...plan, ...verdict });
  if (verdict.verdict !== 'PASS') {
    throw new ChunkMigrationFailure(
      'KB_CHUNK_SCHEMA_MISMATCH',
      `the live schema is not reconciled with the ledger: ${verdict.reason ?? verdict.verdict}`,
    );
  }
  return { exitCode: 0, payload: verdict };
}

/** The controlled apply — one transaction for the DDL and the ledger row. */
async function runApply({ env, client, statements, plan }) {
  const ledger = await applyChunkSchema(client, {
    statements,
    appliedBy: appliedBy(env),
    backupRef: backupRef(env),
  });
  const verdict = await reconcileChunkSchema(client);
  print('apply', { ...plan, ledger, verdict: verdict.verdict });
  if (verdict.verdict !== 'PASS') {
    throw new ChunkMigrationFailure(
      'KB_CHUNK_SCHEMA_MISMATCH',
      `the applied version is not reconciled: ${verdict.reason ?? verdict.verdict}`,
    );
  }
  return { exitCode: 0, payload: verdict };
}

/** The measured plan of the version. */
function buildPlan({ mode, env, measuredDatabase, statements, bootGuard }) {
  return {
    mode,
    target: targetDatabase(env),
    measured_database: measuredDatabase,
    version: 10,
    name: 'add_knowledge_chunk',
    statement_count: statements.length,
    checksum: computeChunkSchemaChecksum(statements),
    boot_path_is_read_only: bootGuard.ok,
    boot_scan_files: bootGuard.scanned,
    rollback_supported: false,
  };
}

/** Print one machine-readable line. */
function print(kind, payload) {
  console.log(`[kb-chunk] ${kind} ${JSON.stringify(payload)}`);
}
