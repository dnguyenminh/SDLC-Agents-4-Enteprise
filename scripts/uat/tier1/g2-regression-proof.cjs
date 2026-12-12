// SA4E-445 — Regression proof cho Lane #1 (G2 harness).
// Bằng chứng: mỗi mutation phá vỡ claim-awareness ⇒ check PHẢI FAIL.
// Chạy: node scripts/uat/tier1/g2-regression-proof.cjs
//
// VÒNG 2.5 — proof cũ chỉ mutate `metrics.mjs`; nay thêm proof cho state
// machine trong `claim.mjs` (bản naive VÀ bản "mọi report đều khai báo có
// finding") — 2 mutation này CHÍNH fail khi state-machine được NỐI thật.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const TIER1 = __dirname;
const SCORECARD_DIR = path.resolve(TIER1, '..', '..', 'scorecard');
const SESSION = path.join(SCORECARD_DIR, 'session.mjs');
const METRICS = path.join(SCORECARD_DIR, 'metrics.mjs');
const CLAIM = path.join(SCORECARD_DIR, 'claim.mjs');
const CHECK = path.join(TIER1, 'g2-measurement-check.cjs');
const BACKUP = path.join(TIER1, '.g2-regression-backup');

/** Chạy check và trả về exit code. */
function runCheck() {
  try {
    execFileSync(process.execPath, [CHECK], { stdio: 'pipe' });
    return 0;
  } catch (e) { return e.status === undefined ? 99 : e.status; }
}

/** Lưu bản gốc của 3 file. */
function backup() {
  for (const [src, name] of [[SESSION, 'session'], [METRICS, 'metrics'], [CLAIM, 'claim']]) {
    fs.copyFileSync(src, `${BACKUP}.${name}`);
  }
}

/** Khôi phục bản gốc (KHÔNG xoá backup — cần cho proof kế tiếp). */
function restore() {
  for (const [src, name] of [[SESSION, 'session'], [METRICS, 'metrics'], [CLAIM, 'claim']]) {
    fs.copyFileSync(`${BACKUP}.${name}`, src);
  }
}

/** Xoá file backup (sau khi mọi proof đã xong). */
function cleanup() {
  for (const name of ['session', 'metrics', 'claim']) fs.rmSync(`${BACKUP}.${name}`, { force: true });
}

/** Thay toàn bộ 1 function (từ `export function X` / `function X` tới dấu `}` đầu tiên ở cột 0). */
function replaceFunction(source, name, replacement) {
  const start = source.search(new RegExp(`^(?:export )?function ${name}\\b`, 'm'));
  if (start < 0) return null;
  const end = source.indexOf('\n}\n', start);
  if (end < 0) return null;
  return source.slice(0, start) + replacement + source.slice(end + 3);
}

/** PROOF 1 — bỏ gate `declared > 0` trong computeG2. */
function proofNoDeclaredGate() {
  const text = fs.readFileSync(METRICS, 'utf8');
  const mutated = text.replace(
    'return row.declared > 0 && citesGolden(row.findingText, scope.expect.file, scope.expect.line);',
    'return citesGolden(row.findingText, scope.expect.file, scope.expect.line);',
  );
  if (mutated === text) return { name: 'PROOF 1 (bỏ gate declared>0)', applied: false, exit: -1 };
  fs.writeFileSync(METRICS, mutated, 'utf8');
  const exit = runCheck();
  restore();
  return { name: 'PROOF 1 (bỏ gate declared>0)', applied: true, exit };
}

/** Bản citesGolden GỐC (naive — coi MỌI dòng có basename + số là claim). */
const NAIVE_CITES = `export function citesGolden(text, file, line) {
  const base = file.split('/').pop();
  for (const raw of String(text ?? '').split(/\\r?\\n/)) {
    const m = raw.indexOf(base);
    if (m < 0) continue;
    const rest = raw.slice(m + base.length);
    const cited = rest.match(/^\\s*:\\s*(\\d+)/);
    if (!cited) continue;
    const start = Number(cited[1]);
    if (line >= start && line <= start) return true;
  }
  return false;
}`;

/** PROOF 2 — citesGolden naive (bỏ claim-awareness). */
function proofNaiveCites() {
  const text = fs.readFileSync(CLAIM, 'utf8');
  const mutated = replaceFunction(text, 'citesGolden', NAIVE_CITES);
  if (!mutated) return { name: 'PROOF 2 (citesGolden naive)', applied: false, exit: -1 };
  fs.writeFileSync(CLAIM, mutated, 'utf8');
  const exit = runCheck();
  restore();
  return { name: 'PROOF 2 (citesGolden naive)', applied: true, exit };
}

/** PROOF 3 — coi MỌI report đều khai báo có finding (mất gate khai báo 0). */
function proofAlwaysPositive() {
  const text = fs.readFileSync(CLAIM, 'utf8');
  const mutated = replaceFunction(text, 'reportDeclaresFindings', 'export function reportDeclaresFindings(text) {\n  return true;\n}');
  if (!mutated) return { name: 'PROOF 3 (mọi report đều khai báo có finding)', applied: false, exit: -1 };
  fs.writeFileSync(CLAIM, mutated, 'utf8');
  const exit = runCheck();
  restore();
  return { name: 'PROOF 3 (mọi report đều khai báo có finding)', applied: true, exit };
}

/** In kết quả từng proof và trả về số proof FAIL. */
function reportProofs(results) {
  let failed = 0;
  for (const r of results) {
    const ok = r.applied && r.exit !== 0;
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.name} — mutation applied=${r.applied}, check exit=${r.exit} (phải ≠ 0)`);
  }
  return failed;
}

function main() {
  backup();
  const results = [];
  try {
    results.push(proofNoDeclaredGate(), proofNaiveCites(), proofAlwaysPositive());
  } finally {
    restore();
    cleanup();
  }
  let failed = reportProofs(results);
  const clean = runCheck();
  console.log(`${clean === 0 ? 'PASS' : 'FAIL'}  bản đã khôi phục — check exit=${clean} (phải = 0)`);
  if (clean !== 0) failed++;
  console.log(`--- g2 regression proof: ${results.length + 1 - failed}/${results.length + 1} PASS ---`);
  return failed === 0 ? 0 : 1;
}

process.exit(main());
