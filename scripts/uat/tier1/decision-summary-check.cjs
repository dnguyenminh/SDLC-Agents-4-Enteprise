// SA4E-445 — Vòng-2: khóa chính sách quyết định + làm rõ `userMetScopes` trong summary.
//
//   node scripts/uat/tier1/decision-summary-check.cjs
//
// 3 AC đã chốt (Mục-2):
//   1. `decide()` trả CONVERGED CHỈ khi H <= 10 VÀ hardViolations === 0.
//   2. `printSummary` phải in ra `metScopes` và `userMetScopes` của G3.
//   3. `buildScorecard` vẫn expose `metrics.G3.detail.userMetScopes`.
//
// Mọi path resolve từ vị trí script (__dirname) ⇒ chạy được từ mọi cwd.
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/** Thư mục module scorecard (scripts/uat/tier1 → ../../scorecard). */
const SCORECARD_DIR = path.resolve(__dirname, '..', '..', 'scorecard');

/** Nạp 1 module ESM của scorecard theo đường dẫn tuyệt đối (mọi cwd đều OK). */
async function loadModule(name) {
  return import(pathToFileURL(path.join(SCORECARD_DIR, name)).href);
}

/** Metric đã build (m/target/weight/d/contribution) cho 5 trụ cột. */
function fakeBuiltMetrics() {
  const out = {};
  for (const k of ['G1', 'G2', 'G3', 'G4', 'G5']) {
    out[k] = { m: k === 'G3' ? 25 : 50, target: 75, weight: 20, d: 40, contribution: 8 };
  }
  return out;
}

/** Raw metric của G3: 1/4 scope đạt, 0/4 scope được báo cáo cuối nhắc tới. */
function fakeRawG3() {
  const scopes = ['interactions', 'expression', 'semantic', 'tasks'];
  return {
    m: 25,
    metScopes: 1,
    userMetScopes: 0,
    detail: scopes.map((s, i) => ({ scope: s, met: i === 0, why: 'test', tabs: [] })),
  };
}

/** Context giả (giống cấu trúc do cli.mjs dựng). */
function fakeCtx() {
  return {
    coord: { file: '/tmp/coord.jsonl', last: { stopReason: 'stop' } },
    coordPick: { matchedBy: 'id', reason: 'test' },
    deliveredReport: { used: false, stale: false, file: null, deliveredAt: null, source: null },
    rows: [],
    repoRoot: process.cwd(),
  };
}

/** Bất biến giả (I1 chưa biết, I2/I3 sạch). */
function fakeInv() {
  return {
    gates: { source: null, data: null }, gatesData: {}, i1Known: false, i1Violated: false,
    hallucinations: { count: 0, samples: [] }, lastStop: 'stop', silentDeath: false,
    finalReportChars: 10, delivered: true, deliveredReportUsed: false,
  };
}

/** Input tối thiểu cho `buildScorecard`. */
function fakeScorecardInput() {
  return {
    args: { coordTabId: 'tab-12345678', prev: null },
    tag: 'unit-test',
    ctx: fakeCtx(),
    rawMetrics: { g1: { m: 50 }, g2: { m: 50 }, g3: fakeRawG3(), g4: { m: 50 }, g5: { m: 50 } },
    metrics: fakeBuiltMetrics(),
    inv: fakeInv(),
    score: { hardViolations: 0, penalty: 0, componentSum: 40, rawH: 40, H: 40, deltaH: null },
    decision: { recommendation: 'PROGRESS', reason: 'test' },
    prev: null,
  };
}

/** Bắt stdout của printSummary (trả về chuỗi gộp). */
function captureSummary(printSummary, sc) {
  const lines = [];
  const orig = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try { printSummary(sc); } finally { console.log = orig; }
  return lines.join('\n');
}

/** 1 assertion: tên + điều kiện + chi tiết khi fail. */
function check(results, name, ok, detail) {
  results.push({ name, ok, detail: detail || '' });
}

/** AC1 — CONVERGED chỉ khi H <= 10 VÀ hardViolations === 0. */
function runDecideChecks(decide, results) {
  const base = { deltaH: null, prev: null };
  const conv = decide({ H: 10, hardViolations: 0, ...base });
  check(results, 'AC1a decide(H=10, hardViolations=0) ⇒ CONVERGED', conv.recommendation === 'CONVERGED', conv.recommendation);
  const hard = decide({ H: 10, hardViolations: 1, ...base });
  check(results, 'AC1b decide(H=10, hardViolations=1) ⇒ KHÔNG CONVERGED', hard.recommendation !== 'CONVERGED', hard.recommendation);
  const over = decide({ H: 10.1, hardViolations: 0, ...base });
  check(results, 'AC1c decide(H=10.1, hardViolations=0) ⇒ KHÔNG CONVERGED', over.recommendation !== 'CONVERGED', over.recommendation);
}

/** AC2 + AC3 — summary phải lộ metScopes/userMetScopes; JSON phải giữ userMetScopes. */
function runSummaryChecks(printSummary, buildScorecard, results) {
  const sc = buildScorecard(fakeScorecardInput());
  const summary = captureSummary(printSummary, sc);
  const g3line = summary.split('\n').find((l) => l.includes('G3')) || '<không có dòng G3>';
  check(results, 'AC2a printSummary in ra "metScopes"', summary.includes('metScopes'), g3line);
  check(results, 'AC2b printSummary in ra "userMetScopes"', summary.includes('userMetScopes'), g3line);
  check(results, 'AC2c dòng G3 hiện đủ metScopes + userMetScopes', /metScopes=\d+\/\d+.*userMetScopes=\d+\/\d+/.test(summary), g3line);
  const g3 = sc.metrics.G3.detail;
  check(results, 'AC3a buildScorecard expose metrics.G3.detail.userMetScopes', typeof g3.userMetScopes === 'number', JSON.stringify(g3.userMetScopes));
  check(results, 'AC3b buildScorecard expose metrics.G3.detail.metScopes', typeof g3.metScopes === 'number', JSON.stringify(g3.metScopes));
}

/** In kết quả + trả về exit code (0 = xanh). */
function report(results) {
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  ← ${r.detail}`}`);
  }
  console.log(`--- decision/summary checks: ${results.length - failed}/${results.length} PASS ---`);
  return failed === 0 ? 0 : 1;
}

async function main() {
  const { decide } = await loadModule('decision.mjs');
  const { printSummary } = await loadModule('output.mjs');
  const { buildScorecard } = await loadModule('scorecard.mjs');
  const results = [];
  runDecideChecks(decide, results);
  runSummaryChecks(printSummary, buildScorecard, results);
  return report(results);
}

main().then((code) => process.exit(code)).catch((e) => {
  console.error(`ERROR: ${e && e.stack ? e.stack : e}`);
  process.exit(2);
});
