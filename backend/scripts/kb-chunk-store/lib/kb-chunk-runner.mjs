/**
 * kb-chunk-runner.mjs — the PLAN / APPLY / VERIFY runner of the chunk schema.
 *
 * SA4E-460 / C2 (TDD §3.6). The three npm aliases share this runner and
 * select a FIXED mode. Exit codes: 0 = success/reconciled, 1 = the gate ran
 * but the reconciliation failed, 2 = a guard refusal (ZERO writes).
 *
 * SA4E-461 Wave 2 (TDD §4, DPG §4): the target version is selected with
 * `KB_CHUNK_TARGET_VERSION` (default 10; `20` = `add_knowledge_chunk_project_id`).
 * Version 20 adds a prerequisite probe (the 010 table must exist) and the
 * MANDATORY post-apply backfill completeness check (DPG §4.6).
 */
import {
  appliedBy, backupRef, checkWriteGuards, targetDatabase,
} from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { computeChunkSchemaChecksum } from '../../../src/modules/memory/migrations/chunk/ChunkSchemaLedger.ts';
import { resolveTargetVersion } from '../../../src/modules/memory/migrations/chunk/cli-target-version.ts';
import { applyChunkSchema } from './kb-chunk-apply.mjs';
import { connectChunkDatabase, preflightChunk } from './kb-chunk-db.mjs';
import { ChunkMigrationFailure, RefusalError } from './kb-chunk-errors.mjs';
import {
  canonicalPostgresStatements, canonicalVersion20Statements, chunkVectorTableExists,
  checkMemoryModuleReadOnly, countNullProjectRows, reconcileChunkSchema,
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
    await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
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
  const versionGuard = resolveTargetVersion(env);
  if (!versionGuard.ok) {
    throw new RefusalError(versionGuard.code, versionGuard.reason);
  }
  const { version, name } = versionGuard;
  const statements = version === 20 ? canonicalVersion20Statements() : canonicalPostgresStatements();
  if (version === 20) await assertVersion20Prerequisite(client);
  const plan = buildPlan({ mode, env, measuredDatabase, statements, bootGuard, version, name });
  if (mode === 'PLAN') return reportPlan(plan, await reconcileChunkSchema(client));
  if (mode === 'VERIFY') return reportVerify(plan, await reconcileChunkSchema(client));
  return runApply({ env, client, statements, plan, version, name });
}

/** The version-20 prerequisite — the 010 table must exist (B-27 pattern). */
async function assertVersion20Prerequisite(client) {
  if (await chunkVectorTableExists(client)) return;
  throw new RefusalError(
    'KB_CHUNK_PREREQUISITE_MISSING',
    'knowledge_chunk_vector is missing — apply version 010 before version 20',
  );
}

/** The read-only plan — the drift + the statement list of the version. */
async function reportPlan(plan, verdict) {
  // SA4E-461: the plan reports the version-20 state too (DPG §4.3 step 2 —
  // "verdict shows version 20 ABSENT" before the Wave 2 apply).
  print('plan', {
    ...plan, verdict: verdict.verdict, reconciled: verdict.reconciled,
    version20: verdict.version20, ledgerVersion20: verdict.ledgerVersion20,
  });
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
async function runApply({ env, client, statements, plan, version, name }) {
  const ledger = await applyChunkSchema(client, {
    statements,
    appliedBy: appliedBy(env),
    backupRef: backupRef(env),
    version,
    name,
  });
  if (version === 20) await assertBackfillComplete(client);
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

/**
 * The MANDATORY post-apply completeness check (DPG §4.6, F-7 pattern):
 * zero NULL `project_id` rows after version 20 — a leftover is a failure,
 * never a silent pass.
 */
async function assertBackfillComplete(client) {
  const nullRows = await countNullProjectRows(client);
  if (nullRows === 0) return;
  throw new ChunkMigrationFailure(
    'KB_CHUNK_BACKFILL_INCOMPLETE',
    `the backfill is incomplete: ${nullRows} row(s) still have project_id IS NULL`,
  );
}

/** The measured plan of the version. */
function buildPlan({ mode, env, measuredDatabase, statements, bootGuard, version, name }) {
  return {
    mode,
    target: targetDatabase(env),
    measured_database: measuredDatabase,
    version,
    name,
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
