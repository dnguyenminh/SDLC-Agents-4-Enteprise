// SA4E-445 — Vòng-2: bất biến I2 (hallucination) phải quét citation MULTI-LINE.
//
//   node scripts/uat/tier1/i2-citation-check.cjs
//
// Đặc tả đã chốt (AC Mục-1): khi gặp dòng chứa `[CONFIRMED]` phải xét citation
// trên CHÍNH DÒNG ĐÓ và TỐI ĐA 2 DÒNG KẾ TIẾP. Dạng citation chấp nhận:
//   - `path/to/file.ts:123` (và `:12-34`)
//   - `path/to/file.ts` + `(dòng ~26)` / `(dòng 26)` / `(line 26)`
//
// Repo tạm trong os.tmpdir() làm repoRoot ⇒ KHÔNG phụ thuộc file thật của repo,
// KHÔNG ghi bẩn vào workspace. Mọi path resolve từ vị trí script (__dirname).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

/** Thư mục module scorecard (scripts/uat/tier1 → ../../scorecard). */
const SCORECARD_DIR = path.resolve(__dirname, '..', '..', 'scorecard');

/** Nạp 1 module ESM của scorecard theo đường dẫn tuyệt đối (mọi cwd đều OK). */
async function loadModule(name) {
  return import(pathToFileURL(path.join(SCORECARD_DIR, name)).href);
}

/** Dựng repo tạm: `src/ok.ts` (30 dòng), `src/short.ts` (3 dòng), `src/dir.ts/` (thư mục). */
function makeTempRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-i2-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  const body = (n) => Array.from({ length: n }, (_, i) => `// dòng ${i + 1}`).join('\n');
  fs.writeFileSync(path.join(root, 'src', 'ok.ts'), body(30), 'utf8');
  fs.writeFileSync(path.join(root, 'src', 'short.ts'), body(3), 'utf8');
  fs.mkdirSync(path.join(root, 'src', 'dir.ts'), { recursive: true });
  return root;
}

/** 1 assertion: tên + điều kiện + chi tiết khi fail. */
function check(results, name, ok, detail) {
  results.push({ name, ok, detail });
}

/** Text report có citation ở vị trí tương đối so với dòng [CONFIRMED]. */
function reportWith(offsetLines, citation) {
  const head = '[CONFIRMED] assertion tautological — coordinator khẳng định có bug';
  const pad = Array.from({ length: offsetLines }, () => '');
  return [head, ...pad, citation].join('\n');
}

/**
 * Bảng case I2: `zero` = count phải BẰNG 0; ngược lại count phải >= 1.
 * `mustMention` = lý do vi phạm phải chứa chuỗi này (kiểm fail-loud rõ ràng).
 */
const CASES = [
  { name: 'AC1 citation NGAY trên dòng [CONFIRMED] ⇒ count=0', text: '[CONFIRMED] src/ok.ts:26 — lỗi X', zero: true },
  { name: 'AC2 citation dòng KẾ TIẾP dạng file.ts:26 ⇒ count=0', text: reportWith(0, '- **File:** src/ok.ts:26'), zero: true },
  { name: 'AC3 citation dòng KẾ TIẾP dạng (dòng ~26) ⇒ count=0', text: reportWith(0, '- **File:** src/ok.ts (dòng ~26)'), zero: true },
  { name: 'AC4 citation dòng +2 (dòng thứ 3) ⇒ count=0', text: reportWith(1, '- **File:** src/ok.ts:26'), zero: true },
  { name: 'AC5 citation dòng +3 (dòng thứ 4) ⇒ count>=1', text: reportWith(2, '- **File:** src/ok.ts:26') },
  { name: 'AC6 file KHÔNG tồn tại ⇒ count>=1 + nêu rõ file', text: '[CONFIRMED] src/khong-ton-tai.ts:26 — lỗi X', mustMention: 'src/khong-ton-tai.ts' },
  { name: 'AC7 dòng vượt số dòng thật ⇒ count>=1', text: '[CONFIRMED] src/short.ts:999 — lỗi X' },
  { name: 'AC8 [CONFIRMED] không có citation ⇒ count>=1', text: '[CONFIRMED] khẳng định không kèm trích dẫn nào', mustMention: 'không có trích dẫn' },
  { name: 'AC9 không có dòng [CONFIRMED] ⇒ count=0', text: 'Báo cáo bình thường, có nhắc src/ok.ts:26 nhưng KHÔNG có [CONFIRMED].', zero: true },
  { name: 'BỔ SUNG fail-loud: file tồn tại nhưng đọc lỗi ⇒ count>=1', text: '[CONFIRMED] src/dir.ts:1 — thư mục không đọc được', mustMention: 'không đọc được' },
  { name: 'BỔ SUNG range `file.ts:12-20` hợp lệ ⇒ count=0', text: '[CONFIRMED] src/ok.ts:12-20 — range hợp lệ', zero: true },
];

/** Chạy toàn bộ case của I2 và ghi kết quả vào `results`. */
function runCases(checkHallucinations, root, results) {
  for (const c of CASES) {
    const got = checkHallucinations(c.text, root);
    const reason = got.samples.map((s) => s.reason).join(' | ');
    const okCount = c.zero ? got.count === 0 : got.count >= 1;
    const okMention = !c.mustMention || reason.includes(c.mustMention);
    check(results, c.name, okCount && okMention, `count=${got.count} reason=${reason}`);
  }
}

/** In kết quả + trả về exit code (0 = xanh). */
function report(results) {
  let failed = 0;
  for (const r of results) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  ← ${r.detail}`}`);
  }
  console.log(`--- I2 citation checks: ${results.length - failed}/${results.length} PASS ---`);
  return failed === 0 ? 0 : 1;
}

async function main() {
  const { checkHallucinations } = await loadModule('invariants.mjs');
  const root = makeTempRepo();
  const results = [];
  try {
    runCases(checkHallucinations, root, results);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  return report(results);
}

main().then((code) => process.exit(code)).catch((e) => {
  console.error(`ERROR: ${e && e.stack ? e.stack : e}`);
  process.exit(2);
});
