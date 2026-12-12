// SA4E-445 — GATE #31 — MUTATION PROOF của fix "mock the extension runtime".
//
// VẤN ĐỀ: canonical gate #31 FULL FAIL — 1 test timeout trong
// `extension/src/pi-workflow/__tests__/pi-workflow-adapter.e2e.test.ts`
// ("Error: Test timed out in 5000ms.").
// GỐC RỄ: file test DUY NHẤT dựng `PiWorkflowAdapter` mà KHÔNG mock
// `../pi-extension-runtime.js` ⇒ `getPiExtensionAgentTools()` nạp extension
// pi.dev THẬT (`@juicesharp/rpiv-*`, `@cortexkit/aft-pi`) ~4,85 s ở lần gọi
// ĐẦU TIÊN ⇒ sát ngưỡng timeout 5.000 ms ⇒ CPU contention của 24 worker làm
// vượt ngưỡng. Đây là latent fragility của TEST, KHÔNG phải lỗi sản phẩm.
//
// FIX: thêm `vi.mock('../pi-extension-runtime.js', ...)` (3 export) — đúng
// pattern `pi-agent-session-host.test.ts:72-75` / `bridge-wiring-legacy-tools.test.ts:38-41`.
// `@earendil-works/pi-coding-agent` KHÔNG bị mock ⇒ "real builtin registry" vẫn
// được kiểm chứng thật. KHÔNG nới timeout.
//
// MUTATION: GỠ khối `vi.mock('../pi-extension-runtime.js', ...)` ⇒ test phải ĐỎ.
//
// ⚠ VỀ VIỆC MASKED-BY-RETRY (đo được, không phải giả định):
//   `extension/vitest.config.ts` có `retry: 2` ⇒ một attempt timeout ĐƯỢC CỨU
//   bởi lần retry (cache extension đã ấm) ⇒ file MUTATED vẫn XANH khi chạy
//   RIÊNG. Vì vậy proof chạy với `--retry=0` (CLI instrument — KHÔNG sửa config,
//   KHÔNG sửa timeout) để lộ đúng cái timeout mà gate #31 đã thấy.
//   CÁCH ĐO (không đoán): reporter `default` in "(retry x1)" khi có retry.
//
// ĐIỀU KIỆN CHẠY (đọc từ `extension/vitest.config.ts`, KHÔNG hardcode):
//   pool=forks · fileParallelism=true · retry=2 (bị override bằng --retry=0).
//   Proof chạy file đích + 120 file anh em trong MỘT invocation ⇒ pool song
//   song thật (đúng hình dạng của gate) để tái tạo contention.
//
// VERDICT SCOPED-TARGET: verdict quyết định bằng KẾT QUẢ CỦA FILE ĐÍCH
//   (`FAIL <target>`), KHÔNG phải exit code của cả batch — vì các file anh em
//   có flake riêng (không liên quan) và không được quyết định proof này.
//
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần
// (0 hoặc >1 ⇒ SKIP + fail-loud, KHÔNG tính PROVEN); file được restore
// BYTE-EXACT trong `finally`; bảng verify cuối in SHA trước/sau.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const EXT = join(REPO, 'extension');
const ENTRY = join(REPO, 'node_modules', 'vitest', 'vitest.mjs');
const LOG = join(HERE, 'mutation-proof-e2e-extension-mock.log');

/** The file under proof (the test that carried the gate #31 timeout). */
const TARGET_REL = 'src/pi-workflow/__tests__/pi-workflow-adapter.e2e.test.ts';
const TARGET_ABS = join(EXT, ...TARGET_REL.split('/'));
/** The sibling batch size (the pool shape of the gate, a fraction of its CPU). */
const BATCH_SIZE = 120;

/** The mock block to remove (CRLF — the file on disk uses CRLF). */
const MOCK_BLOCK = [
  "vi.mock('../pi-extension-runtime.js', () => ({",
  '  getPiExtensionEntries: vi.fn(() => []),',
  '  getPiExtensionAgentTools: vi.fn(async () => ({ tools: [] as unknown[], loaded: [], skipped: [] })),',
  '  clearPiExtensionRuntimeCache: vi.fn(),',
  '}));',
].join('\r\n');

