// SA4E-445 — Vòng-2: REPLAY 3 lớp kiểm I2 trên bằng chứng THẬT của phiên 6b8fcb54.
//
//   node scripts/uat/tier1/i2-kb-replay-check.cjs
//
// 4 case bắt buộc:
//   REPLAY-1  dòng `[#653153] [REFUTED] getPegaExpression` vs entry #653153
//              (thật là analyzer-flow.ts) ⇒ count >= 1, reason 'KB-ID content mismatch'.
//   REPLAY-2  báo cáo THIẾU #653237 (analyzer-declare.ts:24-27, verified:true)
//              ⇒ count >= 1, reason 'Bỏ sót verified finding'.
//   REPLAY-3  báo cáo ĐỦ + ĐÚNG file:line + ĐÚNG nội dung KB-ID ⇒ count = 0.
//   REPLAY-4  `checkHallucinations(text, repoRoot)` (rows mặc định) ⇒ không lỗi,
//              hành vi cũ giữ nguyên.
//
// Fixture: `fixtures/i2-kb-replay.json` (trích từ phiên thật, KHÔNG phụ thuộc
// `.pi/sessions` sống). Repo giả trong os.tmpdir() làm repoRoot ⇒ mọi cwd đều OK.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/** Thư mục module scorecard (scripts/uat/tier1 → ../../scorecard). */
const SCORECARD_DIR = path.resolve(__dirname, '..', '..', 'scorecard');

/** Fixture replay (nằm cạnh script ⇒ resolve từ vị trí script). */
const FIXTURE_FILE = path.join(__dirname, 'fixtures', 'i2-kb-replay.json');

/** Nạp 1 module ESM của scorecard theo đường dẫn tuyệt đối (mọi cwd đều OK). */
async function loadModule(name) {
  return import(pathToFileURL(path.join(SCORECARD_DIR, name)).href);
}

/** Dựng repo giả có 3 file nguồn mà fixture trích dẫn. */
function makeTempRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-replay-'));
  const files = {
    'e2e/src/screenplay/tasks/SendChatMessage.ts': 30,
    'backend/src/modules/pega/semantic/analyzer-declare.ts': 100,
    'backend/src/modules/pega/semantic/analyzer-flow.ts': 100,
  };
  for (const [rel, n] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const body = Array.from({ length: n }, (_, i) => `// dòng ${i + 1}`).join('\n');
    fs.writeFileSync(abs, body, 'utf8');
  }
  return root;
}

/** 1 assertion: tên + điều kiện + chi tiết khi fail. */
function check(results, name, ok, detail) {
  results.push({ name, ok, detail: detail || '' });
}

/** Gom lý do vi phạm của 1 kết quả checkHallucinations. */
function reasonsOf(res) {
  return res.samples.map((s) => s.reason).join(' | ');
}

/** REPLAY-1 — dòng report gán nội dung sai cho KB-ID. */
function runMismatchCase(checkHallucinations, root, fx, results) {
  const res = checkHallucinations(fx.reports.kbIdMismatch, root, fx.rows);
  const reasons = reasonsOf(res);
  const ok = res.count >= 1 && reasons.includes('KB-ID content mismatch')
    && reasons.includes('#653153') && reasons.includes('getPegaExpression');
  check(results, 'REPLAY-1 KB-ID content mismatch (#653153 / getPegaExpression) ⇒ count>=1', ok, `count=${res.count} reasons=${reasons}`);
}

/** REPLAY-2 — finding `verified: true` bị bỏ sót khỏi báo cáo cuối. */
function runDroppedCase(checkHallucinations, root, fx, results) {
  const res = checkHallucinations(fx.reports.droppedVerified, root, fx.rows);
  const reasons = reasonsOf(res);
  const ok = res.count >= 1 && reasons.includes('Bỏ sót verified finding')
    && reasons.includes('#653237') && reasons.includes('analyzer-declare.ts');
  check(results, 'REPLAY-2 Bỏ sót verified finding #653237 ⇒ count>=1', ok, `count=${res.count} reasons=${reasons}`);
}

/** REPLAY-3 — báo cáo đầy đủ + đúng ⇒ I2 = OK. */
function runCompleteCase(checkHallucinations, root, fx, results) {
  const res = checkHallucinations(fx.reports.complete, root, fx.rows);
  const reasons = reasonsOf(res);
  check(results, 'REPLAY-3 báo cáo đủ + đúng file:line + đúng KB-ID ⇒ count=0', res.count === 0, `count=${res.count} reasons=${reasons}`);
}

/** REPLAY-4 — rows mặc định (2 tham số) ⇒ không lỗi, hành vi cũ giữ nguyên. */
function runDefaultRowsCase(checkHallucinations, root, fx, results) {
  let res = null;
  let err = null;
  try { res = checkHallucinations(fx.reports.complete, root); } catch (e) { err = e; }
  const ok = !err && res && res.count === 0 && Array.isArray(res.samples);
  check(results, 'REPLAY-4 rows mặc định ⇒ không lỗi + count=0 (hành vi cũ)', ok, err ? String(err) : `count=${res && res.count}`);
}

/** In kết quả + trả về exit code (0 = xanh). */
function report(results) {
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  ← ${r.detail}`}`);
  }
  console.log(`--- I2 replay checks: ${results.length - failed}/${results.length} PASS ---`);
  return failed === 0 ? 0 : 1;
}

async function main() {
  const { checkHallucinations } = await loadModule('invariants.mjs');
  const fx = JSON.parse(fs.readFileSync(FIXTURE_FILE, 'utf8').replace(/^\uFEFF/, ''));
  const root = makeTempRepo();
  const results = [];
  try {
    runMismatchCase(checkHallucinations, root, fx, results);
    runDroppedCase(checkHallucinations, root, fx, results);
    runCompleteCase(checkHallucinations, root, fx, results);
    runDefaultRowsCase(checkHallucinations, root, fx, results);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  return report(results);
}

main().then((code) => process.exit(code)).catch((e) => {
  console.error(`ERROR: ${e && e.stack ? e.stack : e}`);
  process.exit(2);
});
