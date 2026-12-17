/**
 * drain-report.mjs — the report contract of the drain (SA4E-467 TDD §11.5).
 *
 * D24 / BU-4 / V2-3 (v3.2) — the report publishes, in EVERY mode (PLAN
 * included):
 *
 *   - `scope` — the scope the run actually used (SC-5);
 *   - `limit` — the EFFECTIVE budget (the declared one, capped by the BU-1
 *     ceiling when the scope is exhausted first);
 *   - `candidates{ all, stale }` — the candidate count PER scope, measured
 *     BEFORE the claim ⇒ the reader sees both populations and can verify that
 *     the run touched only the selected one;
 *   - `claimed` / `completed` / `failed` / `deadLettered` / `skipped`;
 *   - `budgetExhausted` — true when the budget stopped the run before the
 *     scope was exhausted (BU-4);
 *   - `deadLetterPredicted` + `deadLetterPredictedRows[]` — F-4: the number of
 *     candidates that WILL be dead-lettered (the PLAN mode PREDICTS it, it
 *     never writes) — it is NEVER mixed with `deadLettered` (the rows that
 *     were ACTUALLY written);
 *   - `payloadStale` + `payloadStaleRows[]` — the stale-text count + the
 *     detail (in PLAN mode it is the PREDICTION: the guard runs on the
 *     candidates without any write);
 *   - `indexRebuildRequired` — M4: the ANN graph still has to be rebuilt.
 */
import { evaluateStaleText } from './drain-guard.mjs';
import { TPLUS3_4_COMMAND } from './drain-index.mjs';
import { DRAIN_SCOPE_STALE } from './drain-scope.mjs';

/**
 * The 468 class of a candidate whose payload is not valid JSON (TDD §4.3 —
 * the class ALREADY exists in the taxonomy of SA4E-468).
 */
const INVALID_JSON_CLASS = 'invalid_json';

/** Build the empty report of a run (the counters of §11.2 D-7 + §11.5). */
export function buildDrainReport(options) {
  const {
    mode, scope, declaredLimit, limitDeclared, model, engine, measuredAt,
  } = options;
  return {
    mode: mode === 'APPLY' ? 'apply' : 'plan',
    scope,
    limit: 0,
    declaredLimit,
    limitDeclared,
    candidates: { all: 0, stale: 0 },
    claimed: 0,
    completed: 0,
    failed: 0,
    deadLettered: 0,
    // F-4 — the PLAN prediction of the dead-lettered rows (never a write).
    deadLetterPredicted: 0,
    deadLetterPredictedRows: [],
    skipped: 0,
    budgetExhausted: false,
    payloadStale: 0,
    payloadStaleRows: [],
    errors: [],
    backendKind: null,
    model,
    // M10: the retry backoff (`next_attempt_at`) is owned by SA4E-468
    // (`backoff.ts`, migration 009) — this pass never writes it.
    backoffOwner: 'SA4E-468',
    indexRebuildRequired: false,
    indexRebuild: null,
    warnings: [],
    durationMs: 0,
    measuredAt,
    engine,
  };
}

/**
 * ST-1 — the stale-text PREDICTION of the PLAN mode.
 *
 * The guard runs on every candidate WITHOUT writing anything ⇒ the report
 * carries the number of rows whose payload does NOT hash-match the entry's
 * current text (the 2 known rows of the current corpus: 653486 / 653498).
 *
 * F-4 — a candidate that would be DEAD-LETTERED is COUNTED, never silently
 * skipped: a vanished entry (`entry_not_found`), an empty current text
 * (`invalid_payload`) and a payload that is not valid JSON (`invalid_json`).
 * The count lands in `deadLetterPredicted` (the PLAN prediction) — NEVER in
 * `deadLettered` (the rows that were actually written).
 */
export function predictPayloadStale(rows, report) {
  for (const row of rows) {
    const payload = readPayloadText(row);
    if (payload.parseError !== null) {
      recordPredictedDeadLetter(report, row, INVALID_JSON_CLASS,
        `${INVALID_JSON_CLASS}: ${payload.parseError}`);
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

/** The payload text of a candidate (`parseError` when the payload is not JSON). */
function readPayloadText(row) {
  try {
    const payload = JSON.parse(row.payload ?? '{}');
    return { text: String(payload.text ?? ''), parseError: null };
  } catch (err) {
    return { text: '', parseError: err instanceof Error ? err.message : String(err) };
  }
}

/** F-4 — record ONE predicted dead-letter (the PLAN mode never writes). */
function recordPredictedDeadLetter(report, row, errorClass, reason) {
  report.deadLetterPredicted = (report.deadLetterPredicted ?? 0) + 1;
  report.deadLetterPredictedRows = report.deadLetterPredictedRows ?? [];
  report.deadLetterPredictedRows.push({
    taskId: row.id,
    entry_id: row.entry_id,
    errorClass,
    reason,
  });
}

/**
 * F-5 — the warning when the BU-1 ceiling is BELOW the declared budget.
 *
 * `applyStaleCeiling` returns 0 when no row needs a re-index ⇒ the report
 * would carry `limit: 0` next to `declaredLimit: 1000` with NO explanation
 * ⇒ the reader has to compare two fields outside the warning contract. The
 * warning names BOTH values (the ceiling + the declared budget) ⇒ the
 * effective limit of the run is never silent. The no-op stays a no-op (the
 * ceiling itself is NOT changed).
 */
export function addStaleCeilingWarning(report, options) {
  const { scope, effectiveLimit, declaredLimit, staleRows, logger } = options;
  if (scope !== DRAIN_SCOPE_STALE) return;
  if (!(Number(effectiveLimit) < Number(declaredLimit))) return;
  const message = `the BU-1 ceiling (${staleRows} rows with needs_reindex = true measured at the start of the run) is BELOW the declared budget (${declaredLimit}) => the effective limit of this run is ${effectiveLimit}`;
  report.warnings.push(message);
  logger?.warn({ component: 'kb-vector-drain', staleRows, declaredLimit, effectiveLimit }, message);
}

/** M4 — the mandatory warning when the ANN graph still has to be rebuilt. */
export function addIndexWarning(report, logger) {
  if (!report.indexRebuildRequired) return;
  const message = `the HNSW graph must be rebuilt after the re-embed — run: ${TPLUS3_4_COMMAND}`;
  report.warnings.push(message);
  logger?.warn({ component: 'kb-vector-drain', command: TPLUS3_4_COMMAND }, message);
}
