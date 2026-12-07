// SA4E-445 — Size gate (batch): đọc listfile (đường dẫn trong list tương đối tới cwd),
// in kết quả TỪNG FILE + tổng violations.
// Usage: node scripts/uat/tier1/size-scan.cjs <listfile>
//
// Chuẩn repo: mỗi file ≤ 200 dòng, mỗi hàm ≤ 20 dòng logical SLOC.
// Hỗ trợ .ts/.tsx/.js/.mjs/.cjs (AST TypeScript) và .ps1 (heuristic brace-scanner).
const fs = require('node:fs');
const path = require('node:path');
const { measureJs } = require('./size-scan-ts.cjs');
const { measurePs } = require('./size-scan-ps.cjs');

const MAX_FILE_LINES = 200;
const MAX_FN_LINES = 20;

/** Đọc listfile (bỏ BOM + dòng trống). */
function readList(listFile) {
  const text = fs.readFileSync(path.resolve(listFile), 'utf8').replace(/^\uFEFF/, '');
  return text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/** Đo 1 file theo extension. */
function measure(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (/\.ps1$/i.test(file)) return measurePs(file, text);
  return measureJs(file, text);
}

/** In dòng kết quả cho 1 file. */
function report(file, res) {
  const ok = res.lines <= MAX_FILE_LINES && res.long.length === 0;
  const shown = file.replace(/\\/g, '/');
  const fns = res.long.join(', ') || 'none';
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${shown}: ${res.lines} lines | long fns: ${fns}`);
  return ok;
}

function main() {
  const listFile = process.argv[2];
  if (!listFile) {
    console.error('ERROR: thiếu listfile');
    console.error('Usage: node scripts/uat/tier1/size-scan.cjs <listfile>');
    process.exit(2);
  }
  const files = readList(listFile);
  let bad = 0;
  for (const file of files) {
    if (!fs.existsSync(file)) { console.log(`MISS ${file}`); continue; }
    if (!report(file, measure(file))) bad++;
  }
  console.log(`--- total files: ${files.length}, violations: ${bad} ---`);
}

main();
