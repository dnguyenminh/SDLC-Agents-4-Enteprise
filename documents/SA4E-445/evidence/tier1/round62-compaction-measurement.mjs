// SA4E-445 — Vòng 6.2 (bổ sung #2) — TIER-2 measurement of the COMPACTION counters (READ-ONLY).
//
// MỤC TIÊU (đo trên run live E2E):
//   (1) bảng 1:1 trip ↔ event `context-compaction` của TỪNG worker (kèm start/end lẻ);
//   (2) cột digest — worker nào THỰC SỰ nhận digest (marker `Compaction·` trong prompt);
//   (3) bảng Rolling Fold — `compactionFoldPasses` + `compactionLlmCalls` + `totalCompactionMs`;
//   (4) FAIL-LOUD CHÍNH XÁC — chỉ worker CÓ trip mà thiếu artifact mới là LỖI; worker
//       KHÔNG có trip thì ĐÚNG là không có artifact (không compaction ⇒ không ghi file).
//
// CLI: node documents/SA4E-445/evidence/tier1/round62-compaction-measurement.mjs --tag <tag>
//      [--manifest <file>] [--out <dir>]   (2 option cuối: fixture tự kiểm — mặc định
//      manifest = `scorecards/e2e-<tag>.entry.json`, out = thư mục của tool này)
// Đọc:  documents/SA4E-445/scorecards/e2e-<tag>.entry.json (+ e2e-<tag>.json)
//       .pi/sessions/<workerId>/{evidence-store.json,compaction-metrics.json}
//       .pi/sessions/*.jsonl (transcripts của run)
// Ghi:  round62-compaction-measurement-<tag>.json + .md (READ-ONLY với `.pi/` + scorecard)
//
// (Các READER nằm ở `round62-compaction-probe.mjs` — chuẩn repo: mỗi file ≤ 200 dòng.)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTranscripts } from '../../../../scripts/uat/live-e2e-gate-checks.mjs';
import { pickCoordinator, isWorkerOf, overlapsWindow } from '../../../../scripts/scorecard/coordinator.mjs';
import {
  pairWorkers, readJson, readJsonOrNull, workerRow,
} from './round62-compaction-probe.mjs';
import { totalsOf } from './round62-compaction-totals.mjs';
import {
  digestRatioCell, digestSourceCell, digestTotalCell, foldFailedCell, metricCell, totalCell,
} from './round62-compaction-cells.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const GRACE = 120000;
/** The latency budget of the rolling fold of ONE worker (ms). */
const FOLD_BUDGET_MS = 10_000;

function parseArgs(argv) {
  let tag = null;
  let manifest = null;
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tag') tag = argv[++i] ?? null;
    else if (argv[i] === '--manifest') manifest = argv[++i] ?? null;
    else if (argv[i] === '--out') out = argv[++i] ?? null;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!tag) throw new Error('Usage: round62-compaction-measurement.mjs --tag <tag> [--manifest <file>] [--out <dir>]');
  return { tag, manifest, out };
}

/** The manifest of the run (the default = the scorecard entry of the tag). */
function manifestFileOf(tag, override) {
  if (override) return path.resolve(override);
  return path.join(REPO, 'documents', 'SA4E-445', 'scorecards', `e2e-${tag}.entry.json`);
}

function buildReport(tag, manifestPath) {
  const manifestFile = manifestFileOf(tag, manifestPath);
  const manifest = readJson(manifestFile);
  const root = manifest.workspaceRoot ?? REPO;
  const transcripts = loadTranscripts(root);
  const win = { start: Date.parse(manifest.startedAt ?? ''), end: Date.parse(manifest.finishedAt ?? '') };
  const pick = pickCoordinator(transcripts, manifest.coordTabId, { window: win, graceMs: GRACE });
  if (!pick.transcript) throw new Error(`FAIL-LOUD: cannot resolve coordinator transcript (${pick.reason})`);
  const pool = transcripts.filter((t) => isWorkerOf(t, manifest.coordTabId) && overlapsWindow(t, win, GRACE));
  const pairs = pairWorkers(root, manifest, pool);
  const tabIds = manifest.workerTabIds ?? [...pairs.keys()];
  const workers = tabIds.map((tabId) => workerRow(root, tabId, pairs.get(tabId)?.t ?? null));
  const scorecard = readJsonOrNull(path.join(REPO, 'documents', 'SA4E-445', 'scorecards', `e2e-${tag}.json`));
  return {
    schema: 'sa4e-445-round62-compaction-measurement', tag, generatedAt: new Date().toISOString(),
    coordTabId: manifest.coordTabId, coordinatorMatchedBy: pick.matchedBy,
    manifest: path.relative(REPO, manifestFile).replace(/\\/g, '/'),
    run: { hardViolations: scorecard?.hardViolations ?? null, recommendation: scorecard?.recommendation ?? null },
    foldBudgetMs: FOLD_BUDGET_MS, workers, totals: totalsOf(workers, FOLD_BUDGET_MS),
  };
}

