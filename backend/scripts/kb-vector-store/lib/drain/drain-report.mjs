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
 *   - `payloadStale` + `payloadStaleRows[]` — the stale-text count + the
 *     detail (in PLAN mode it is the PREDICTION: the guard runs on the
 *     candidates without any write);
 *   - `indexRebuildRequired` — M4: the ANN graph still has to be rebuilt.
 */
import { evaluateStaleText } from './drain-guard.mjs';
import { TPLUS3_4_COMMAND } from './drain-index.mjs';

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
 */
export function predictPayloadStale(rows, report) {
  for (const row of rows) {
    let payloadText = '';
    try {
      const payload = JSON.parse(row.payload ?? '{}');
      payloadText = String(payload.text ?? '');
    } catch {
      continue;
    }
    const guard = evaluateStaleText(row, payloadText);
    if (guard.stale) {
      report.payloadStale += 1;
      report.payloadStaleRows.push(guard.detail);
    }
  }
}

/** M4 — the mandatory warning when the ANN graph still has to be rebuilt. */
export function addIndexWarning(report, logger) {
  if (!report.indexRebuildRequired) return;
  const message = `the HNSW graph must be rebuilt after the re-embed — run: ${TPLUS3_4_COMMAND}`;
  report.warnings.push(message);
  logger?.warn({ component: 'kb-vector-drain', command: TPLUS3_4_COMMAND }, message);
}
