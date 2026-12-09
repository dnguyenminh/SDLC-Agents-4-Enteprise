// SA4E-445 — the SHARED harness của các mutation proof tầng-1.
//
// MỤC TIÊU (bằng CHỨNG CỨ): mỗi fix được revert TẠM ⇒ regression suite của nó
// phải ĐỎ. Một test XANH khi fix bị revert là một test RỖNG (false pass).
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần (0 hoặc
// >1 ⇒ `SKIP` + fail-loud, KHÔNG tính PROVEN); file được restore BYTE-EXACT trong
// `finally`; bảng verify cuối in SHA trước/sau của MỌI file đã mutate (kể cả file mới).
// THỦ VỆ CHỐNG "XANH GIẢ": một suite KHÔNG TỒN TẠI ⇒ `SKIP` (KHÔNG tính PROVEN).
//
// CONTROL RUN (vòng 6.2.1 — bắt buộc): với MỖI mutation, test-set liên quan
// được chạy TRÊN CODE CHƯA MUTATE và phải PASS ⇒ bằng chứng "test thật sự bắt
// được lỗi" chứ không phải do flaky. Nếu control FAIL ⇒ chạy lại tối đa 3 lần:
//   - có lần PASS ⇒ `FLAKY` (song song) ⇒ KHÔNG tính PROVEN, phải báo SM;
//   - cả 3 lần FAIL ⇒ `NOT_PROVEN` (test-set đã ĐỎ trước khi mutate).
// 3 trạng thái được ghi rõ: CONTROL(unmutated)=PASS → MUTATED=FAIL → RESTORED=byte-exact.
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

/** The one-line summary of a vitest run (the counts + the retries). */
export function summaryOf(out) {
  return (out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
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

/**
 * The CONTROL run of ONE mutation (the unmutated code MUST be green).
 *
 * @returns `'PASS'` | `'FLAKY'` | `'FAIL'`
 */
export function controlRun(relTest, label, emit, attempts = 3) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const r = vitest(relTest);
    if (r.code === 0) {
      emit(`CONTROL(unmutated)=${attempt > 1 ? 'PASS-AFTER-RETRY' : 'PASS'} | ${label} | attempt=${attempt} | ${summaryOf(r.out)}`);
      return attempt > 1 ? 'FLAKY' : 'PASS';
    }
    emit(`CONTROL(unmutated)=FAIL | ${label} | attempt=${attempt} | ${summaryOf(r.out)}`);
  }
  return 'FAIL';
}

/** The one-line verdict of ONE mutation (the RED proof + the restore proof). */
export function verdictOf(label, r, before, after, emit) {
  const failed = r.code !== 0;
  const summary = summaryOf(r.out);
  emit(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary} | restored=${before === after}`);
  return failed && before === after;
}

/** Apply a mutation, run the test, restore the original (byte-exact). */
function runMutated(abs, original, mutated, relTest) {
  writeFileSync(abs, mutated, 'utf8');
  try { return vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
}

/** Apply a mutation, run the test, restore the original (byte-exact). */
export function mutate(label, file, pairs, relTest, state, emit, control = false) {
  const skip = skipReason(label, file, relTest);
  if (skip) { emit(skip); return false; }
  const abs = join(REPO, file);
  const original = readFileSync(abs, 'utf8');
  const before = sha(abs);
  if (!state.before.has(file)) state.before.set(file, before);
  const mutated = applyPairs(original, pairs, label, emit);
  if (mutated === null) return false;
  if (control) {
    const verdict = controlRun(relTest, label, emit);
    if (verdict !== 'PASS') {
      emit(`NOT-PROVEN | ${label} | CONTROL=${verdict} — the mutation is NOT credited (the test-set must be green BEFORE the mutation)`);
      return false;
    }
  }
  const r = runMutated(abs, original, mutated, relTest);
  const proven = verdictOf(label, r, before, sha(abs), emit);
  if (control && proven) emit(`RESTORED=byte-exact | ${label} | before=${before} | after=${sha(abs)}`);
  return proven;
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

/**
 * The vitest config WITHOUT its comments (the COMMENTS lie).
 *
 * SA4E-445: the config of the extension carries a COMMENT that quotes the
 * settings of the OTHER (E2E) config — e.g. `intentionally stays serial
 * (\`fileParallelism: false\`)` — and that comment line comes BEFORE the real
 * setting. A naive regex therefore reported `fileParallelism=false` while the
 * runs were actually PARALLEL ⇒ the evidence log described the wrong run
 * conditions. The comments are stripped BEFORE the values are read.
 *
 * @param text the raw source of the config
 * @returns the source without the line comments and without the block comments
 */
export function stripComments(text) {
  return String(text ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
}

/**
 * The parallelism of the vitest runs (the config is owned by another agent).
 *
 * The values are READ FROM THE CONFIG (never hard-coded) so the log always
 * states the REAL run conditions of the proof.
 */
export function parallelismOf() {
  const file = join(EXT, 'vitest.config.ts');
  try {
    const code = stripComments(readFileSync(file, 'utf8'));
    const fp = code.match(/fileParallelism:\s*(true|false)/);
    const rt = code.match(/retry:\s*(\d+)/);
    const pool = code.match(/pool:\s*['"]([\w-]+)['"]/);
    return {
      configFile: file,
      fileParallelism: fp ? fp[1] : 'default(true)',
      retry: rt ? rt[1] : 'default(0)',
      pool: pool ? pool[1] : 'default(forks)',
    };
  } catch {
    return { configFile: file, fileParallelism: 'unknown', retry: 'unknown', pool: 'unknown' };
  }
}

/** Run the whole proof; returns the exit code (0 = every mutation PROVEN + CLEAN). */
export function runProof({ logFile, mutations, title, summary, control = false }) {
  const state = { before: new Map() };
  const emit = (line) => { console.log(line); appendFileSync(logFile, `${line}\n`, 'utf8'); };
  writeFileSync(logFile, '', 'utf8');
  const p = parallelismOf();
  emit(`=== ${title} — ${mutations.length} mutations ===`);
  emit(`--- vitest runs: pool=${p.pool} · fileParallelism=${p.fileParallelism} · retry=${p.retry} (the vitest configs are owned by another agent) ---`);
  emit(`--- vitest config read (comments stripped ⇒ the REAL settings): ${p.configFile} ---`);
  emit(`--- control run (unmutated) before EVERY mutation: ${control ? 'ENABLED' : 'DISABLED'} ---`);
  const results = mutations.map(([label, file, pairs, tests]) => mutate(label, file, pairs, tests, state, emit, control));
  const proven = results.filter(Boolean).length;
  const clean = verifyResidue(state, emit);
  emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
  emit(`--- ${summary ?? title}: ${proven}/${mutations.length} PROVEN ---`);
  return proven === mutations.length && clean ? 0 : 1;
}
