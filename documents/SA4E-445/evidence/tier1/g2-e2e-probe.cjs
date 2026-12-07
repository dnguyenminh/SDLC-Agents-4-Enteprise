// SA4E-445 — Kiểm chứng END-TO-END bộ đo G2 qua CLI thật (`uat-scorecard.mjs`).
// Chạy: node documents/SA4E-445/evidence/tier1/g2-e2e-probe.cjs
//
// MỤC ĐÍCH: unit test (g2-measurement-check) chỉ chứng minh hàm `citesGolden`.
// Probe này chạy TOÀN BỘ pipeline thật (load session → rows → computeG2/G3 →
// scorecard JSON) trên 1 session TỔNG HỢP tái hiện đúng ca r2:
//
//   KỊCH BẢN A (r2-like): 1 worker `interactions` có `FINDINGS: 0` + inventory.
//        ⇒ KHÔNG được tính là "claimed" (false-positive của r2) ⇒ G2 m = 0.
//   KỊCH BẢN B (r2 + claim thật): thêm worker `expression` có claim thật
//        `ExprOperators.ts:71` + verified ⇒ G2 claimed=1 survived=1 m=100.
//
// Session tổng hợp nằm ở thư mục tạm (xoá sau khi chạy); scorecard JSON kết
// quả được materialize trong workspace (evidence/tier1/g2-e2e-probe/).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const F = require('../../../../scripts/uat/tier1/g2-measurement-fixtures.cjs');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const CLI = path.join(REPO, 'scripts', 'uat-scorecard.mjs');
const EVIDENCE_DIR = path.join(__dirname, 'g2-e2e-probe');
const PROBE_ROOT = path.join(os.tmpdir(), 'opencode', 'sa4e445-g2-probe');
const COORD = 'probe-coord-0001';
const GATES = path.join(REPO, 'documents', 'SA4E-445', 'scorecards', 'gates-latest.json');

const CLAIM_REPORT = 'FINDINGS: 1\n- backend/src/modules/pega/expression/ExprOperators.ts:71 — MODULO-by-zero throws PegExpressionError';
const WORKERS = [
  { tabId: 'w-int-00000001', scope: 'e2e/src/screenplay/interactions', report: F.ZERO_FINDINGS_REPORT, declaredCount: 0, verified: false },
  { tabId: 'w-expr-0000002', scope: 'backend/src/modules/pega/expression', report: CLAIM_REPORT, declaredCount: 1, verified: true },
];

/** Ghi index worker (entry: scope, declaredCount, verified). */
function writeIndex(sess, workers) {
  const entries = workers.map((w, i) => ({
    workerTabId: w.tabId, createdAt: `2026-12-05T00:0${i}:00.000Z`, scope: w.scope,
    declaredCount: w.declaredCount, verified: w.verified, error: null, systemCheck: '',
  }));
  fs.writeFileSync(path.join(sess, 'worker-findings-index.json'), JSON.stringify({ entries }, null, 2), 'utf8');
}

/** Ghi report + brief của từng worker (tên file kết thúc bằng `-<tab8>.md`). */
function writeWorkerFiles(sess, workers) {
  for (const w of workers) {
    const t8 = w.tabId.slice(0, 8);
    fs.writeFileSync(path.join(sess, 'findings', `${w.tabId}-${t8}.md`), w.report, 'utf8');
    fs.writeFileSync(path.join(sess, 'tasks', `${w.tabId}-${t8}.md`), `Scope: ${w.scope}\n`, 'utf8');
  }
}

/** Ghi transcript coordinator (format CŨ: có `callerTabId`) + artifact delivered-report. */
function writeCoordinator(root, sess, reportText) {
  const recs = [
    { type: 'session', callerTabId: COORD },
    { type: 'message', timestamp: '2026-12-05T00:00:00.000Z', message: { role: 'user', content: [{ type: 'text', text: 'review 4 scope' }] } },
    { type: 'message', timestamp: '2026-12-05T00:10:00.000Z', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: reportText }] } },
  ];
  fs.writeFileSync(path.join(root, '.pi', 'sessions', `${COORD}.jsonl`), recs.map((r) => JSON.stringify(r)).join('\n'), 'utf8');
  fs.writeFileSync(path.join(sess, 'delivered-report.json'), JSON.stringify({
    deliveredAt: '2026-12-05T00:10:00.000Z', source: 'fallback-coordinator-report', report: reportText,
  }), 'utf8');
}

