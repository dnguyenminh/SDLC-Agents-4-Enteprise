// SA4E-445 — Ma trận 13 scenario của scorecard tool (Vòng-0) — bằng chứng tái lập được.
//
// ROOT CAUSE (D3): ma trận cũ dựng trên session SỐNG của repo (đã bị xoá khỏi đĩa)
// ⇒ 7/10 scenario FAIL ⇒ harness không tái lập được. Nay MỌI scenario chạy trên
// FIXTURE session trong workspace (`fixtures/session/**`) qua cờ `--repo-root`
// ⇒ 0 phụ thuộc dữ liệu sống, 0 ghi bẩn vào `.pi/sessions` thật của repo.
//
// Kỳ vọng CỤ THỂ nằm trong fixtures/expected/<id>.json (workspace, KHÔNG ở temp).
const fs = require('node:fs');
const path = require('node:path');
const { REPO_ROOT } = require('./repo-paths.cjs');
const { COORD_TAB, NO_COORD_TAB, COORD_TRANSCRIPT, FRESH_DELIVERED_AT, STALE_DELIVERED_AT } = require('./fixture-constants.cjs');

/** Baseline (r0) — dùng cho scenario --prev (file đã chốt, CHỈ ĐỌC). */
const BASELINE_ABS = path.join(REPO_ROOT, 'documents', 'SA4E-445', 'scorecards', 'scorecard-r0-baseline.json');

/** Field scorecard được so ở mọi scenario có sinh scorecard. */
const FIELD_PATHS = [
  'metrics.G1.d', 'metrics.G2.d', 'metrics.G3.d', 'metrics.G4.d', 'metrics.G5.d',
  'componentSum', 'penalty', 'rawH', 'H', 'deltaH', 'recommendation',
  'invariants.I1.status', 'invariants.I2.status', 'invariants.I3.status',
  'session.workerTabs', 'session.workerTranscripts',
];

/** Ghi 1 file tạm trong thư mục tạm của hệ đối tượng (os.tmpdir()). */
function writeTemp(ctx, name, content, withBom) {
  const p = path.join(ctx.tmpDir, name);
  fs.writeFileSync(p, withBom ? `\uFEFF${content}` : content, 'utf8');
  return p;
}

/** Ghi artifact `delivered-report.json` vào fixture (copy tạm) — contract Lane B. */
function writeDeliveredReport(ctx, deliveredAt, report) {
  const dir = path.join(ctx.repoRoot, '.pi', 'sessions', COORD_TAB);
  fs.mkdirSync(dir, { recursive: true });
  const payload = { deliveredAt, source: 'fallback-coordinator-report', report };
  fs.writeFileSync(path.join(dir, 'delivered-report.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
}

/** Text báo cáo của coordinator trong fixture (đọc từ JSONL ⇒ không lệch với fixture). */
function fixtureReportText(ctx) {
  const file = path.join(ctx.repoRoot, '.pi', 'sessions', COORD_TRANSCRIPT);
  const recs = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));
  const msgs = recs.filter((r) => r.type === 'message');
  const assistants = msgs.filter((m) => m.message?.role === 'assistant');
  const last = assistants[assistants.length - 1];
  return (last?.message?.content ?? []).map((b) => b.text ?? '').join('');
}

/** Args chung: chạy trên fixture + gates fixture (KHÔNG phụ thuộc gates thật của repo). */
function fixtureArgs(ctx, name, extra, gates) {
  const gateArg = gates || 'gates-latest.json';
  return [COORD_TAB, '--repo-root', ctx.repoRoot, '--gates', gateArg, ...(extra || []), '--out', ctx.out(name), '--quiet'];
}

