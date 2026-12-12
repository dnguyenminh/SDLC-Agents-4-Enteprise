// SA4E-445 — GATE #32 — MUTATION PROOF của fix "cô lập 6 file git-heavy vào
// một vitest project riêng".
//
// VẤN ĐỀ: canonical gate #32 FULL FAIL — `extension/src/__tests__/worktree-trust/
// worktree-verifier.test.ts:118` (WT-IT-15 `commondir_mismatch`) → "Error: Test
// timed out in 5000ms" (fail 3 lần, retry=2 hết ⇒ FAIL).
// GỐC RỄ (đo được, không suy đoán): WT-IT-15 đứng riêng cần 651..726 ms, nhưng
// trong full suite song song (23 worker) file này lên tới 8.874 s. Lý do: 6 file
// này spawn GIT THẬT qua `execFileSync` (mỗi setup ≈ 4 spawn + WT-IT-15 thêm
// `makeRepo` ⇒ ~7 spawn/test) ⇒ cực nhạy cảnh báo (contention) CPU/disk.
//
// FIX: `extension/vitest.config.ts` tách 6 file git-heavy ra project riêng
// (`projects` + `sequence.groupOrder = 1` + `fileParallelism: false` +
// `maxWorkers: 1`) ⇒ chạy SAU + serial. KHÔNG nới timeout.
//
// MUTATION: gỡ CÁI CÔ LẬP khỏi config ⇒ (1) `GIT_HEAVY` không còn bị exclude
// khỏi project `unit` (6 file quay lại pool 23-worker) VÀ (2) project
// `git-heavy` mất `fileParallelism: false` + `maxWorkers: 1`.
//
// ⚠ VỀ VIỆC MASKED-BY-RETRY (đo được, không phải giả định): config có
//   `retry: 2` ⇒ một attempt timeout ĐƯỢC CỨU bởi lần retry (cache ấm) ⇒ file
//   MUTATED vẫn XANH khi chạy với retry của config (đo: 21/21 XANH, file
//   39.981 ms). Vì vậy proof chạy với `--retry=0` (CLI instrument — KHÔNG sửa
//   config, KHÔNG sửa timeout) để lộ đúng cái timeout mà gate #32 đã thấy.
//
// ĐIỀU KIỆN CHẠY: proof chạy TOÀN BỘ suite (786 file) trong MỖI invocation ⇒
// đúng hình dạng pool của gate (contention thật), và đọc kết quả bằng reporter
// `json` (`testResults[].assertionResults[].duration`) để ĐO ĐỊNH LƯỢNG.
//
// VERDICT SCOPED-TARGET: verdict quyết định bằng KẾT QUẢ CỦA FILE ĐÍCH
//   (`worktree-verifier.test.ts`), KHÔNG phải exit code của cả batch — vì các
//   file anh em có flake riêng khi bỏ retry (không liên quan) và không được
//   quyết định proof này. Exit code của batch vẫn được ghi trong log.
//
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần mỗi
// cái (0 hoặc >1 ⇒ SKIP + fail-loud, KHÔNG tính PROVEN); file được restore
// BYTE-EXACT trong `finally`; bảng verify cuối in SHA trước/sau.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const EXT = join(REPO, 'extension');
const ENTRY = join(REPO, 'node_modules', 'vitest', 'vitest.mjs');
const CONFIG = join(EXT, 'vitest.config.ts');
const LOG = join(HERE, 'mutation-proof-git-heavy-project.log');
const TMP = join(tmpdir(), 'sa4e-445-mutation-git-heavy');
/** The file under proof (the test that carried the gate #32 timeout). */
const TARGET_REL = 'src/__tests__/worktree-trust/worktree-verifier.test.ts';
/** The test timeout (vitest default) — the config NEVER relaxes it. */
const TIMEOUT_MS = 5000;

/** Anchor 1: the git-heavy files are excluded from the parallel `unit` pool. */
const ANCHOR_A = 'exclude: [...BASE_EXCLUDE, ...GIT_HEAVY],';
const ANCHOR_A_TO = 'exclude: [...BASE_EXCLUDE],';

/** The SHA-256 of a file (the byte-exact proof of the restore). */
export function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Anchor 2: the serial single-worker isolation of the `git-heavy` project. */
function anchorB(original) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  return [
    '          // starved by the parallel unit pool (the gate #32 root cause).',
    '          fileParallelism: false,',
    '          maxWorkers: 1,',
  ].join(eol);
}

/** Apply the mutation; null when an anchor is NOT unique (fail-loud). */
export function applyMutation(original) {
  const b = anchorB(original);
  if (original.split(ANCHOR_A).length - 1 !== 1) return null;
  if (original.split(b).length - 1 !== 1) return null;
  return original
    .replace(ANCHOR_A, ANCHOR_A_TO)
    .replace(b, '          // MUTATED: the serial single-worker isolation was REMOVED.');
}

