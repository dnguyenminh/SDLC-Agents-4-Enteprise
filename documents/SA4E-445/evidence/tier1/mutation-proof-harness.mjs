// SA4E-445 — the SHARED harness của các mutation proof tầng-1.
//
// MỤC TIÊU (bằng CHỨNG CỨ): mỗi fix được revert TẠM ⇒ regression suite của nó
// phải ĐỎ. Một test XANH khi fix bị revert là một test RỖNG (false pass).
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần (0 hoặc
// >1 ⇒ `SKIP` + fail-loud, KHÔNG tính PROVEN); file được restore BYTE-EXACT trong
// `finally`; bảng verify cuối in SHA trước/sau của MỌI file đã mutate (kể cả file mới).
// THỦ VỆ CHỐNG "XANH GIẢ": một suite KHÔNG TỒN TẠI ⇒ `SKIP` (KHÔNG tính PROVEN).
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
/** The repo root (the paths of the mutations are repo-relative). */
export const REPO = resolve(HERE, '..', '..', '..', '..');
/** The extension workspace (the suites live here). */
export const EXT = join(REPO, 'extension');

/** The SHA-256 of a file (the byte-exact proof of the restore). */
export function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Run vitest for the given suites; returns the exit code + the output. */
export function vitest(relTests) {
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
export function applyPairs(original, pairs, label, emit) {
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

/** The SKIP reason of ONE mutation (a missing file/suite is NOT a red proof). */
export function skipReason(label, file, relTest) {
  if (!existsSync(join(REPO, file))) return `SKIP ${label}: production file missing (${file})`;
  const missing = relTest.filter((f) => !existsSync(join(EXT, f)));
  if (missing.length > 0) return `SKIP ${label}: test file missing (${missing.join(', ')}) — a missing suite is NOT a red proof`;
  return null;
}

/** The one-line verdict of ONE mutation (the RED proof + the restore proof). */
export function verdictOf(label, r, before, after, emit) {
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
  emit(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary} | restored=${before === after}`);
  return failed && before === after;
}

/** Apply a mutation, run the test, restore the original (byte-exact). */
function runMutated(abs, original, mutated, relTest) {
  writeFileSync(abs, mutated, 'utf8');
  try { return vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
}

/** Apply a mutation, run the test, restore the original (byte-exact). */
export function mutate(label, file, pairs, relTest, state, emit) {
  const skip = skipReason(label, file, relTest);
  if (skip) { emit(skip); return false; }
  const abs = join(REPO, file);
  const original = readFileSync(abs, 'utf8');
  const before = sha(abs);
  if (!state.before.has(file)) state.before.set(file, before);
  const mutated = applyPairs(original, pairs, label, emit);
  if (mutated === null) return false;
  const r = runMutated(abs, original, mutated, relTest);
  return verdictOf(label, r, before, sha(abs), emit);
}

/** Print the residue table (the SHA before == the SHA after). */
function verifyResidue(state, emit) {
  let ok = true;
  for (const [file, before] of state.before) {
    const after = sha(join(REPO, file));
    const good = before === after;
    if (!good) ok = false;
    emit(`${good ? 'OK  ' : 'FAIL'} | ${file} | before=${before} | after=${after}`);
  }
  return ok;
}

/** Run the whole proof; returns the exit code (0 = every mutation PROVEN + CLEAN). */
export function runProof({ logFile, mutations, title, summary }) {
  const state = { before: new Map() };
  const emit = (line) => { console.log(line); appendFileSync(logFile, `${line}\n`, 'utf8'); };
  writeFileSync(logFile, '', 'utf8');
  emit(`=== ${title} — ${mutations.length} mutations ===`);
  const results = mutations.map(([label, file, pairs, tests]) => mutate(label, file, pairs, tests, state, emit));
  const proven = results.filter(Boolean).length;
  const clean = verifyResidue(state, emit);
  emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
  emit(`--- ${summary ?? title}: ${proven}/${mutations.length} PROVEN ---`);
  return proven === mutations.length && clean ? 0 : 1;
}
