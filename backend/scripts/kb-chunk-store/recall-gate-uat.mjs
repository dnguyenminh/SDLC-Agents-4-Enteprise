/**
 * recall-gate-uat.mjs — the OFFICIAL recall gate runner (TC-705 / AC2.11).
 *
 * SA4E-461 BR-W2-16 (TDD §5.8.3 QA procedure step 2). The npm alias
 * `kb:recall:uat` runs it. READ ONLY against the database — the only write
 * is the metrics file. The runner MEASURES and REPORTS; the PASS/FAIL verdict
 * belongs to QA (STP §10.3 thresholds are printed as REFERENCE, never
 * asserted as the gate here).
 *
 * Inputs: the APPROVED question set `documents/SA4E-461/test-data/
 * paraphrase-questions.csv` (22 questions — NOT the RECALL_QUESTIONS test
 * fixtures) + the seed manifest `evidence/seed-manifest-uat.json` (gold chunk
 * label → entryId; CH01/CH02 of the same doc → the same entry). The hybrid
 * path runs the SHIPPED `HybridSearchService` + `MemoryEngine` on the UAT
 * adapter (pattern `RecallParaphraseVi.test.ts:47-58`); the baseline is the
 * FTS-only `MemoryEngine.search` (AC2.1 before/after).
 *
 * Guards: target assertion (prod refused HARD), migration 020, ONNX backend
 * probe (a hash backend would poison the metric), manifest presence.
 * Exit codes: 0 = measured, 1 = failed run, 2 = a guard refusal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertChunk020Applied, assertOnnxBackend, connectSeedDatabase,
} from './lib/kb-chunk-seed-guards.mjs';
import { RefusalError, fail, refuse } from './lib/kb-chunk-errors.mjs';
import { MemoryEngine } from '../../src/modules/memory/engine/core.ts';
import { HybridSearchService } from '../../src/modules/memory/engine/hybrid/HybridSearchService.ts';
import { EmbeddingService } from '../../src/engine/parsers/embedding/EmbeddingService.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');
const QUESTIONS_CSV = path.join(REPO_ROOT, 'documents', 'SA4E-461', 'test-data', 'paraphrase-questions.csv');
/** The canonical TDD paths — the env overrides redirect them (test-stack runs). */
const MANIFEST_PATH = (process.env.KB_CHUNK_SEED_MANIFEST ?? '').trim()
  || path.join(REPO_ROOT, 'documents', 'SA4E-461', 'evidence', 'seed-manifest-uat.json');
const METRICS_PATH = (process.env.KB_CHUNK_RECALL_METRICS ?? '').trim()
  || path.join(REPO_ROOT, 'documents', 'SA4E-461', 'evidence', 'ac2.11-recall-paraphrase-vi.metrics.txt');
/** The STP §10.3 thresholds (approved 2026-12-19) — REFERENCE for QA only. */
const THRESHOLDS = { recallAt10: 0.8, recallAt5: 0.6, deltaAt10: 0.4, maxMisses: 4 };

/** Parse one CSV line — double-quoted fields may carry commas. */
function parseCsvLine(line) {
  const out = [];
  let current = '';
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { out.push(current); current = ''; }
    else current += char;
  }
  out.push(current);
  return out;
}

/** The official question set — id, query_vi, expected_gold_chunk (CSV order). */
function readQuestions() {
  const lines = fs.readFileSync(QUESTIONS_CSV, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
  const header = parseCsvLine(lines[0]);
  const idIndex = header.indexOf('id');
  const queryIndex = header.indexOf('query_vi');
  const goldIndex = header.indexOf('expected_gold_chunk');
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    return { id: cells[idIndex], query: cells[queryIndex], goldLabel: cells[goldIndex] };
  });
}

/** The gold label → entryId bridge of the seed manifest (refuse when absent). */
function readGoldMapping() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new RefusalError('KB_CHUNK_MANIFEST_MISSING',
      `the seed manifest is missing: ${MANIFEST_PATH} — run kb:chunk:seed:uat --corpus recall first`);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const byLabel = new Map(manifest.entries.map((row) => [row.label, row]));
  return { manifest, byLabel };
}

/** Recall@k = fraction of questions whose gold ENTRY lands in the top-k. */
function computeRecall(questions, rankedByQuestion, k) {
  let hits = 0;
  const misses = [];
  for (const q of questions) {
    const ranked = rankedByQuestion.get(q.id) ?? [];
    if (ranked.slice(0, k).includes(q.goldEntryId)) hits++;
    else misses.push(q);
  }
  return { recall: questions.length === 0 ? 0 : hits / questions.length, misses };
}

