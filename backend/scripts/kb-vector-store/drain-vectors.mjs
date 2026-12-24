/**
 * drain-vectors.mjs — the bounded drain of the `VECTOR_EMBEDDING` tasks.
 *
 * SA4E-467 (TDD §11). The drain is a BOUNDED BATCH LOOP, not a daemon:
 * `--limit` (KB_VECTOR_LIMIT), `--batch-size` (KB_VECTOR_BATCH_SIZE) and
 * `--concurrency` (KB_VECTOR_CONCURRENCY).
 *
 * The dead-letter classification is NOT re-implemented here: the decision is
 * delegated to `decideDeadLetter` and the write to `markDeadLettered` — both
 * owned by SA4E-468 (TDD §11.3.1, hotspot H-3). `context_overflow` is
 * therefore NEVER dead-lettered (it is `requeue_after_fix`).
 *
 * D24 / HI-1 … HI-4 / V2-3 (v3.2) — the SCOPE (`KB_VECTOR_DRAIN_SCOPE`) and
 * the BUDGET (`KB_VECTOR_LIMIT`) are validated BEFORE the database is even
 * contacted ⇒ an invalid value aborts with ZERO writes (HI-2). The report
 * publishes the scope, the effective limit, the candidate count PER scope,
 * the budget flag and the stale-text prediction (§11.5).
 */
import { DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import pino from 'pino';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  releaseAdvisoryLock,
  resolveScriptMode,
  takeAdvisoryLock,
  writeEvidence,
} from './kb-vector-lib.mjs';
import {
  claim,
  countCandidates,
  countStaleVectorRows,
  loadDrainEmbedder,
  makeRunner,
  processBatch,
  selectCandidates,
} from './lib/drain/drain-tasks.mjs';
import {
  applyStaleCeiling,
  resolveDrainBudget,
  resolveDrainScope,
} from './lib/drain/drain-scope.mjs';
import { addIndexWarning, addStaleCeilingWarning, buildDrainReport,
  predictPayloadStale } from './lib/drain/drain-report.mjs';
import { rebuildAnnIndex } from './lib/drain/drain-index.mjs';
import { assertModelSpace } from './lib/guard/model-space.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const BATCH_SIZE = Math.max(1, envInt(env, 'KB_VECTOR_BATCH_SIZE', 50));
const CONCURRENCY = Math.max(1, envInt(env, 'KB_VECTOR_CONCURRENCY', 2));
const CACHE_DIR = env.TRANSFORMERS_CACHE || `${process.cwd()}/.code-intel/models-cache`;
const logger = pino({ name: 'kb-vector-drain' });

// The ids already claimed in this run (the candidate list is re-read per
// batch). It MUST be declared BEFORE the run starts — the module body runs
// top-to-bottom and the drain body references it.
const claimedIds = new Set();

// HI-2 — the scope and the budget are PURE decisions made before the first
// write (in fact before the first DB contact) ⇒ an invalid value ⇒ exit ≠ 0,
// one reason line on stderr, ZERO writes.
const scopeResolution = resolveDrainScope(env.KB_VECTOR_DRAIN_SCOPE);
const budgetResolution = scopeResolution.ok
  ? resolveDrainBudget(env.KB_VECTOR_LIMIT, scopeResolution.scope)
  : { ok: false, code: scopeResolution.code, reason: scopeResolution.reason };

