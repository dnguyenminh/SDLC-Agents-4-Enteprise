// SA4E-445 — VÒNG 6.2.2 (HM7 — SERVED WINDOW DETECTION) — MUTATION PROOF.
//
// WHAT IS PROVED (10 mutations, one per branch of the served-window priority
// + 2 on the static catalog that the module split must NOT alter):
//   the NEW suite `sa4e-445-uat-round622-hm7-served-window.test.ts` really
//   pins the SERVED window of a local LLM server — it is NOT a suite that
//   stays green whatever the code does.
//
// THE DISCIPLINE (the template `mutation-proof-hm6-deep-compact.mjs`):
//   1. the CONTROL (unmutated) run MUST be green — otherwise the mutation is
//      NOT credited;
//   2. the MUTATED run MUST go red AND the failure MUST name the target AC;
//   3. the file is restored BYTE-EXACT (SHA-256 before == after);
//   4. the residue table at the end MUST be CLEAN (0 residue).
//
// THE RUNS: `node node_modules/vitest/vitest.mjs` (NOT `npx`), cwd = `extension/`,
// `--retry=0` (a warm-cache retry would MASK a failure), the target file only.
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
const LOG = join(HERE, 'mutation-proof-hm7-served-window.log');
const TMP = join(tmpdir(), 'sa4e-445-mutation-hm7');
/** The suite under proof (the 8 acceptance criteria of HM7). */
const TARGET_REL = 'src/mcp/providers/__tests__/sa4e-445-uat-round622-hm7-served-window.test.ts';

const DETECT = 'extension/src/mcp/providers/openai-model-detect.ts';
const GATEWAY = 'extension/src/chat-panel/chat-models-gateway.ts';
const CATALOG = 'extension/src/chat-panel/chat-models-catalog.ts';

/** The anchor lines of the priority chain (kept in ONE place ⇒ the edits stay exact). */
const META = '  if (typeof model.meta?.n_ctx === "number" && model.meta.n_ctx > 0) return model.meta.n_ctx;';
const CTX = '  if (typeof model.context_length === "number" && model.context_length > 0) return model.context_length;';
const LOADED = '  if (typeof model.loaded_context_length === "number" && model.loaded_context_length > 0) return model.loaded_context_length;';
const G_META = '  if (typeof m.meta?.n_ctx === "number" && m.meta.n_ctx > 0) return m.meta.n_ctx;';
const G_CTX = '  if (typeof m.context_length === "number" && m.context_length > 0) return m.context_length;';

/** The 8 mutations (each one targets ONE branch of the served-window priority). */
const MUTATIONS = [
  { id: 'M1', ac: '(AC-1)', file: DETECT, what: 'the priority is reverted (context_length wins over meta.n_ctx)',
    edits: [[`${META}\n${CTX}`, `${CTX}\n${META}`]] },
  { id: 'M2', ac: '(AC-1)', file: DETECT, what: 'the meta.n_ctx branch is dropped',
    edits: [[`${META}\n`, '']] },
  { id: 'M3', ac: '(AC-1)', file: DETECT, what: 'meta.n_ctx is read as meta.n_ctx_train (the TRAIN window)',
    edits: [['  meta?: { n_ctx?: number };', '  meta?: { n_ctx?: number; n_ctx_train?: number };'],
      [META, '  if (typeof model.meta?.n_ctx_train === "number" && model.meta.n_ctx_train > 0) return model.meta.n_ctx_train;']] },
  { id: 'M4', ac: '(AC-2)', file: DETECT, what: 'the LM Studio loaded_context_length branch is dropped',
    edits: [[`${LOADED}\n`, '']] },
  { id: 'M5', ac: '(AC-5)', file: DETECT, what: 'the --ctx-size launch-arg fallback is dropped',
    edits: [['  return parseCtxSizeArg(model.status?.args);', '  return undefined;']] },
  { id: 'M6', ac: '(AC-3)', file: DETECT, what: 'the window is hardcoded to 16384',
    edits: [['  if (!model) return undefined;', '  if (!model) return undefined;\n  if (model.id) return 16384;']] },
  { id: 'M7', ac: '(AC-6)', file: GATEWAY, what: 'the webview priority is reverted (context_length wins over meta.n_ctx)',
    edits: [[`${G_META}\n${G_CTX}`, `${G_CTX}\n${G_META}`]] },
  { id: 'M8', ac: '(AC-6)', file: GATEWAY, what: 'the webview meta.n_ctx branch is dropped',
    edits: [[`${G_META}\n`, '']] },
  { id: 'M9', ac: '(AC-9)', file: CATALOG, what: 'the anthropic model claude-opus-4-6 is dropped from the static catalog',
    edits: [['    { id: "claude-opus-4-6", name: "Claude Opus 4.6", rateMultiplier: 2.2 },\n', '']] },
  { id: 'M10', ac: '(AC-9)', file: CATALOG, what: 'the ollama display name DeepSeek Coder v2 is re-cased (v2 -> V2)',
    edits: [['    { id: "deepseek-coder-v2", name: "DeepSeek Coder v2" },',
      '    { id: "deepseek-coder-v2", name: "DeepSeek Coder V2" },']] },
];

/** The SHA-256 of a file (the byte-exact proof of the restore). */
export function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Apply the edits of a mutation; null when an anchor is NOT unique (fail-loud). */
export function applyMutation(original, edits) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  let out = original;
  for (const [from0, to0] of edits) {
    const from = from0.replace(/\n/g, eol);
    const to = to0.replace(/\n/g, eol);
    if (out.split(from).length - 1 !== 1) return null;
    out = out.replace(from, to);
  }
  return out;
}

