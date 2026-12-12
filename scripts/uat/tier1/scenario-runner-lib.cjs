// SA4E-445 — Runner của ma trận scenario: dựng fixture tạm (os.tmpdir()),
// chạy scripts/uat-scorecard.mjs bằng spawnSync, so từng kỳ vọng, in bảng.
//
// ROOT CAUSE (D3): ma trận cũ chạy trên session SỐNG của repo (đã bị xoá) ⇒
// harness không tái lập được. Nay: fixture session trong workspace được COPY
// vào thư mục tạm ⇒ mọi lần chạy đều độc lập với `.pi/sessions` thật của repo
// và không ghi bẩn vào workspace.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO_ROOT, FIXTURE_ROOT, FIXTURE_NOCOORD_ROOT } = require('./repo-paths.cjs');

/** Đường dẫn scorecard tool ( tuyệt đối ⇒ chạy được từ mọi cwd). */
const SCORECARD = path.join(REPO_ROOT, 'scripts', 'uat-scorecard.mjs');

/** Lấy value theo đường dẫn dotted (vd `metrics.G1.d`). */
function getPath(obj, dotted) {
  let cur = obj;
  for (const key of dotted.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[key];
  }
  return cur;
}

/**
 * Chuẩn hoá 2 field VOLATILE ở mức TEXT (giữ nguyên định dạng byte còn lại):
 * - `generatedAt` — timestamp lúc đo (đổi mỗi lần chạy).
 * - `invariants.I1.source` — đường dẫn TUYỆT ĐỐI của file gates trên máy đang chạy.
 * Dùng để chứng minh golden BYTE-EXACT với output thật (ngoài 2 field này).
 */
function normalizeVolatileText(text) {
  let t = String(text).replace(/("generatedAt":\s*")[^"]*(")/, '$1<VOLATILE>$2');
  t = t.replace(/("source":\s*")[^"]*(")/, '$1<VOLATILE>$2');
  return t;
}

/** Bỏ field volatile (timestamp + path tuyệt đối) trước khi so golden. */
function stripVolatile(sc) {
  const clone = JSON.parse(JSON.stringify(sc));
  delete clone.generatedAt;
  if (clone.invariants && clone.invariants.I1) {
    delete clone.invariants.I1.source;
    delete clone.invariants.I1.gates;
  }
  if (clone.session && clone.session.deliveredReport) {
    delete clone.session.deliveredReport.deliveredAt;
  }
  return clone;
}

/** Key khác nhau đầu tiên giữa 2 object (deep). */
function firstDiffKey(a, b) {
  for (const k of Object.keys(a)) {
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return k;
  }
  return '<none>';
}

/** Đọc JSON; hỏng ⇒ null + cảnh báo (KHÔNG im lặng coi như "chưa có"). */
function readJsonSafe(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  try { return { ok: true, data: JSON.parse(text) }; }
  catch { console.error(`WARN: ${file} không parse được (JSON hỏng) — KHÔNG coi như "chưa có"`); return { ok: false, data: null }; }
}

/** Đọc file expected (thiếu ⇒ missing; hỏng ⇒ broken + WARN). */
function readExpected(file) {
  if (!fs.existsSync(file)) return { __state: 'missing' };
  const res = readJsonSafe(file);
  return res.ok ? res.data : { __state: 'broken' };
}

/** Copy đệ quy 1 cây thư mục (fixture workspace ⇒ copy tạm). */
function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

/** Context cho 1 scenario: fixture đã copy +o thư mục tạm + đường dẫn output. */
function makeCtx(tmpDir) {
  const fixtureRoot = path.join(tmpDir, 'fixture-session');
  const noCoordRoot = path.join(tmpDir, 'fixture-nocoord');
  copyTree(FIXTURE_ROOT, fixtureRoot);
  copyTree(FIXTURE_NOCOORD_ROOT, noCoordRoot);
  return {
    tmpDir, fixtureRoot, noCoordRoot,
    repoRoot: fixtureRoot,
    outPath: null,
    out(name) { this.outPath = path.join(tmpDir, name); return this.outPath; },
  };
}

/** Dựng đối tượng "actual" từ kết quả spawnSync + file scorecard (nếu có). */
function buildActual(res, outPath) {
  const actual = {
    exitCode: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    outPath,
    outFileCreated: fs.existsSync(outPath),
    bytesAfter: 0,
    scorecard: null,
    scorecardOk: false,
  };
  if (!actual.outFileCreated) return actual;
  actual.bytesAfter = fs.statSync(outPath).size;
  const parsed = readJsonSafe(outPath);
  actual.scorecard = parsed.data;
  actual.scorecardOk = parsed.ok;
  return actual;
}

/** Chạy 1 scenario (spawnSync, cwd = repo root). */
function runScenario(scenario, ctx) {
  scenario.setup(ctx);
  const args = scenario.args(ctx);
  const res = spawnSync(process.execPath, [SCORECARD, ...args], {
    cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  return buildActual(res, ctx.outPath);
}

module.exports = {
  SCORECARD, getPath, stripVolatile, normalizeVolatileText, firstDiffKey, readJsonSafe, readExpected,
  makeCtx, runScenario, copyTree,
};