/** Run the whole suite (the real pool shape of the gate); returns code + output. */
export function runSuite(jsonPath) {
  const args = ['run', '--retry=0', '--reporter=default', '--reporter=json', `--outputFile=${jsonPath}`];
  const r = spawnSync(process.execPath, [ENTRY, ...args], {
    cwd: EXT, encoding: 'utf8', shell: false, timeout: 900000, maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? -1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/** The target file's outcome in the JSON report (one entry per vitest project). */
export function parseTarget(jsonPath) {
  let report = {};
  try { report = JSON.parse(readFileSync(jsonPath, 'utf8')); } catch { report = {}; }
  const entries = (report.testResults ?? [])
    .filter((t) => String(t.name).replace(/\\/g, '/').endsWith(TARGET_REL));
  const assertions = entries.flatMap((t) => t.assertionResults ?? []);
  const failed = assertions.filter((a) => a.status === 'failed');
  const max = assertions.length ? Math.max(...assertions.map((a) => a.duration ?? 0)) : 0;
  return { entries: entries.length, failed: failed.length, max, names: failed.map((a) => a.title) };
}

/** One CONTROL run: the target MUST be green AND fast (isolated). */
export function controlRun(jsonPath, emit) {
  const r = runSuite(jsonPath);
  const t = parseTarget(jsonPath);
  const ok = t.entries > 0 && t.failed === 0 && t.max < TIMEOUT_MS;
  emit(`CONTROL(unmutated)=${ok ? 'PASS' : 'FAIL'} | target=${TARGET_REL} | projects=${t.entries} | failed=${t.failed} | max=${t.max.toFixed(1)}ms | threshold=${TIMEOUT_MS}ms | suiteExit=${r.code}`);
  return ok;
}

/** One MUTATED run: the target MUST go red (or blow past the timeout). */
export function mutatedRun(jsonPath, emit) {
  const r = runSuite(jsonPath);
  const t = parseTarget(jsonPath);
  const red = t.failed > 0;
  const slow = t.max > TIMEOUT_MS;
  const verdict = red ? 'FAIL(expected)' : (slow ? 'DETECTED(expected)' : 'PASS(NOT-PROVEN)');
  emit(`MUTATED=${verdict} | target=${TARGET_REL} | projects=${t.entries} | failed=${t.failed} | max=${t.max.toFixed(1)}ms | threshold=${TIMEOUT_MS}ms | suiteExit=${r.code} | failedTests=${t.names.join(' ; ') || 'none'}`);
  return red || slow;
}

/** The mutation, applied + reverted around the run (the restore is in `finally`). */
function runMutated(original, mutated, jsonPath, emit) {
  writeFileSync(CONFIG, mutated, 'utf8');
  try { return mutatedRun(jsonPath, emit); } finally { writeFileSync(CONFIG, original, 'utf8'); }
}

/** The residue table (the SHA before == the SHA after). */
function verifyResidue(before, emit) {
  const after = sha(CONFIG);
  const good = before === after;
  emit(`${good ? 'OK  ' : 'FAIL'} | residue verify | vitest.config.ts | before=${before} | after=${after}`);
  return good;
}

/** The final verdict of the proof (PROVEN + CLEAN ⇒ exit 0). */
function emitVerdict(detected, clean, before, emit) {
  const proven = detected && clean;
  emit(`${proven ? 'PROVEN' : 'NOT-PROVEN'} | the git-heavy project isolation is what keeps ${TARGET_REL} under the 5.000 ms timeout`);
  if (clean) emit(`RESTORED=byte-exact | extension/vitest.config.ts | before=${before} | after=${sha(CONFIG)}`);
  emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
  return proven;
}

/** The header of the proof log (the run conditions, read from the config). */
function emitHeader(emit) {
  const code = readFileSync(CONFIG, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').split(/\r?\n/).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  const pick = (re, dflt) => (code.match(re) || [, dflt])[1];
  emit('=== SA4E-445 gate #32 mutation proof — the git-heavy vitest project ===');
  emit(`--- target: ${TARGET_REL} ---`);
  emit(`--- vitest runs: pool=${pick(/pool:\s*['"]([\w-]+)['"]/, 'default(forks)')} · fileParallelism=${pick(/fileParallelism:\s*(true|false)/, 'default(true)')} · retry=${pick(/retry:\s*(\d+)/, 'default(0)')} (config: ${CONFIG}) ---`);
  emit('--- the runs use --retry=0 (CLI instrument: the config retry would MASK the timeout via a warm-cache retry) ---');
  emit('--- the runs are the WHOLE suite (786 files) = the real pool shape of the gate ---');
  emit('--- the verdict is TARGET-SCOPED (the unrelated sibling flakes must not decide this proof) ---');
}

/** The mutation + the fail-loud anchor check (null = an anchor is not unique). */
function prepareMutation(original, emit) {
  const mutated = applyMutation(original);
  if (mutated !== null) return mutated;
  emit('SKIP: a mutation anchor matched 0 or >1 times (expected 1) — a non-unique anchor is NOT a proof');
  return null;
}

/** The NOT-PROVEN exit (the reason is already in the log). */
function fail(emit) {
  emit('EXITCODE=1');
  return 1;
}

/** Run the whole proof; returns the exit code (0 = PROVEN + CLEAN). */
function main() {
  const emit = (line) => { console.log(line); appendFileSync(LOG, `${line}\n`, 'utf8'); };
  writeFileSync(LOG, '', 'utf8');
  mkdirSync(TMP, { recursive: true });
  emitHeader(emit);
  const original = readFileSync(CONFIG, 'utf8');
  const before = sha(CONFIG);
  const mutated = prepareMutation(original, emit);
  if (mutated === null) return fail(emit);
  if (!controlRun(join(TMP, 'control.json'), emit)) {
    emit('NOT-PROVEN: the CONTROL (unmutated) run is NOT green — the mutation is NOT credited');
    return fail(emit);
  }
  const detected = runMutated(original, mutated, join(TMP, 'mutated.json'), emit);
  const clean = verifyResidue(before, emit);
  const proven = emitVerdict(detected, clean, before, emit);
  emit(`EXITCODE=${proven ? 0 : 1}`);
  return proven ? 0 : 1;
}

process.exit(main());