/** The measurement — hybrid vs FTS-only baseline over the official set. */
async function measure(conn, questions) {
  const engine = new MemoryEngine(conn.adapter);
  const service = new HybridSearchService({ db: conn.adapter, engine, embedder: EmbeddingService.getInstance() });
  const scope = { userId: 'recall-gate-uat', projectId: questions.projectId };
  const ranked = new Map();
  const baseline = new Map();
  for (const q of questions.items) {
    const hybrid = await service.search({ query: q.query, scopeCtx: scope, limit: 10 });
    ranked.set(q.id, hybrid.results.map((r) => r.entry.id));
    const fts = await engine.search(q.query, 10, undefined, undefined, scope);
    baseline.set(q.id, fts.map((r) => r.entry.id));
  }
  const at10 = computeRecall(questions.items, ranked, 10);
  const at5 = computeRecall(questions.items, ranked, 5);
  const base10 = computeRecall(questions.items, baseline, 10);
  const base5 = computeRecall(questions.items, baseline, 5);
  return {
    total: questions.items.length,
    recallAt10: at10.recall, recallAt5: at5.recall,
    baselineRecallAt10: base10.recall, baselineRecallAt5: base5.recall,
    deltaAt10: at10.recall - base10.recall, misses: at10.misses, baselineMisses: base10.misses,
  };
}

/** The metrics file — the reserved evidence path (§9 AC2.11); QA decides. */
function writeMetrics(metrics, context) {
  const ref = (text) => ` (STP §10.3 ${text} — REFERENCE, QA decides)`;
  const report = [
    '[SA4E-461 AC2.11 — OFFICIAL recall gate runner report (QA decides the gate)]',
    `  run at:             ${context.runAt}`,
    `  database/project:   ${context.database} / ${context.projectId}`,
    `  questions:          ${metrics.total} (official set: paraphrase-questions.csv)`,
    `  manifest:           seed-manifest-uat.json (seededAt ${context.seededAt})`,
    `  hybrid recall@10: ${metrics.recallAt10.toFixed(3)}${ref(`>= ${THRESHOLDS.recallAt10}`)}`,
    `  hybrid recall@5:  ${metrics.recallAt5.toFixed(3)}${ref(`>= ${THRESHOLDS.recallAt5}`)}`,
    `  baseline recall@10 (FTS-only): ${metrics.baselineRecallAt10.toFixed(3)}`,
    `  delta@10:         ${metrics.deltaAt10 >= 0 ? '+' : ''}${metrics.deltaAt10.toFixed(3)}${ref(`>= +${THRESHOLDS.deltaAt10}`)}`,
    `  misses@10:        ${metrics.misses.length}${ref(`<= ${THRESHOLDS.maxMisses}`)}`,
    `  miss questions:   ${metrics.misses.map((q) => `${q.id}(${q.goldLabel})`).join(', ') || '(none)'}`,
    '  NOTE: the runner reports only — the PASS/FAIL verdict belongs to QA (TC-705).',
    '',
  ].join('\n');
  fs.mkdirSync(path.dirname(METRICS_PATH), { recursive: true });
  fs.writeFileSync(METRICS_PATH, report, 'utf8');
  return report;
}

/** The entry — guards, gold mapping, measurement, metrics file. */
async function main() {
  const conn = await connectSeedDatabase(process.env);
  try {
    await assertChunk020Applied(conn.adapter);
    await assertOnnxBackend();
    const questions = readQuestions();
    if (questions.length !== 22) {
      throw new RefusalError('KB_CHUNK_QUESTIONS_INVALID',
        `the official question set must hold 22 questions — found ${questions.length}`);
    }
    const { manifest, byLabel } = readGoldMapping();
    const items = questions.map((q) => {
      const row = byLabel.get(q.goldLabel);
      if (!row) {
        throw new RefusalError('KB_CHUNK_GOLD_LABEL_MISSING',
          `gold label ${q.goldLabel} is absent from the seed manifest — re-run the seed`);
      }
      return { ...q, goldEntryId: Number(row.entryId) };
    });
    const projectId = manifest.projects?.[0] ?? process.env.KB_CHUNK_SEED_PROJECT_ID ?? 'proj-sa4e461-a';
    const metrics = await measure(conn, { items, projectId });
    const report = writeMetrics(metrics, {
      runAt: new Date().toISOString(), database: conn.database, projectId, seededAt: manifest.seededAt,
    });
    console.log(`[kb-recall] ${JSON.stringify({
      recallAt10: metrics.recallAt10, recallAt5: metrics.recallAt5,
      deltaAt10: metrics.deltaAt10, misses: metrics.misses.length,
      metrics: path.relative(REPO_ROOT, METRICS_PATH),
    })}`);
    console.log(report);
    return { exitCode: 0, payload: metrics };
  } finally {
    await conn.adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
  }
}

try {
  const result = await main();
  process.exitCode = result?.exitCode ?? 0;
} catch (error) {
  refuse(error);
}