let mode = 'PLAN';
let refusal = null;
try {
  mode = resolveScriptMode(argv, env).mode;
} catch (err) {
  refusal = err;
}
if (!refusal && !scopeResolution.ok) {
  refusal = new RefusalError(scopeResolution.code, scopeResolution.reason);
}
if (!refusal && !budgetResolution.ok) {
  refusal = new RefusalError(budgetResolution.code, budgetResolution.reason);
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

const SCOPE = scopeResolution.scope;
const DECLARED_LIMIT = budgetResolution.limit;

const started = Date.now();
let conn = null;
let lockTaken = false;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  if (mode === 'APPLY') {
    lockTaken = await takeAdvisoryLock(conn.client);
    if (!lockTaken) {
      throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING',
        'another kb-vector run holds the advisory lock');
    }
  }
  const report = await runDrain(conn, engine);
  console.log(JSON.stringify(report, null, 2));
  writeEvidence(`kb-vector-drain-${mode.toLowerCase()}.report.json`, `${JSON.stringify(report, null, 2)}\n`);
} catch (err) {
  refuse(err);
} finally {
  if (conn) {
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch (e) { console.error('[cleanup] releaseAdvisoryLock failed: ' + (e?.message ?? e)); }
    await conn.client.end().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}

/** The drain body. */
async function runDrain(conn, engine) {
  const report = buildDrainReport({
    mode,
    scope: SCOPE,
    declaredLimit: DECLARED_LIMIT,
    limitDeclared: budgetResolution.declared,
    model: ACTIVE_MODEL,
    engine,
    measuredAt: new Date().toISOString(),
  });

  // The candidate count PER scope — measured BEFORE the claim (§11.5).
  report.candidates = await countCandidates(conn);
  const staleRows = SCOPE === 'stale' ? await countStaleVectorRows(conn) : null;
  report.staleCeiling = staleRows;
  // BU-1 — a `scope=stale` run may never claim more than the stale rows.
  const effectiveLimit = applyStaleCeiling(DECLARED_LIMIT, staleRows ?? 0, SCOPE);
  report.limit = effectiveLimit;
  // F-5 — an effective limit BELOW the declared budget is EXPLAINED (the BU-1
  // ceiling was measured at the start of the run).
  addStaleCeilingWarning(report, { scope: SCOPE, effectiveLimit,
    declaredLimit: DECLARED_LIMIT, staleRows: staleRows ?? 0, logger });

  if (mode === 'PLAN') {
    const rows = await selectCandidates(conn, effectiveLimit, SCOPE);
    report.skipped = rows.length;
    // ST-1 — the guard runs on the candidates (in PLAN it only PREDICTS).
    predictPayloadStale(rows, report);
    report.indexRebuild = { performed: false, reason: 'PLAN mode — nothing was written' };
    report.indexRebuildRequired = rows.length > 0;
    addIndexWarning(report, logger);
    report.durationMs = Date.now() - started;
    return report;
  }

  const embedder = await loadDrainEmbedder({ model: ACTIVE_MODEL, cacheDir: CACHE_DIR });
  const runner = makeRunner(conn.client);
  // B2 (RE-A-2) — the model-space guard runs BEFORE the first write: a
  // mismatch aborts with `KB_VECTOR_MODEL_MISMATCH` and ZERO writes.
  const guard = await assertModelSpace(conn.client, ACTIVE_MODEL, logger);
  report.modelSpace = { corpusModels: guard.corpusModels, targetModel: guard.activeModel };
  const options = {
    concurrency: CONCURRENCY,
    model: ACTIVE_MODEL,
    logger,
  };

  let remaining = effectiveLimit;
  while (remaining > 0) {
    const batch = (await selectCandidates(conn, Math.min(BATCH_SIZE, remaining), SCOPE))
      .filter((t) => !claimedIds.has(t.id));
    if (batch.length === 0) break;
    const claimed = await claim(conn, batch, claimedIds);
    report.claimed += claimed.length;
    remaining -= claimed.length;
    // The rows are not claimable (a concurrent run won them) ⇒ stop — the
    // loop must never spin on an unclaimable batch.
    if (claimed.length === 0) break;
    await processBatch(conn, runner, embedder, claimed, report, options);
  }

  // BU-4 — `budgetExhausted` is true when the budget stopped the run before
  // the scope was exhausted.
  if (remaining <= 0) {
    const left = await selectCandidates(conn, 1, SCOPE);
    report.budgetExhausted = left.length > 0;
  }

  // M4 — the ANN graph is rebuilt after the re-embed (the "build AFTER the
  // re-embed" leg of §4.3 / T+3-4).
  if (report.completed > 0) {
    report.indexRebuild = await rebuildAnnIndex(conn);
    report.indexRebuildRequired = report.indexRebuild.performed !== true;
  } else {
    report.indexRebuild = { performed: false, reason: 'no vector was written — the index is unchanged' };
  }
  addIndexWarning(report, logger);
  report.durationMs = Date.now() - started;
  return report;
}