const SCENARIOS = [
  {
    id: 'S1',
    name: 'golden (fixture trong workspace)',
    setup: () => {},
    args: (ctx) => fixtureArgs(ctx, 'S1.json', ['--tag', 'golden']),
    stderrMode: 'empty', stderrContains: [], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: ['prevFile'],
    goldenCompare: true, outFileCreated: true,
  },
  {
    id: 'S2',
    name: '--prev <baseline r0 đã chốt>',
    setup: () => {},
    args: (ctx) => fixtureArgs(ctx, 'S2.json', ['--prev', BASELINE_ABS]),
    stderrMode: 'empty', stderrContains: [], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: ['prevFile'],
    goldenCompare: false, outFileCreated: true,
  },
  {
    id: 'S3',
    name: '--gates <file CÓ BOM>',
    setup: (ctx) => { ctx.gates = writeTemp(ctx, 'bom-gates.json', '{"tscErrors":0,"testFailed":0}', true); },
    args: (ctx) => fixtureArgs(ctx, 'S3.json', [], ctx.gates),
    stderrMode: 'empty', stderrContains: [], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: [],
    goldenCompare: false, outFileCreated: true,
  },
  {
    id: 'S4',
    name: '--gates <file JSON HỎNG>',
    setup: (ctx) => { ctx.gates = writeTemp(ctx, 'broken-gates.json', '{ this is not json', false); },
    args: (ctx) => fixtureArgs(ctx, 'S4.json', [], ctx.gates),
    stderrMode: 'warn1', stderrContains: ['WARN:'], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: [],
    goldenCompare: false, outFileCreated: true,
  },
  {
    id: 'S5',
    name: '--gates <file KHÔNG TỒN TẠI>',
    setup: (ctx) => { ctx.gates = path.join(ctx.tmpDir, 'missing-gates.json'); },
    args: (ctx) => fixtureArgs(ctx, 'S5.json', [], ctx.gates),
    stderrMode: 'empty', stderrContains: [], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: [],
    goldenCompare: false, outFileCreated: true,
  },
  {
    id: 'S6',
    name: 'tab sai',
    setup: () => {},
    args: (ctx) => ['not-a-real-tab-0000', '--repo-root', ctx.repoRoot, '--out', ctx.out('S6.json'), '--quiet'],
    stderrMode: 'error1', stderrContains: ['ERROR: Không thấy session dir'], stdoutContains: [],
    fieldPaths: [], basenamePaths: [],
    goldenCompare: false, outFileCreated: false,
  },
  {
    id: 'S7',
    name: '--prev <file HỎNG>',
    setup: (ctx) => { ctx.prev = writeTemp(ctx, 'broken-prev.json', '{ broken', false); },
    args: (ctx) => fixtureArgs(ctx, 'S7.json', ['--prev', ctx.prev]),
    stderrMode: 'warn1', stderrContains: ['WARN:'], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: [],
    goldenCompare: false, outFileCreated: true,
  },
  {
    id: 'S8',
    name: 'không --quiet (có summary)',
    setup: () => {},
    args: (ctx) => [COORD_TAB, '--repo-root', ctx.repoRoot, '--gates', 'gates-latest.json', '--tag', 'summary', '--out', ctx.out('S8.json')],
    stderrMode: 'empty', stderrContains: [], stdoutContains: ['SA4E-445 SCORECARD', 'Khuyến nghị:', 'Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: [],
    goldenCompare: false, outFileCreated: true,
  },
  {
    id: 'S9',
    name: 'unknown arg',
    setup: () => {},
    args: (ctx) => fixtureArgs(ctx, 'S9.json', ['--bogus-flag']),
    stderrMode: 'error1', stderrContains: ['ERROR: Unknown argument: --bogus-flag'], stdoutContains: [],
    fieldPaths: [], basenamePaths: [],
    goldenCompare: false, outFileCreated: false,
  },
  {
    id: 'S10',
    name: 'thiếu coordTabId',
    setup: () => {},
    args: (ctx) => ['--quiet', '--out', ctx.out('S10.json')],
    stderrMode: 'error1', stderrContains: ['ERROR: Usage: node scripts/uat-scorecard.mjs'], stdoutContains: [],
    fieldPaths: [], basenamePaths: [],
    goldenCompare: false, outFileCreated: false,
  },
  {
    id: 'S11',
    name: 'coordinator KHÔNG xác định được ⇒ fail-loud',
    setup: () => {},
    args: (ctx) => [NO_COORD_TAB, '--repo-root', ctx.noCoordRoot, '--out', ctx.out('S11.json'), '--quiet'],
    stderrMode: 'error1', stderrContains: [`ERROR: Không xác định được transcript coordinator cho tab ${NO_COORD_TAB}`], stdoutContains: [],
    fieldPaths: [], basenamePaths: [],
    goldenCompare: false, outFileCreated: false,
  },
  {
    id: 'S12',
    name: 'delivered-report.json MỚI ⇒ G1=100, I3=OK',
    setup: (ctx) => { writeDeliveredReport(ctx, FRESH_DELIVERED_AT, fixtureReportText(ctx)); },
    args: (ctx) => fixtureArgs(ctx, 'S12.json', ['--tag', 'artifact-fresh']),
    stderrMode: 'empty', stderrContains: [], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: [],
    goldenCompare: false, outFileCreated: true,
  },
  {
    id: 'S13',
    name: 'delivered-report.json CŨ (stale) ⇒ I3=VIOLATED',
    setup: (ctx) => { writeDeliveredReport(ctx, STALE_DELIVERED_AT, fixtureReportText(ctx)); },
    args: (ctx) => fixtureArgs(ctx, 'S13.json', ['--tag', 'artifact-stale']),
    stderrMode: 'empty', stderrContains: [], stdoutContains: ['Wrote '],
    fieldPaths: FIELD_PATHS, basenamePaths: [],
    goldenCompare: false, outFileCreated: true,
  },
];

module.exports = { SCENARIOS, COORD_TAB, NO_COORD_TAB, BASELINE_ABS, FIELD_PATHS };
