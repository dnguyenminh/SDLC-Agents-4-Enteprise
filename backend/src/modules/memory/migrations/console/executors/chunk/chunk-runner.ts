/**
 * SA4E-460 / SA4E-479 — the PLAN / APPLY / VERIFY mode logic of the chunk schema (moved from
 * scripts/kb-chunk-store/lib/kb-chunk-runner.mjs; the CLI keeps only the connection).
 * The target version comes from `KB_CHUNK_TARGET_VERSION` (default 10; 20 = project_id column).
 */
import { computeChunkSchemaChecksum } from '../../../chunk/ChunkSchemaLedger.js';
import { appliedBy, backupRef, targetDatabase } from '../../../chunk/cli-contract.js';
import { resolveTargetVersion } from '../../../chunk/cli-target-version.js';
import type { ExecEnv, PgQueryClient } from '../../models/ExecutorContract.js';
import { applyChunkSchema } from './chunk-apply.js';
import { checkMemoryModuleReadOnly, type ScannedSource } from './chunk-boot-scan.js';
import { ChunkMigrationFailure, RefusalError } from './chunk-errors.js';
import {
  canonicalPostgresStatements, canonicalVersion20Statements, chunkVectorTableExists,
  countNullProjectRows, reconcileChunkSchema,
} from './chunk-schema.js';

/** Receives the machine-readable report line (`plan`, `verify`, `apply`). */
export type ChunkReporter = (kind: string, payload: Record<string, unknown>) => void;

/** Input of one mode run. */
export interface ChunkModeInput {
  readonly mode: 'PLAN' | 'APPLY' | 'VERIFY';
  readonly env: ExecEnv;
  readonly client: PgQueryClient;
  readonly measuredDatabase: string;
  readonly bootSources?: readonly ScannedSource[];
  readonly report?: ChunkReporter;
}

/** Result of one mode run. */
export interface ChunkModeResult { readonly exitCode: number; readonly payload: Record<string, unknown> }

/** Default reporter: one `[kb-chunk] <kind> <json>` line on stdout (the CLI contract). */
export function printChunkLine(kind: string, payload: Record<string, unknown>): void {
  console.log(`[kb-chunk] ${kind} ${JSON.stringify(payload)}`);
}

/** The mode logic, testable without a live database. @throws RefusalError | ChunkMigrationFailure */
export async function runChunkMode(input: ChunkModeInput): Promise<ChunkModeResult> {
  const { mode, env, client } = input;
  const report = input.report ?? printChunkLine;
  const bootGuard = checkMemoryModuleReadOnly(input.bootSources);
  if (!bootGuard.ok) throw new RefusalError(bootGuard.code ?? 'KB_CHUNK_REFUSED', `${bootGuard.reason} (${bootGuard.file})`);
  const versionGuard = resolveTargetVersion(env as Record<string, string | undefined>);
  if (!versionGuard.ok) throw new RefusalError(versionGuard.code ?? 'KB_CHUNK_REFUSED', versionGuard.reason ?? 'refused');
  const { version, name } = versionGuard as { version: number; name: string };
  const statements = version === 20 ? canonicalVersion20Statements() : canonicalPostgresStatements();
  if (version === 20) await assertVersion20Prerequisite(client);
  const plan = buildPlan({ ...input, statements, bootGuard, version, name });
  if (mode === 'PLAN') return reportPlan(plan, await reconcileChunkSchema(client), report);
  if (mode === 'VERIFY') return reportVerify(plan, await reconcileChunkSchema(client), report);
  return runApply({ env, client, statements, plan, version, name, report });
}

/** The version-20 prerequisite: the 010 table must exist. */
async function assertVersion20Prerequisite(client: PgQueryClient): Promise<void> {
  if (await chunkVectorTableExists(client)) return;
  throw new RefusalError('KB_CHUNK_PREREQUISITE_MISSING',
    'knowledge_chunk_vector is missing — apply version 010 before version 20');
}

/** The read-only plan: drift + statement list of the version (also reports version-20 state). */
function reportPlan(plan: Record<string, unknown>, verdict: any, report: ChunkReporter): ChunkModeResult {
  report('plan', {
    ...plan, verdict: verdict.verdict, reconciled: verdict.reconciled,
    version20: verdict.version20, ledgerVersion20: verdict.ledgerVersion20,
  });
  return { exitCode: 0, payload: { ...plan, verdict: verdict.verdict } };
}

/** The read-only verdict: the live schema against the ledger. */
function reportVerify(plan: Record<string, unknown>, verdict: any, report: ChunkReporter): ChunkModeResult {
  report('verify', { ...plan, ...verdict });
  if (verdict.verdict !== 'PASS') {
    throw new ChunkMigrationFailure('KB_CHUNK_SCHEMA_MISMATCH',
      `the live schema is not reconciled with the ledger: ${verdict.reason ?? verdict.verdict}`);
  }
  return { exitCode: 0, payload: verdict };
}

/** Input of the controlled apply. */
interface ApplyInput {
  env: ExecEnv; client: PgQueryClient; statements: readonly string[]; plan: Record<string, unknown>;
  version: number; name: string; report: ChunkReporter;
}

/** The controlled apply: one transaction for the DDL and the ledger row, then reconcile. */
async function runApply(a: ApplyInput): Promise<ChunkModeResult> {
  const env = a.env as Record<string, string | undefined>;
  const ledger = await applyChunkSchema(a.client, {
    statements: a.statements, appliedBy: appliedBy(env), backupRef: backupRef(env), version: a.version, name: a.name,
  });
  if (a.version === 20) await assertBackfillComplete(a.client);
  const verdict = await reconcileChunkSchema(a.client);
  a.report('apply', { ...a.plan, ledger, verdict: verdict.verdict });
  if (verdict.verdict !== 'PASS') {
    throw new ChunkMigrationFailure('KB_CHUNK_SCHEMA_MISMATCH',
      `the applied version is not reconciled: ${verdict.reason ?? verdict.verdict}`);
  }
  return { exitCode: 0, payload: verdict as unknown as Record<string, unknown> };
}

/** Post-apply completeness of version 20: zero NULL project_id rows, never a silent pass. */
async function assertBackfillComplete(client: PgQueryClient): Promise<void> {
  const nullRows = await countNullProjectRows(client);
  if (nullRows === 0) return;
  throw new ChunkMigrationFailure('KB_CHUNK_BACKFILL_INCOMPLETE',
    `the backfill is incomplete: ${nullRows} row(s) still have project_id IS NULL`);
}

/** The measured plan of the version. */
function buildPlan(p: ChunkModeInput & { statements: readonly string[]; bootGuard: { ok: boolean; scanned: number }; version: number; name: string }) {
  return {
    mode: p.mode, target: targetDatabase(p.env as Record<string, string | undefined>),
    measured_database: p.measuredDatabase, version: p.version, name: p.name,
    statement_count: p.statements.length, checksum: computeChunkSchemaChecksum(p.statements),
    boot_path_is_read_only: p.bootGuard.ok, boot_scan_files: p.bootGuard.scanned, rollback_supported: false,
  };
}
