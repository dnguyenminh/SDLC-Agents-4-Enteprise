/**
 * SA4E-479 — ChunkExecutor: `m010-chunk-schema` = chunk version 010 then 020, through the same
 * `runChunkMode` the CLI uses (target version via KB_CHUNK_TARGET_VERSION). PostgreSQL only.
 * Status comes from `ChunkSchemaReconciler` (ledger vs live schema).
 */
import type {
  ApplyResult, ExecContext, JobSink, MigrationExecutor, PgQueryClient, PlanEffects, VerifyResult,
} from '../../models/ExecutorContract.js';
import type { MigrationStatus } from '../../models/MigrationStatus.js';
import type { LedgerSnapshotRow } from '../../models/PlanRecord.js';
import { buildEffects, fingerprintOf, requireConnection } from '../support/effects.js';
import { ChunkMigrationFailure } from './chunk-errors.js';
import { preflightChunk } from './chunk-preflight.js';
import { runChunkMode } from './chunk-runner.js';
import {
  canonicalPostgresStatements, canonicalVersion20Statements, createPgSchemaReader, reconcileChunkSchema,
} from './chunk-schema.js';

/** The two chunk versions in apply order. */
const VERSIONS = [10, 20] as const;

/** Reconciler verdict reduced to what the console needs. */
interface ChunkState { verdict: string; version20: string | null; missingTables: readonly string[]; ledgerChecksum: string | null }

/** Map the reconciler state onto the console status. */
export function chunkStatus(s: ChunkState): MigrationStatus {
  if (s.verdict === 'ABSENT') return 'not-applied';
  if (s.verdict !== 'PASS' || s.version20 === 'MISMATCH') return 'drift';
  return s.version20 === 'APPLIED' ? 'applied' : 'partially-applied';
}

/** Executor of the chunk store schema. */
export class ChunkExecutor implements MigrationExecutor {
  /** Read the reconciled state. */
  private async state(client: PgQueryClient): Promise<ChunkState> {
    const v = await reconcileChunkSchema(client);
    return { verdict: v.verdict, version20: v.version20, missingTables: v.missingTables, ledgerChecksum: v.ledgerChecksum };
  }

  /** Versions not yet applied; a drifted schema has none (apply refuses it). */
  private pending(s: ChunkState): number[] {
    if (s.verdict === 'ABSENT') return [...VERSIONS];
    return s.verdict === 'PASS' && s.version20 === 'ABSENT' ? [20] : [];
  }

  /** Ledger rows 10 and 20 (input of the plan hash). */
  private async ledger(client: PgQueryClient): Promise<LedgerSnapshotRow[]> {
    const reader = createPgSchemaReader(client);
    const rows: LedgerSnapshotRow[] = [];
    for (const v of VERSIONS) {
      const row = await reader.readLedgerRow(v);
      if (row) rows.push({ version: row.version, checksum: row.checksum, applied_at: row.applied_at });
    }
    return rows;
  }

  /** Read-only plan: the canonical statements of every pending version. */
  async plan(ctx: ExecContext): Promise<PlanEffects> {
    const client = requireConnection(ctx);
    const s = await this.state(client);
    const pending = this.pending(s);
    const statements = pending.flatMap((v) => [...(v === 20 ? canonicalVersion20Statements() : canonicalPostgresStatements())]);
    const drift = chunkStatus(s) === 'drift' ? [`schema drift (${s.verdict}/${s.version20}): apply will be refused by the reconciler`] : [];
    return buildEffects({
      statements, warnings: [...drift, ...(pending.length ? ['forward-only: no rollback exists for 010/020'] : [])],
      ledgerSnapshot: await this.ledger(client), report: { pendingVersions: pending, ...s },
    });
  }

  /** Apply each pending version in order; each version is one transaction. */
  async apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult> {
    const client = requireConnection(ctx);
    const state = await this.state(client);
    if (chunkStatus(state) === 'drift') throw new ChunkMigrationFailure('KB_CHUNK_SCHEMA_MISMATCH', `the chunk schema drifted (${state.verdict}/${state.version20}); fix it before applying`);
    const pending = this.pending(state);
    await preflightChunk({ client, measuredDatabase: ctx.target.database }, ctx.env, { requireWrite: true });
    const reports: Record<string, unknown>[] = [];
    for (const [i, version] of pending.entries()) {
      const res = await runChunkMode({
        mode: 'APPLY', env: { ...ctx.env, KB_CHUNK_TARGET_VERSION: String(version) }, client,
        measuredDatabase: ctx.target.database, report: (kind, p) => sink.log(`[kb-chunk] ${kind} ${JSON.stringify(p)}`),
      });
      reports.push({ version, ...res.payload });
      sink.progress(i + 1, pending.length);
    }
    return { changes: pending.length, cancelled: false, report: { appliedVersions: pending, reports } };
  }

  /** Read-only verify through the reconciler. */
  async verify(ctx: ExecContext): Promise<VerifyResult> {
    const s = await this.state(requireConnection(ctx));
    const status = chunkStatus(s);
    return { ok: status === 'applied', status, report: { ...s } };
  }

  /** Fingerprint of the reconciled state. */
  async stateFingerprint(ctx: ExecContext): Promise<string> {
    return fingerprintOf(await this.state(requireConnection(ctx)));
  }

  /** Live status. */
  async status(ctx: ExecContext): Promise<MigrationStatus> {
    return chunkStatus(await this.state(requireConnection(ctx)));
  }
}
