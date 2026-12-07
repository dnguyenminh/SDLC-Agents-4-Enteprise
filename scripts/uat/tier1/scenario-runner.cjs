// SA4E-445 — Runner ma trận scenario: dựng fixture tạm (os.tmpdir()), chạy
// scripts/uat-scorecard.mjs bằng spawnSync, so từng kỳ vọng, in bảng.
// Mọi file tạm được dọn sau MỖI scenario (kể cả khi fail).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeCtx, runScenario, readExpected, readJsonSafe } = require('./scenario-runner-lib.cjs');
const { compareScenario, compareGolden, buildExpected } = require('./scenario-compare.cjs');

/** Đọc golden (thiếu/hỏng ⇒ null + cảnh báo, KHÔNG im lặng). */
function readGolden(file) {
  if (!fs.existsSync(file)) { console.error(`WARN: golden fixture không tồn tại: ${file}`); return null; }
  const res = readJsonSafe(file);
  return res.ok ? res.data : null;
}

/**
 * Ghi golden fixture: copy NGUYÊN VĂN output của scorecard tool, chỉ thay đúng 1
 * chuỗi — đường dẫn TUYỆT ĐỐI của file gates (`invariants.I1.source`) ⇒ path
 * RELATIVE tới repo root. Nhờ thay bằng CHUỖI (không re-serialize) nên mọi byte
 * khác giữ nguyên định dạng của tool ⇒ golden BYTE-EXACT với output thật.
 * Field này vốn đã bị `stripVolatile()` bỏ khi so ⇒ không ảnh hưởng phép so.
 */
function writeGoldenFixture(goldenFile, scorecardFile, repoRoot) {
  const raw = fs.readFileSync(scorecardFile, 'utf8');
  const abs = JSON.parse(raw)?.invariants?.I1?.source;
  let out = raw;
  if (abs) {
    const rel = path.relative(repoRoot, abs).split(path.sep).join('/');
    out = raw.split(JSON.stringify(abs).slice(1, -1)).join(JSON.stringify(rel).slice(1, -1));
  }
  fs.writeFileSync(goldenFile, out, 'utf8');
}

/** Chạy + so 1 scenario. */
function runOne(scenario, opts, tmpDir, golden) {
  const ctx = makeCtx(tmpDir);
  const actual = runScenario(scenario, ctx);
  const expectedFile = path.join(opts.expectedDir, `${scenario.id}.json`);
  const expected = opts.writeFixtures
    ? buildExpected(scenario, actual, path.basename(opts.goldenFile))
    : readExpected(expectedFile);
  const goldenCmp = scenario.goldenCompare ? compareGolden(expected, actual, golden) : null;
  const problems = expected.__state
    ? [`expected fixture ${expected.__state}: ${expectedFile}`]
    : compareScenario(expected, actual, goldenCmp);
  if (opts.writeFixtures) {
    fs.mkdirSync(opts.expectedDir, { recursive: true });
    fs.writeFileSync(expectedFile, JSON.stringify(expected, null, 2) + '\n', 'utf8');
  }
  if (opts.writeGolden && scenario.goldenCompare && actual.outFileCreated) {
    writeGoldenFixture(opts.goldenFile, actual.outPath, ctx.repoRoot);
  }
  return { scenario, actual, expected, problems, goldenCmp, ok: problems.length === 0 };
}

/** Chạy toàn bộ ma trận. */
function runAll(scenarios, opts, tmpDir) {
  const golden = readGolden(opts.goldenFile);
  const rows = [];
  let passed = 0;
  let failed = 0;
  for (const scenario of scenarios) {
    const row = runOne(scenario, opts, tmpDir, golden);
    rows.push(row);
    if (row.ok) passed++; else failed++;
  }
  return { passed, failed, rows };
}

/** Entry: tạo thư mục tạm, chạy ma trận, dọn thư mục tạm (kể cả khi fail). */
function runMatrix(scenarios, opts) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-tier1-'));
  try {
    return runAll(scenarios, opts, tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

module.exports = { runMatrix };
