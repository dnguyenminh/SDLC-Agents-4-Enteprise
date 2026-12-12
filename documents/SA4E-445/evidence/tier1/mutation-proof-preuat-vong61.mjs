// SA4E-445 — VÒNG 6.1 — MUTATION PROOF của 4 FIX đã CHỐT (A1, A2, B1, B2).
//
// MỤC TIÊU (bằng CHỨNG CỨ, không bằng lý thuyết): mỗi fix được revert TẠM
// ⇒ regression suite của nó phải ĐỎ. Một test XANH khi fix bị revert là một
// test RỖNG (false pass) ⇒ fix CHƯA được chứng minh.
//
// 4 FIX / 4 MUTATION:
//   A1 — `visibleTextOf` (peer branch): lượt có tool call ⇒ text hiển thị =
//        `finalStepText` (KHÔNG phải lời dẫn trước tool call);
//   A2 — `needsSynthesis` (worker work loop): worker `aborted` ⇒ LUÔN chạy
//        synthesis turn (lượt report-only / forced turn);
//   B1 — `interrupted-turn-summary`: lượt tổng kết của recovery chạy với
//        `{ disableThinking: true }` (suy nghĩ TẮT, KHÔNG khoá tool);
//   B2 — `stream-loop-continuation` (`applyBatch`): batch continuation GIỮ
//        cờ `disableThinking: true` của lượt trước.
//
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần (0 hoặc
// >1 ⇒ `SKIP` + fail-loud, KHÔNG tính PROVEN); file được restore BYTE-EXACT trong
// `finally`; bảng verify cuối in SHA trước/sau của MỌI file đã mutate.
// THỦ VỆ CHỐNG "XANH GIẢ": một suite KHÔNG TỒN TẠI ⇒ `SKIP` (KHÔNG tính PROVEN) —
// nếu không, vitest exit≠0 vì "no test files" sẽ bị nhầm là bằng chứng đỏ.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const EXT = join(REPO, 'extension');
const LOG = join(HERE, 'mutation-proof-preuat-vong61.log');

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

/** The regression suite of the nhóm A (the aborted worker). */
const T_A = [t('sa4e-445-uat-round61-worker-aborted-forced-turn.test.ts')];

/** The regression suite of the nhóm B (the reasoning-off seams). */
const T_B = [t('sa4e-445-uat-round61-disable-thinking-seams.test.ts')];

/** The 4 mutations (label | file | pairs | the suites that must go RED). */
const MUTATIONS = [
  ['A1 peer visible text: the pre-tool narration is the report again',
    'extension/src/pi-workflow/session-host/turn-visible-prompt.ts',
    [[`sanitizeVisibleReport(peerVisibleText(collector), workspaceRoot)`,
      `sanitizeVisibleReport(collector.text ?? '', workspaceRoot)`]], T_A],
  ['A2 worker synthesis: an aborted worker does NOT synthesize',
    'extension/src/pi-workflow/peer/worker-work-loop-run.ts',
    [[`    state.result.stopReason === 'aborted' ||\n`, ``]], T_A],
  ['B1 recovery summary: the reasoning stays ON',
    'extension/src/pi-workflow/pi-workflow-adapter/interrupted-turn-summary.ts',
    [[`input.promptTurn(promptText, onToken, () => undefined, onThinking, { disableThinking: true })`,
      `input.promptTurn(promptText, onToken, () => undefined, onThinking)`]], T_B],
  ['B2 batch continuation: the reasoning-off flag is dropped again',
    'extension/src/pi-workflow/pi-workflow-adapter/stream-loop-continuation.ts',
    [[`withGuard(state, batchContinuationOpts(state), makeGuard)`,
      `withGuard(state, undefined, makeGuard)`]], T_B],
];

writeFileSync(LOG, '', 'utf8');
emit(`=== SA4E-445 round-6.1 mutation proof (fixes A1, A2, B1, B2) — ${MUTATIONS.length} mutations ===`);
const results = MUTATIONS.map(([label, file, pairs, tests]) => mutate(label, file, pairs, tests));
const proven = results.filter(Boolean).length;
const clean = verifyResidue();
emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
emit(`--- round-6.1 mutation proof (A1, A2, B1, B2): ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length && clean ? 0 : 1);