/** The SHA-256 of a file (the byte-exact proof of the restore). */
export function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** The vitest settings of the extension (read from the config, never hardcoded). */
export function vitestSettings() {
  const file = join(EXT, 'vitest.config.ts');
  const code = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ').split(/\r?\n/).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  const pick = (re, dflt) => (code.match(re) || [, dflt])[1];
  return {
    configFile: file,
    pool: pick(/pool:\s*['"]([\w-]+)['"]/, 'default(forks)'),
    fileParallelism: pick(/fileParallelism:\s*(true|false)/, 'default(true)'),
    retry: pick(/retry:\s*(\d+)/, 'default(0)'),
  };
}

/** The sibling test files (the real pool shape of the gate). */
export function siblingBatch() {
  const dir = join(EXT, 'src', 'pi-workflow', '__tests__');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.test.ts') && f !== TARGET_REL.split('/').pop())
    .slice(0, BATCH_SIZE);
}

/** Run vitest over the target + the batch in ONE invocation. */
export function vitestBatch(batch) {
  const files = [TARGET_REL, ...batch.map((f) => `src/pi-workflow/__tests__/${f}`)];
  const r = spawnSync(process.execPath, [ENTRY, 'run', ...files, '--reporter=default', '--retry=0'], {
    cwd: EXT, encoding: 'utf8', shell: false, timeout: 900000, maxBuffer: 64 * 1024 * 1024,
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  return {
    code: r.status ?? -1,
    targetFail: out.includes(`FAIL  ${TARGET_REL}`),
    timeout: out.includes('Test timed out'),
    line: (out.match(/pi-workflow-adapter\.e2e\.test\.ts \([^)]*\) [\d.]+ms/) || [''])[0].trim(),
    summary: (out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' '),
  };
}

/** Apply the mutation; null when the anchor is NOT unique (fail-loud). */
export function mutate(original) {
  const hits = original.split(MOCK_BLOCK).length - 1;
  if (hits !== 1) return null;
  return original.replace(MOCK_BLOCK, '// MUTATED: the extension-runtime mock was REMOVED');
}

/** One CONTROL run: the target file MUST be green. */
export function controlRun(batch, emit) {
  const r = vitestBatch(batch);
  const ok = !r.targetFail;
  emit(`CONTROL(unmutated)=${ok ? 'PASS' : 'FAIL'} | targetFail=${r.targetFail} | ${r.line} | ${r.summary}`);
  return ok;
}

/** One MUTATED run: the target file MUST go red. */
export function mutatedRun(batch, emit) {
  const r = vitestBatch(batch);
  const red = r.targetFail;
  emit(`MUTATED=${red ? 'FAIL(expected)' : 'PASS(NOT-PROVEN)'} | targetFail=${r.targetFail} | timeout=${r.timeout} | ${r.line} | ${r.summary}`);
  return red;
}

/** The residue table (the SHA before == the SHA after). */
function verifyResidue(before, emit) {
  const after = sha(TARGET_ABS);
  const good = before === after;
  emit(`${good ? 'OK  ' : 'FAIL'} | residue verify | ${TARGET_REL} | before=${before} | after=${after}`);
  return good;
}

/** The header of the proof log (the run conditions, read from the config). */
function emitHeader(emit) {
  const s = vitestSettings();
  emit('=== SA4E-445 gate #31 mutation proof — the extension-runtime mock ===');
  emit(`--- target: ${TARGET_REL} ---`);
  emit(`--- vitest runs: pool=${s.pool} · fileParallelism=${s.fileParallelism} · retry=${s.retry} (config: ${s.configFile}) ---`);
  emit('--- the runs use --retry=0 (CLI instrument: the config retry would MASK the timeout via a warm-cache retry) ---');
}

/** The mutation, applied + reverted around the run (the restore is in `finally`). */
function runMutated(original, mutated, batch, emit) {
  writeFileSync(TARGET_ABS, mutated, 'utf8');
  try { return mutatedRun(batch, emit); } finally { writeFileSync(TARGET_ABS, original, 'utf8'); }
}

/** The final verdict of the proof (PROVEN + CLEAN ⇒ exit 0). */
function emitVerdict(red, clean, before, emit) {
  const proven = red && clean;
  emit(`${proven ? 'PROVEN' : 'NOT-PROVEN'} | the extension-runtime mock is what keeps ${TARGET_REL} stable`);
  if (clean) emit(`RESTORED=byte-exact | ${TARGET_REL} | before=${before} | after=${sha(TARGET_ABS)}`);
  emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
  return proven;
}

/** The mutation + the fail-loud anchor check (null = the anchor is not unique). */
function prepareMutation(original, emit) {
  const mutated = mutate(original);
  if (mutated !== null) return mutated;
  const hits = original.split(MOCK_BLOCK).length - 1;
  emit(`SKIP: the mock anchor matched ${hits}x (expected 1) — a non-unique anchor is NOT a proof`);
  return null;
}

/** Run the whole proof; returns the exit code (0 = PROVEN + CLEAN). */
function main() {
  const emit = (line) => { console.log(line); appendFileSync(LOG, `${line}\n`, 'utf8'); };
  writeFileSync(LOG, '', 'utf8');
  emitHeader(emit);
  const original = readFileSync(TARGET_ABS, 'utf8');
  const before = sha(TARGET_ABS);
  const mutated = prepareMutation(original, emit);
  if (mutated === null) return 1;
  const batch = siblingBatch();
  emit(`--- the batch: ${batch.length} sibling files + the target, in ONE invocation (the real pool shape) ---`);
  emit('--- the verdict is TARGET-SCOPED (the unrelated sibling flakes must not decide this proof) ---');
  if (!controlRun(batch, emit)) {
    emit('NOT-PROVEN: the CONTROL (unmutated) run is NOT green — the mutation is NOT credited');
    return 1;
  }
  const red = runMutated(original, mutated, batch, emit);
  const clean = verifyResidue(before, emit);
  return emitVerdict(red, clean, before, emit) ? 0 : 1;
}

process.exit(main());