function writeSession(root, workers, reportText) {
  const sess = path.join(root, '.pi', 'sessions', COORD);
  fs.mkdirSync(path.join(sess, 'findings'), { recursive: true });
  fs.mkdirSync(path.join(sess, 'tasks'), { recursive: true });
  writeIndex(sess, workers);
  writeWorkerFiles(sess, workers);
  writeCoordinator(root, sess, reportText);
}

function runCli(root, tag, outFile) {
  execFileSync(process.execPath, [CLI, COORD, '--repo-root', root, '--out', outFile, '--tag', tag, '--gates', GATES, '--quiet'], { cwd: REPO, stdio: 'pipe' });
  return JSON.parse(fs.readFileSync(outFile, 'utf8'));
}

function check(results, name, ok, detail) {
  results.push({ name, ok, detail: detail || '' });
}

function scenarioA(results) {
  const root = path.join(PROBE_ROOT, 'A');
  const out = path.join(EVIDENCE_DIR, 'scenario-a-r2-like.json');
  writeSession(root, [WORKERS[0]], 'Đã review scope interactions — không phát hiện lỗi.');
  const sc = runCli(root, 'probe-a', out);
  const g2 = sc.metrics.G2;
  const d = g2.detail;
  check(results, 'A1 report FINDINGS: 0 KHÔNG bị tính là claimed scope', d.claimedScopes === 0, JSON.stringify(d.detail));
  check(results, 'A2 G2 = 0 (không có false positive)', g2.m === 0, `m=${g2.m}`);
  check(results, 'A3 falseRejections = 0', d.falseRejections === 0, `n=${d.falseRejections}`);
  check(results, 'A4 scorecard H đã tính (pipeline chạy tới cuối)', typeof sc.H === 'number', `H=${sc.H}`);
}

function scenarioB(results) {
  const root = path.join(PROBE_ROOT, 'B');
  const out = path.join(EVIDENCE_DIR, 'scenario-b-real-claim.json');
  const report = 'Đã review: worker `expression` xác nhận lỗi MODULO-by-zero trong ExprOperators.ts:71.';
  writeSession(root, WORKERS, report);
  const sc = runCli(root, 'probe-b', out);
  const g2 = sc.metrics.G2;
  const d = g2.detail;
  check(results, 'B1 claim thật được tính là claimed scope', d.claimedScopes === 1, JSON.stringify(d.detail));
  check(results, 'B2 claim đã qua host check (survived)', d.survivedScopes === 1, JSON.stringify(d.detail));
  check(results, 'B3 G2 = 100 (precision tuyệt đối)', g2.m === 100, `m=${g2.m}`);
  check(results, 'B4 falseRejections = 0', d.falseRejections === 0, `n=${d.falseRejections}`);
  check(results, 'B5 I2 không vi phạm (verified finding có trong báo cáo)', sc.invariants.I2.status === 'OK', JSON.stringify(sc.invariants.I2.detail));
}

function main() {
  fs.rmSync(PROBE_ROOT, { recursive: true, force: true });
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const results = [];
  try {
    scenarioA(results);
    scenarioB(results);
  } finally {
    fs.rmSync(PROBE_ROOT, { recursive: true, force: true });
  }
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  ← ${r.detail}`}`);
  }
  console.log(`--- g2 end-to-end probe: ${results.length - failed}/${results.length} PASS ---`);
  console.log(`evidence: ${path.relative(REPO, EVIDENCE_DIR)}/`);
  return failed === 0 ? 0 : 1;
}

process.exit(main());
