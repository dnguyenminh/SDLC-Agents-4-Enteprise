/**
 * SA4E-479 — the executor contract of the Migrations console (TDD 3.1).
 * Executors never read `process.env`: every gate and knob arrives in `ExecContext.env`.
 */
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import type { MigrationStatus, TargetInfo } from './MigrationStatus.js';
import type { LedgerSnapshotRow } from './PlanRecord.js';

/** The raw `pg` client surface the PostgreSQL-only executors need ($1 placeholders). */
export interface PgQueryClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount: number | null }>;
}

/** A read-only env record (synthetic for the UI, `process.env` for the CLI). */
export type ExecEnv = Readonly<Record<string, string | undefined>>;

/** Everything one executor call receives. */
export interface ExecContext {
  readonly db: DatabaseAdapter;
  /** Dedicated pg client of the job (PostgreSQL only); null on SQLite. */
  readonly connection: PgQueryClient | null;
  readonly env: ExecEnv;
  readonly target: TargetInfo;
  /** Cooperative cancel, checked at batch boundaries only. */
  readonly signal: AbortSignal;
}

/** Progress and log channel of a running job. */
export interface JobSink {
  progress(done: number, total: number): void;
  log(line: string): void;
}

/** Read-only description of what an apply would do. */
export interface PlanEffects {
  /** Ordered statement / step list (input of the effects checksum). */
  readonly statements: readonly string[];
  readonly effectsChecksum: string;
  /** Number of pending changes; 0 = nothing to do. */
  readonly changes: number;
  readonly warnings: readonly string[];
  readonly ledgerSnapshot: readonly LedgerSnapshotRow[];
  /** The family-specific report (same JSON the CLI prints). */
  readonly report: Record<string, unknown>;
}

/** Outcome of an apply or rollback. */
export interface ApplyResult {
  readonly changes: number;
  readonly cancelled: boolean;
  readonly report: Record<string, unknown>;
}

/** Outcome of a read-only verify. */
export interface VerifyResult {
  readonly ok: boolean;
  readonly status: MigrationStatus;
  readonly report: Record<string, unknown>;
}

/** One adapter per family (TDD 3.1). */
export interface MigrationExecutor {
  plan(ctx: ExecContext): Promise<PlanEffects>;
  apply(ctx: ExecContext, sink: JobSink): Promise<ApplyResult>;
  verify(ctx: ExecContext): Promise<VerifyResult>;
  rollbackPlan?(ctx: ExecContext): Promise<PlanEffects>;
  rollbackApply?(ctx: ExecContext, sink: JobSink): Promise<ApplyResult>;
  stateFingerprint(ctx: ExecContext): Promise<string>;
  /** Current status (list endpoint), derived from the live state. */
  status(ctx: ExecContext): Promise<MigrationStatus>;
}
