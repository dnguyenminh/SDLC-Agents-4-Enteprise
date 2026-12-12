// SA4E-445 — Vòng 6.2 (bổ sung #2) — the SELF-CHECK của công cụ đo (READ-ONLY).
//
// 3 PHẦN:
//   (1) FIXTURE SẠCH — workspace tạm (KHÔNG phải `scripts/**`, KHÔNG phải `.pi/` thật):
//         A = evidence(trip) + artifact(trips:1) + event context-compaction + block digest
//             ⇒ tripsSource=artifact · artifacts=OK · 1:1 OK
//         B = không có gì ⇒ trips=0 · artifacts='N/A (0 trip)' (KHÔNG phải lỗi)
//         C = event context-compaction LẺ (start, không end) ⇒ note 'CÓ event lẻ (start≠end)'
//         ⇒ exit 0 (KHÔNG FAIL-LOUD)
//   (2) FIXTURE BẨN — worker D = evidence(trip) mà KHÔNG có artifact ⇒ exit 1 + FAIL-LOUD
//         (bộ đếm KHÔNG được giả định là 0).
//   (3) ĐỐI CHIẾU DỮ LIỆU THẬT của r9 — worker nào có record
//       `Batch Checkpoint: Token Headroom` trong `evidence-store.json` PHẢI ở nhóm
//       "có trip"; worker không có ⇒ nhóm "0 trip". (Đếm trực tiếp trên `.pi/` thật.)
//
// CLI: node documents/SA4E-445/evidence/tier1/round62-measurement-selfcheck.mjs [--tag <tag>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFixture, runTool, tempRoot, WORKERS } from './round62-measurement-fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../..');
const TRIP_TITLE = 'Batch Checkpoint: Token Headroom';

/** The rows of ONE run (the worker letter + the verdict columns). */
function rowsOf(run, workers) {
  return (run.report?.workers ?? []).map((w) => ({
    worker: Object.entries(workers).find(([, id]) => id === w.tabId)?.[0],
    trips: w.trips, tripsSource: w.tripsSource, artifacts: w.artifactStatus,
    verdict: w.verdict, verdictBlocks: w.verdictBlocks,
    eventsStarted: w.eventsStarted, eventsEnded: w.eventsEnded,
    notes: w.notes,
  }));
}

/** The groups of ONE run (the FAIL-LOUD split + the 2 flags). */
function groupsOf(run) {
  const t = run.report?.totals ?? {};
  return {
    withTripsMissingMetrics: t.workersWithTripsMissingMetrics ?? [],
    noTripsNoMetrics: t.workersNoTripsNoMetrics ?? [],
    metricsComplete: t.metricsComplete ?? null,
    allWorkersHaveMetrics: t.allWorkersHaveMetrics ?? null,
  };
}

/** Build ONE fixture + chạy công cụ đo lên nó (the REAL tool). */
function runFixture(root, dir, spec, tabs) {
  const { manifest } = buildFixture(path.join(root, dir), spec);
  const run = runTool(manifest, path.join(root, `out-${dir}`));
  return { exitCode: run.code, stderr: run.stderr.trim(), groups: groupsOf(run), rows: rowsOf(run, tabs) };
}

/** PHẦN 1 — fixture sạch (A + B + C) ⇒ exit 0, không FAIL-LOUD. */
function cleanCheck(root) {
  const spec = {
    tag: 'fixture-selfcheck-clean',
    workers: [
      { tabId: WORKERS.A, sec: 10, evidence: true, metrics: true, event: true, digest: true },
      { tabId: WORKERS.B, sec: 20 },
      { tabId: WORKERS.C, sec: 30, oddEvent: true },
    ],
  };
  return runFixture(root, 'clean', spec, { A: WORKERS.A, B: WORKERS.B, C: WORKERS.C });
}

/** PHẦN 2 — fixture bẩn (D = trip mà thiếu artifact) ⇒ exit 1 + FAIL-LOUD. */
function dirtyCheck(root) {
  const spec = {
    tag: 'fixture-selfcheck-dirty',
    workers: [{ tabId: WORKERS.D, sec: 10, evidence: true }],
  };
  return runFixture(root, 'dirty', spec, { D: WORKERS.D });
}

/** PHẦN 3 — đối chiếu dữ liệu THẬT của r9 (đọc trực tiếp `.pi/`). */
function r9Check(tag) {
  const manifestFile = path.join(REPO, 'documents', 'SA4E-445', 'scorecards', `e2e-${tag}.entry.json`);
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const root = manifest.workspaceRoot ?? REPO;
  const withMarker = [];
  const withoutMarker = [];
  for (const tabId of manifest.workerTabIds ?? []) {
    const file = path.join(root, '.pi', 'sessions', tabId, 'evidence-store.json');
    const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    const records = Array.isArray(data?.records) ? data.records : [];
    const hit = records.some((r) => String(r?.title ?? '').includes(TRIP_TITLE));
    (hit ? withMarker : withoutMarker).push(tabId.slice(0, 8));
  }
  return { tag, withMarker, withoutMarker, markerCount: withMarker.length, workerCount: (manifest.workerTabIds ?? []).length };
}

function main() {
  const tag = process.argv.includes('--tag')
    ? process.argv[process.argv.indexOf('--tag') + 1] : 'preuat-qwen16k-r9';
  const root = fs.mkdtempSync(path.join(tempRoot(), 'sa4e445-r62-selfcheck-'));
  try {
    const clean = cleanCheck(root);
    const dirty = dirtyCheck(root);
    const real = r9Check(tag);
    console.log('=== (1) FIXTURE SẠCH (A + B + C) ===');
    console.log(JSON.stringify(clean, null, 2));
    console.log('=== (2) FIXTURE BẨN (D = trip, thiếu artifact) ===');
    console.log(JSON.stringify(dirty, null, 2));
    console.log('=== (3) ĐỐI CHIẾU DỮ LIỆU THẬT (r9) ===');
    console.log(JSON.stringify(real, null, 2));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main();
