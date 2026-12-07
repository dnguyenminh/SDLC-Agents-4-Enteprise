// SA4E-445 — Chứng minh golden fixture BYTE-EXACT với output thật của scorecard tool.
//
//   node scripts/uat/tier1/golden-byte-check.cjs
//
// Chạy S1 trên fixture (bản copy trong os.tmpdir()) rồi so BYTE với
// `fixtures/scorecard-golden-fixture.json` sau khi chuẩn hoá đúng 2 field VOLATILE:
//   1. `generatedAt`        — timestamp lúc đo (đổi mỗi lần chạy).
//   2. `invariants.I1.source` — đường dẫn TUYỆT ĐỐI của file gates trên máy đang chạy.
//
// Mọi byte KHÁC phải giống tuyệt đối ⇒ định dạng, thứ tự key, số thập phân và
// cả các field mới đều bị khoá lại bằng bằng chứng chạy được (không phải lời hứa).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { FIXTURE_ROOT, GOLDEN_FIXTURE_FILE } = require('./repo-paths.cjs');
const { COORD_TAB } = require('./fixture-constants.cjs');
const { SCORECARD, copyTree, normalizeVolatileText } = require('./scenario-runner-lib.cjs');

/** Chạy S1 trên bản copy tạm của fixture; trả về đường dẫn output + nội dung. */
function runS1(tmpDir) {
  const repoRoot = path.join(tmpDir, 'fixture-session');
  copyTree(FIXTURE_ROOT, repoRoot);
  const outPath = path.join(tmpDir, 'S1-byte-check.json');
  const res = spawnSync(process.execPath, [
    SCORECARD, COORD_TAB, '--repo-root', repoRoot, '--gates', 'gates-latest.json',
    '--tag', 'golden', '--out', outPath, '--quiet',
  ], { encoding: 'utf8' });
  if (res.status !== 0) {
    console.error(`ERROR: scorecard exit=${res.status}\n${res.stderr || ''}`);
    process.exit(1);
  }
  return { outPath, text: fs.readFileSync(outPath, 'utf8') };
}

/** Vị trí byte đầu tiên khác nhau (để báo cáo lỗi cụ thể). */
function firstByteDiff(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

/** Báo cáo kết quả so byte (trả về exit code). */
function report(actualText, goldenText, goldenFile) {
  const a = normalizeVolatileText(actualText);
  const g = normalizeVolatileText(goldenText);
  const at = firstByteDiff(a, g);
  if (at === -1) {
    console.log('GOLDEN BYTE-CHECK: PASS — golden khớp byte-exact output thật (ngoài 2 field volatile)');
    console.log(`   golden bytes = ${fs.statSync(goldenFile).size}`);
    console.log(`   actual bytes = ${actualText.length}`);
    return 0;
  }
  console.error('GOLDEN BYTE-CHECK: FAIL — lệch byte tại vị trí ' + at);
  console.error('   golden : ' + JSON.stringify(g.slice(Math.max(0, at - 60), at + 60)));
  console.error('   actual : ' + JSON.stringify(a.slice(Math.max(0, at - 60), at + 60)));
  return 1;
}

function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-bytecheck-'));
  try {
    const actual = runS1(tmpDir);
    const goldenText = fs.readFileSync(GOLDEN_FIXTURE_FILE, 'utf8');
    return report(actual.text, goldenText, GOLDEN_FIXTURE_FILE);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

process.exit(main());
