/**
 * SA4E-467 / SA4E-479 — the body of `kb:vector:drain` (moved out of the module-level process.env
 * code of drain-vectors.mjs). A BOUNDED batch loop, not a daemon; cooperative cancel via
 * AbortSignal at batch boundaries. Scope and budget are validated before any DB contact (HI-2).
 */
import { envInt } from '../../../../../vector/cli-contract.js';
import { DEFAULT_ACTIVE_MODEL } from '../../../../../vector/provenance.js';
import type { ExecEnv } from '../../../models/ExecutorContract.js';
import type { ClientConn } from '../migrate/migrate-plan.js';
import { assertModelSpace, type VectorLogger } from '../model-space.js';
import { RefusalError } from '../vector-errors.js';
import { rebuildAnnIndex } from './drain-index.js';
import { addIndexWarning, addStaleCeilingWarning, buildDrainReport, predictPayloadStale } from './drain-report.js';
import { applyStaleCeiling, resolveDrainBudget, resolveDrainScope } from './drain-scope.js';
import { claim, countCandidates, countStaleVectorRows, loadDrainEmbedder, makeRunner, processBatch, selectCandidates } from './drain-tasks.js';

/** Knobs of one drain run (resolved from env once). */
export interface DrainOptions {
  readonly model: string; readonly batchSize: number; readonly concurrency: number; readonly cacheDir: string;
  readonly scope: string; readonly declaredLimit: number; readonly limitDeclared: boolean;
}

/** Resolve the knobs; an invalid scope or budget is a refusal BEFORE any DB contact. @throws RefusalError */
export function resolveDrainOptions(env: ExecEnv, cwd: string): DrainOptions {
  const e = env as Record<string, string | undefined>;
  const scope = resolveDrainScope(e.KB_VECTOR_DRAIN_SCOPE);
  if (!scope.ok) throw new RefusalError(scope.code, scope.reason);
  const budget = resolveDrainBudget(e.KB_VECTOR_LIMIT, scope.scope);
  if (!budget.ok) throw new RefusalError(budget.code, budget.reason);
  return {
    model: e.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL,
    batchSize: Math.max(1, envInt(e, 'KB_VECTOR_BATCH_SIZE', 50)),
    concurrency: Math.max(1, envInt(e, 'KB_VECTOR_CONCURRENCY', 2)),
    cacheDir: e.TRANSFORMERS_CACHE || `${cwd}/.code-intel/models-cache`,
    scope: scope.scope, declaredLimit: budget.limit, limitDeclared: budget.declared,
  };
}

/** Input of one drain run. */
export interface DrainRunInput {
  readonly apply: boolean; readonly engine: unknown; readonly options: DrainOptions;
  readonly logger?: VectorLogger; readonly signal?: AbortSignal;
  readonly onBatch?: (claimed: number, limit: number) => void;
}

/** Measure the candidates and the effective limit (BU-1) into the report. */
async function measure(conn: ClientConn, o: DrainOptions, report: Record<string, any>, logger?: VectorLogger): Promise<number> {
  report.candidates = await countCandidates(conn);
  const staleRows = o.scope === 'stale' ? await countStaleVectorRows(conn) : null;
  report.staleCeiling = staleRows;
  const effectiveLimit = applyStaleCeiling(o.declaredLimit, staleRows ?? 0, o.scope);
  report.limit = effectiveLimit;
  addStaleCeilingWarning(report, { scope: o.scope, effectiveLimit, declaredLimit: o.declaredLimit, staleRows: staleRows ?? 0, logger });
  return effectiveLimit;
}

/** PLAN leg: predict on the candidates, write nothing. */
async function planLeg(conn: ClientConn, o: DrainOptions, limit: number, report: Record<string, any>, logger?: VectorLogger): Promise<void> {
  const rows = await selectCandidates(conn, limit, o.scope);
  report.skipped = rows.length;
  predictPayloadStale(rows, report);
  report.indexRebuild = { performed: false, reason: 'PLAN mode — nothing was written' };
  report.indexRebuildRequired = rows.length > 0;
  addIndexWarning(report, logger);
}

/** The bounded claim/process loop; stops on budget, empty batch, unclaimable batch or cancel. */
async function drainLoop(conn: ClientConn, input: DrainRunInput, limit: number, report: Record<string, any>, embedder: any): Promise<number> {
  const o = input.options;
  const runner = makeRunner(conn.client);
  const claimedIds = new Set<unknown>();
  let remaining = limit;
  while (remaining > 0 && !input.signal?.aborted) {
    const batch = (await selectCandidates(conn, Math.min(o.batchSize, remaining), o.scope)).filter((t) => !claimedIds.has(t.id));
    if (batch.length === 0) break;
    const claimed = await claim(conn, batch, claimedIds);
    report.claimed += claimed.length;
    remaining -= claimed.length;
    if (claimed.length === 0) break; // a concurrent run won the rows: never spin
    await processBatch(conn, runner, embedder, claimed, report, { model: o.model, concurrency: o.concurrency, logger: input.logger });
    input.onBatch?.(report.claimed, limit);
  }
  return remaining;
}

/** APPLY leg: model-space guard, loop, budget flag, ANN rebuild (M4). */
async function applyLeg(conn: ClientConn, input: DrainRunInput, limit: number, report: Record<string, any>): Promise<void> {
  const o = input.options;
  const embedder = await loadDrainEmbedder({ model: o.model, cacheDir: o.cacheDir });
  const guard = await assertModelSpace(conn.client, o.model, input.logger);
  report.modelSpace = { corpusModels: guard.corpusModels, targetModel: guard.activeModel };
  const remaining = await drainLoop(conn, input, limit, report, embedder);
  if (remaining <= 0) report.budgetExhausted = (await selectCandidates(conn, 1, o.scope)).length > 0;
  if (input.signal?.aborted) report.cancelled = true;
  if (report.completed > 0) {
    report.indexRebuild = await rebuildAnnIndex(conn);
    report.indexRebuildRequired = report.indexRebuild.performed !== true;
  } else {
    report.indexRebuild = { performed: false, reason: 'no vector was written — the index is unchanged' };
  }
  addIndexWarning(report, input.logger);
}

/** Run the drain body; PLAN never writes. */
export async function runVectorDrain(conn: ClientConn, input: DrainRunInput): Promise<Record<string, any>> {
  const started = Date.now();
  const o = input.options;
  const report = buildDrainReport({
    mode: input.apply ? 'APPLY' : 'PLAN', scope: o.scope, declaredLimit: o.declaredLimit,
    limitDeclared: o.limitDeclared, model: o.model, engine: input.engine, measuredAt: new Date().toISOString(),
  });
  const limit = await measure(conn, o, report, input.logger);
  if (input.apply) await applyLeg(conn, input, limit, report);
  else await planLeg(conn, o, limit, report, input.logger);
  report.durationMs = Date.now() - started;
  return report;
}