/** The target file's outcome in the JSON report (one entry per vitest project). */
export function parseTarget(jsonPath) {
  let report = {};
  try { report = JSON.parse(readFileSync(jsonPath, 'utf8')); } catch { report = {}; }
  const entries = (report.testResults ?? [])
    .filter((t) => String(t.name).replace(/\\/g, '/').endsWith(TARGET_REL));
  const assertions = entries.flatMap((t) => t.assertionResults ?? []);
  const failed = assertions.filter((a) => a.status === 'failed');
  return { entries: entries.length, total: assertions.length, failed: failed.length, names: failed.map((a) => a.title) };
}

/** Run the target suite (the real vitest binary, cwd = extension). */
export function runTarget(jsonPath) {
  const args = ['run', '--retry=0', '--reporter=default', '--reporter=json', `--outputFile=${jsonPath}`, TARGET_REL];
  const r = spawnSync(process.execPath, [ENTRY, ...args], {
    cwd: EXT, encoding: 'utf8', shell: false, timeout: 600000, maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? -1, ...parseTarget(jsonPath) };
}

/** Prepare ONE mutation (the file + the original bytes + the mutated text). */
export function prepare(m) {
  const file = join(REPO, m.file);
  const original = readFileSync(file, 'utf8');
  const mutated = applyMutation(original, m.edits);
  if (mutated === null) return null;
  return { file, original, mutated, before: sha(file) };
}

/** The CONTROL run (the unmutated suite MUST be green). */
export function controlRun(m, emit) {
  const control = runTarget(join(TMP, `${m.id}-control.json`));
  const ok = control.entries > 0 && control.failed === 0;
  emit(`${m.id} | CONTROL(unmutated)=${ok ? 'PASS' : 'FAIL'} | target=${TARGET_REL} | tests=${control.total} | failed=${control.failed} | exit=${control.code}`);
  return ok;
}

/** The MUTATED run (the suite MUST go red AND name the target AC). */
export function mutatedRun(m, prep, emit) {
  writeFileSync(prep.file, prep.mutated, 'utf8');
  let after;
  try { after = runTarget(join(TMP, `${m.id}-mutated.json`)); }
  finally { writeFileSync(prep.file, prep.original, 'utf8'); }
  const named = after.names.some((n) => n.includes(m.ac));
  const clean = sha(prep.file) === prep.before;
  emit(`${m.id} | MUTATED=${after.failed > 0 ? 'FAIL(expected)' : 'PASS(NOT-PROVEN)'} | targetAC=${m.ac} | failed=${after.failed} | named=${named ? 'yes' : 'no'} | failedTests=${after.names.join(' ; ') || 'none'} | exit=${after.code}`);
  emit(`${m.id} | RESTORED=${clean ? 'byte-exact' : 'BROKEN'} | ${m.file} | before=${prep.before} | after=${sha(prep.file)}`);
  return { detected: after.failed > 0 && named, clean };
}

/** Run ONE mutation (control → mutate → mutated → restore). */
export function runOne(m, emit) {
  const prep = prepare(m);
  if (!prep) {
    emit(`${m.id} | SKIP: an anchor matched 0 or >1 times — a non-unique anchor is NOT a proof`);
    return false;
  }
  const controlOk = controlRun(m, emit);
  const after = mutatedRun(m, prep, emit);
  return controlOk && after.detected && after.clean;
}

/** The header of the proof log (the run conditions). */
export function emitHeader(emit) {
  emit('=== SA4E-445 Vòng 6.2.2 (HM7 — SERVED WINDOW DETECTION) mutation proof ===');
  emit(`--- target: ${TARGET_REL} ---`);
  emit('--- the runs: node node_modules/vitest/vitest.mjs run --retry=0 (cwd=extension, pool=forks) ---');
  emit('--- the verdict is TARGET-SCOPED: the failed test must NAME the target AC ---');
  emit(`--- mutations: ${MUTATIONS.length} (one per branch of the served-window priority) ---`);
  emit(`--- source SHA-256 (before): ${DETECT}=${sha(join(REPO, DETECT))} ---`);
  emit(`--- source SHA-256 (before): ${GATEWAY}=${sha(join(REPO, GATEWAY))} ---`);
  emit(`--- source SHA-256 (before): ${CATALOG}=${sha(join(REPO, CATALOG))} ---`);
}

/** Run the whole proof; returns the exit code (0 = PROVEN + CLEAN). */
function main() {
  const emit = (line) => { console.log(line); appendFileSync(LOG, `${line}\n`, 'utf8'); };
  writeFileSync(LOG, '', 'utf8');
  mkdirSync(TMP, { recursive: true });
  emitHeader(emit);
  const before = new Map(MUTATIONS.map((m) => [m.file, sha(join(REPO, m.file))]));
  let proven = 0;
  for (const m of MUTATIONS) {
    emit(`--- ${m.id} | ${m.what} | targetAC=${m.ac} ---`);
    if (runOne(m, emit)) { proven += 1; emit(`${m.id} | PROVEN`); }
    else emit(`${m.id} | NOT-PROVEN`);
  }
  const clean = MUTATIONS.every((m) => sha(join(REPO, m.file)) === before.get(m.file));
  emit(`${proven}/${MUTATIONS.length} PROVEN`);
  emit(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
  emit(`EXITCODE=${proven === MUTATIONS.length && clean ? 0 : 1}`);
  return proven === MUTATIONS.length && clean ? 0 : 1;
}

process.exit(main());
