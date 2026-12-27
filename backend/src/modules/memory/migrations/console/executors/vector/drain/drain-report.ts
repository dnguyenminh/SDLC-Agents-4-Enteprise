/**
 * SA4E-467 / SA4E-479 — the report contract of the drain (TDD §11.5, D24 / BU-4 / F-4 / F-5 / M4),
 * moved from scripts/kb-vector-store/lib/drain/drain-report.mjs. The PLAN prediction
 * (`deadLetterPredicted`) is never mixed with the written `deadLettered`.
 */
import type { VectorLogger } from '../model-space.js';
import { evaluateStaleText } from './drain-guard.js';
import { TPLUS3_4_COMMAND } from './drain-index.js';
import { DRAIN_SCOPE_STALE } from './drain-scope.js';

/** The 468 class of a payload that is not valid JSON. */
const INVALID_JSON_CLASS = 'invalid_json';

/** Inputs of the empty report. */
export interface DrainReportOptions {
  mode: string; scope: string; declaredLimit: number; limitDeclared: boolean; model: string; engine: unknown; measuredAt: string;
}

/** Build the empty report of a run (counters of §11.2 D-7 + §11.5; historical key order). */
export function buildDrainReport(o: DrainReportOptions): Record<string, any> {
  return {
    mode: o.mode === 'APPLY' ? 'apply' : 'plan', scope: o.scope, limit: 0, declaredLimit: o.declaredLimit,
    limitDeclared: o.limitDeclared, candidates: { all: 0, stale: 0 }, claimed: 0, completed: 0, failed: 0,
    deadLettered: 0, deadLetterPredicted: 0, deadLetterPredictedRows: [], skipped: 0, budgetExhausted: false,
    payloadStale: 0, payloadStaleRows: [], errors: [], backendKind: null, model: o.model,
    // M10: the retry backoff (next_attempt_at) is owned by SA4E-468 — this pass never writes it.
    backoffOwner: 'SA4E-468', indexRebuildRequired: false, indexRebuild: null, warnings: [], durationMs: 0,
    measuredAt: o.measuredAt, engine: o.engine,
  };
}

/** The payload text of a candidate (`parseError` when the payload is not JSON). */
function readPayloadText(row: any): { text: string; parseError: string | null } {
  try {
    const payload = JSON.parse(row.payload ?? '{}');
    return { text: String(payload.text ?? ''), parseError: null };
  } catch (err) {
    return { text: '', parseError: err instanceof Error ? err.message : String(err) };
  }
}

/** F-4: record ONE predicted dead-letter (PLAN never writes). */
function recordPredictedDeadLetter(report: Record<string, any>, row: any, errorClass: string, reason: string): void {
  report.deadLetterPredicted = (report.deadLetterPredicted ?? 0) + 1;
  report.deadLetterPredictedRows = report.deadLetterPredictedRows ?? [];
  report.deadLetterPredictedRows.push({ taskId: row.id, entry_id: row.entry_id, errorClass, reason });
}

/** ST-1 / F-4: predict stale payloads and dead-letters on the candidates, without writing. */
export function predictPayloadStale(rows: readonly any[], report: Record<string, any>): void {
  for (const row of rows) {
    const payload = readPayloadText(row);
    if (payload.parseError !== null) {
      recordPredictedDeadLetter(report, row, INVALID_JSON_CLASS, `${INVALID_JSON_CLASS}: ${payload.parseError}`);
      continue;
    }
    const guard = evaluateStaleText(row, payload.text);
    if (guard.deadLetterClass) {
      recordPredictedDeadLetter(report, row, guard.deadLetterClass, guard.reason);
      continue;
    }
    if (guard.stale) {
      report.payloadStale += 1;
      report.payloadStaleRows.push(guard.detail);
    }
  }
}

/** Inputs of the F-5 warning. */
export interface StaleCeilingInput { scope: string; effectiveLimit: number; declaredLimit: number; staleRows: number; logger?: VectorLogger }

/** F-5: explain an effective limit below the declared budget (BU-1 ceiling). */
export function addStaleCeilingWarning(report: Record<string, any>, o: StaleCeilingInput): void {
  if (o.scope !== DRAIN_SCOPE_STALE) return;
  if (!(Number(o.effectiveLimit) < Number(o.declaredLimit))) return;
  const message = `the BU-1 ceiling (${o.staleRows} rows with needs_reindex = true measured at the start of the run) is BELOW the declared budget (${o.declaredLimit}) => the effective limit of this run is ${o.effectiveLimit}`;
  report.warnings.push(message);
  o.logger?.warn({ component: 'kb-vector-drain', staleRows: o.staleRows, declaredLimit: o.declaredLimit, effectiveLimit: o.effectiveLimit }, message);
}

/** M4: the mandatory warning when the ANN graph still has to be rebuilt. */
export function addIndexWarning(report: Record<string, any>, logger?: VectorLogger): void {
  if (!report.indexRebuildRequired) return;
  const message = `the HNSW graph must be rebuilt after the re-embed — run: ${TPLUS3_4_COMMAND}`;
  report.warnings.push(message);
  logger?.warn({ component: 'kb-vector-drain', command: TPLUS3_4_COMMAND }, message);
}