function mdTable(head, rows) {
  return [`|${head.join('|')}|`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `|${r.join('|')}|`)].join('\n');
}

/** The rows of the 1:1 table (the trips vs the events vs the blocks). */
function tripRowsOf(r) {
  return r.workers.map((w) => [
    w.tab8, w.transcriptFile ?? 'n/a', w.tripsFromEvidence, w.tripsFromStops, w.trips, w.tripsSource,
    w.events, w.eventsStarted, w.eventsEnded, w.verdict, w.verdictBlocks, w.notes.join(' · '),
  ]);
}

/** The rows of the Rolling Fold table (the counters of the artifact). */
function foldRowsOf(r) {
  return r.workers.map((w) => [
    w.tab8, w.artifactStatus, metricCell(w, 'compactionFoldPasses'), foldFailedCell(w),
    metricCell(w, 'compactionLlmCalls'), metricCell(w, 'totalCompactionMs'), metricCell(w, 'trips'),
    digestSourceCell(w),
  ]);
}

/** The rows of the digest table (the workers that really got a digest). */
function digestRowsOf(r) {
  return r.workers.map((w) => [w.tab8, w.trips, w.digestInjected, w.digestInjected > 0 ? 'YES' : 'NO']);
}

/** The bullet lines of the Rolling Fold section (the artifact groups + the totals). */
function foldSummaryLines(r) {
  const t = r.totals;
  return [
    `- workers CÓ artifact: ${t.workersWithMetrics} / ${t.workerCount} · allWorkersHaveMetrics=${t.allWorkersHaveMetrics}`,
    `- MISSING (có trip!) ⇒ FAIL-LOUD thật: ${t.workersWithTripsMissingMetrics.join(', ') || '(none)'}`,
    `- N/A (0 trip ⇒ không compaction — ĐÚNG, không phải lỗi): ${t.workersNoTripsNoMetrics.join(', ') || '(none)'}`,
    `- TỔNG: compactionLlmCalls=${totalCell(t, 'compactionLlmCalls')} · compactionFoldPasses=${totalCell(t, 'compactionFoldPasses')} · totalCompactionMs=${totalCell(t, 'totalCompactionMs')}`,
    `- FOLD BỊ REJECT (ratio guard ⇒ trip mang heuristic digest, KHÔNG phải lỗi): ${totalCell(t, 'compactionFoldFailed')}`,
    `- NGUỒN digest (HM4): llmOk=${digestTotalCell(t, 'digestLlmSucceeded')} · fallback(heuristic)=${digestTotalCell(t, 'digestFallbackCount')}`,
    `- TỈ LỆ digest do LLM viết: ${digestRatioCell(t)}`,
    `- COUNTER digest THIẾU trong artifact (run TRƯỚC 6.2.1 ⇒ KHÔNG phải 0): ${t.digestCountersMissingWorkers.join(', ') || '(none)'} · worker KHÔNG có artifact: ${t.digestCountersNoArtifactWorkers.join(', ') || '(none)'}`,
    `- MAX/worker: totalCompactionMs=${totalCell(t, 'maxCompactionMsPerWorker')} · worker vượt ngưỡng ${r.foldBudgetMs}ms: ${t.metricsComplete ? (t.overBudgetWorkers.join(', ') || '(none)') : 'KHÔNG CÓ artifact'}`,
  ];
}

/**
 * The WARN of the digest counters that are ABSENT from the artifacts.
 *
 * SA4E-445 Vòng 6.2.1: a counter vắng mặt KHÔNG phải 0 ⇒ cảnh báo rõ ràng,
 * KHÔNG giả định 0 và KHÔNG làm đỏ exit code (run của code TRƯỚC 6.2.1 hợp lệ).
 */
