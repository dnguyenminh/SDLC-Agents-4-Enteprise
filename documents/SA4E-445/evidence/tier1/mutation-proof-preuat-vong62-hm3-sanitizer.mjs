// SA4E-445 — VÒNG 6.2 (HẠNG MỤC 3 / HM3) — MUTATION PROOF của 3 FIX đã CHỐT.
//
// MỤC TIÊU (bằng CHỨNG CỨ, không bằng lý thuyết): mỗi fix được revert TẠM
// ⇒ regression suite của nó phải ĐỎ. Một test XANH khi fix bị revert là một
// test RỖNG (false pass) ⇒ fix CHƯA được chứng minh.
//
// 3 FIX / 3 MUTATION:
//   HM3-a — `report-missing-bare-files.ts`: phát hiện tên file TRẦN bịa
//            (`screenplay.expression.ts:95-240` — file KHÔNG tồn tại ở đâu);
//   HM3-b — `turn-report-sanitize.ts`: truyền `sessionId` vào `sanitizeReport`
//            (trước đó KHÔNG call site nào truyền ⇒ `addSystemChecks()` là
//            dead code 100% trong production);
//   HM3-c — `report-unknown-kb-ids.ts`: chặn KB `#id` bịa (#655250 không có
//            trong `worker-findings-index.json` của session).
//
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần (0 hoặc
// >1 ⇒ `SKIP` + fail-loud, KHÔNG tính PROVEN); file được restore BYTE-EXACT trong
// `finally`; bảng verify cuối in SHA trước/sau của MỌI file đã mutate.
// THỦ VỆ CHỐNG "XANH GIẢ": một suite KHÔNG TỒN TẠI ⇒ `SKIP` (KHÔNG tính PROVEN).
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const EXT = join(REPO, 'extension');
const LOG = join(HERE, 'mutation-proof-preuat-vong62-hm3-sanitizer.log');

/** The SHA-256 before the FIRST mutation of each file (the residue proof). */
const BEFORE = new Map();

/** Print a line to the console AND to the log file. */
function emit(line) {
  console.log(line);
  appendFileSync(LOG, `${line}\n`, 'utf8');
}

/** The SHA-256 of a file (the byte-exact proof of the restore). */
function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Run vitest for the given suites; returns the exit code + the output. */
function vitest(relTests) {
  const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const r = spawnSync(bin, ['vitest', 'run', '--config', 'vitest.config.ts', ...relTests], {
    cwd: EXT, encoding: 'utf8', shell: true, timeout: 600000,
  });
  return {
    code: r.status ?? -1,
    out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `ERR:${r.error.message}` : ''}`,
  };
}

/** Apply the pairs; null when an anchor is NOT unique (fail-loud). */
function applyPairs(original, pairs, label) {
  let mutated = original;
  for (const [from, to] of pairs) {
    const hits = mutated.split(from).length - 1;
    if (hits !== 1) {
      emit(`SKIP ${label}: anchor found ${hits}x (expected 1): ${from.slice(0, 60)}`);
      return null;
    }
    mutated = mutated.replace(from, to);
  }
  return mutated;
}

/** Apply a mutation, run the test, restore the original (byte-exact). */
function mutate(label, file, pairs, relTest) {
  const missing = relTest.filter((f) => !existsSync(join(EXT, f)));
  if (missing.length > 0) {
    emit(`SKIP ${label}: test file missing (${missing.join(', ')}) — a missing suite is NOT a red proof`);
    return false;
  }
  const abs = join(REPO, file);
  if (!existsSync(abs)) {
    emit(`SKIP ${label}: production file missing (${file})`);
    return false;
  }
  const original = readFileSync(abs, 'utf8');
  const before = sha(abs);
  if (!BEFORE.has(file)) BEFORE.set(file, before);
  const mutated = applyPairs(original, pairs, label);
  if (mutated === null) return false;
  return runMutatedSuite(label, abs, original, before, mutated, relTest);
}

/** Write the mutation, run the suite, restore the file (byte-exact). */
function runMutatedSuite(label, abs, original, before, mutated, relTest) {
  writeFileSync(abs, mutated, 'utf8');
  let r;
  try { r = vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
  const after = sha(abs);
  emit(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary} | restored=${before === after}`);
  return failed && before === after;
}

/** Print the residue table (the SHA before == the SHA after). */
function verifyResidue() {
  let ok = true;
  for (const [file, before] of BEFORE) {
    const after = sha(join(REPO, file));
    const good = before === after;
    if (!good) ok = false;
    emit(`${good ? 'OK  ' : 'FAIL'} | ${file} | before=${before} | after=${after}`);
  }
  return ok;
}

/** The test path of a suite (relative to extension/). */
const t = (name) => `src/pi-workflow/__tests__/${name}`;

/** The regression suite of vòng 6.2 HM3. */
const T_HM3 = [t('sa4e-445-uat-round62-sanitizer-bare-file-kb-id.test.ts')];

/** The 3 mutations (label | file | pairs | the suites that must go RED). */
const MUTATIONS = [
  ['HM3-a bare-file detection: the fabricated bare file name is no longer seen',
    'extension/src/pi-workflow/peer/report-missing-bare-files.ts',
    [[`export function missingBareFiles(line: string, root: string): string[] {
  const names = workspaceBasenames(root);
  return bareFileNamesOf(line).filter((n) => !names.has(n));
}`,
      `export function missingBareFiles(line: string, root: string): string[] {
  void root;
  return [];
}`]], T_HM3],
  ['HM3-b sessionId wiring: addSystemChecks() is a no-op again',
    'extension/src/pi-workflow/session-host/turn-report-sanitize.ts',
    [[`sanitizeReport(text, workspaceRoot, sessionId).text`, `sanitizeReport(text, workspaceRoot).text`]], T_HM3],
  ['HM3-c unknown KB id: the fabricated #id is no longer seen',
    'extension/src/pi-workflow/peer/report-unknown-kb-ids.ts',
    [[`export function unknownKbIdsOf(line: string, real: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(KB_ID_RE)) {
    const id = m[0].slice(1);
    if (!real.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}`,
      `export function unknownKbIdsOf(line: string, real: ReadonlySet<string>): string[] {
  void line;
  void real;
  return [];
}`]], T_HM3],
];

writeFileSync(LOG, '', 'utf8');
emit(`=== SA4E-445 round-6.2 HM3 mutation proof (fixes HM3-a, HM3-b, HM3-c) — ${MUTATIONS.length} mutations ===`);
const results = MUTATIONS.map(([label, file, pairs, tests]) => mutate(label, file, pairs, tests));
const proven = results.filter(Boolean).length;
const clean = verifyResidue();
emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
emit(`--- round-6.2 HM3 mutation proof (HM3-a, HM3-b, HM3-c): ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length && clean ? 0 : 1);