function warnMissingDigestCounters(t) {
  const missing = t.digestCountersMissingWorkers ?? [];
  const noArtifact = t.digestCountersNoArtifactWorkers ?? [];
  if (!missing.length && !noArtifact.length) return;
  console.warn(`WARN: counter digest vắng mặt trong artifact của ${missing.length} worker (${missing.join(', ') || 'none'}) — KHÔNG giả định 0 (run của code TRƯỚC 6.2.1 chưa ghi counter); worker KHÔNG có artifact: ${noArtifact.join(', ') || 'none'}`);
}

function markdown(r) {
  const t = r.totals;
  return [
    `# SA4E-445 — Vòng 6.2 compaction measurement — tag \`${r.tag}\``, '',
    `- Generated: ${r.generatedAt} · manifest: \`${r.manifest}\` · coordTabId: \`${r.coordTabId}\``,
    `- Coordinator resolver: \`${r.coordinatorMatchedBy}\` · run: hardViolations=${r.run.hardViolations} · recommendation=${r.run.recommendation}`,
    `- Fold latency budget: ${r.foldBudgetMs} ms / worker`, '',
    '## 1. Bảng 1:1 trip ↔ event `context-compaction`', '',
    `- workers=${t.workerCount} · trips=${t.trips} · events(cặp)=${t.events} · start=${t.eventsStarted} · end=${t.eventsEnded} · tỷ lệ 1:1 (events) = ${t.trips ? Math.round((100 * t.events) / t.trips) : 0}%`,
    `- tripsSource: 'artifact' = bộ đếm do code đang chạy tạo ra (AUTHORITATIVE); 'proxy' = max(evidence, stops) (có thể thổi phồng)`,
    `- verdictBlocks = trips ↔ số BLOCK digest đã tới model (proxy trên đĩa của một publication)`, '',
    mdTable(['tab8', 'transcript', 'trips(evidence)', 'trips(stops)', 'trips', 'tripsSource', 'events', 'eventsStarted', 'eventsEnded', 'verdict(events)', 'verdict(blocks)', 'note'], tripRowsOf(r)), '',
    '## 2. Digest thực sự được inject', '',
    `- workers có digest: ${r.workers.filter((w) => w.digestInjected > 0).length} / ${t.workerCount} · tổng digest inject: ${t.digestInjected}`, '',
    mdTable(['tab8', 'trips', 'digestInjected', 'có digest?'], digestRowsOf(r)), '',
    '## 3. Bảng Rolling Fold (đọc từ `compaction-metrics.json`)', '',
    ...foldSummaryLines(r), '',
    mdTable(['tab8', 'artifacts', 'foldPasses', 'foldFailed', 'llmCalls', 'totalMs', 'trips', 'llmOk/fallback'], foldRowsOf(r)), '',
  ].join('\n');
}

/** Write the report (the JSON + the MD) and print it. */
function writeReport(report, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const jsonFile = path.join(outDir, `round62-compaction-measurement-${report.tag}.json`);
  const mdFile = path.join(outDir, `round62-compaction-measurement-${report.tag}.md`);
  fs.writeFileSync(jsonFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdFile, markdown(report), 'utf8');
  console.log(markdown(report));
  console.log(`Wrote ${jsonFile} · ${mdFile}`);
  return { jsonFile, mdFile };
}

/** The FAIL-LOUD verdict (chỉ worker CÓ trip mà thiếu artifact mới là LỖI). */
function verdictOfTotals(t) {
  if (t.workersNoTripsNoMetrics.length) {
    console.log(`N/A — ${t.workersNoTripsNoMetrics.length} worker KHÔNG CÓ artifact (không có trip ⇒ không compaction — ĐÚNG, không phải lỗi): ${t.workersNoTripsNoMetrics.join(', ')}`);
  }
  if (t.workersWithTripsMissingMetrics.length === 0) return 0;
  console.error(`FAIL-LOUD: ${t.workersWithTripsMissingMetrics.length} worker CÓ trip nhưng KHÔNG CÓ compaction-metrics.json (bộ đếm KHÔNG được giả định là 0): ${t.workersWithTripsMissingMetrics.join(', ')}`);
  return 1;
}

function main() {
  const { tag, manifest, out } = parseArgs(process.argv.slice(2));
  const report = buildReport(tag, manifest);
  warnMissingDigestCounters(report.totals);
  writeReport(report, out ? path.resolve(out) : HERE);
  process.exit(verdictOfTotals(report.totals));
}

try { main(); } catch (err) { console.error(`ERROR: ${err.message}`); process.exit(1); }
