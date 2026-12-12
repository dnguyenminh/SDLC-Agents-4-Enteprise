// SA4E-445 — VÒNG 6.2.2 (HM6 — DEEP COMPACT CONTEXT) — MUTATION PROOF.
//
// WHAT IS PROVED (10 mutations, one per acceptance criterion of the brief):
//   the NEW suite `sa4e-445-uat-round622-hm6-deep-compact.test.ts` really
//   pins the behaviour of the deep compact context — it is NOT a suite that
//   stays green whatever the code does.
//
// THE DISCIPLINE (the template `mutation-proof-git-heavy-project.mjs`):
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
const LOG = join(HERE, 'mutation-proof-hm6-deep-compact.log');
const TMP = join(tmpdir(), 'sa4e-445-mutation-hm6');
/** The suite under proof (the 15 acceptance criteria of HM6). */
const TARGET_REL = 'src/pi-workflow/__tests__/sa4e-445-uat-round622-hm6-deep-compact.test.ts';

const BUDGET = 'extension/src/pi-workflow/peer/worker-compaction-block-budget.ts';
const SECTIONS = 'extension/src/pi-workflow/peer/worker-compaction-block-sections.ts';
const PARSER = 'extension/src/pi-workflow/peer/models/compaction-summary-parse.ts';
const HEADERS = 'extension/src/pi-workflow/peer/models/compaction-summary-headers.ts';
const SUMMARY = 'extension/src/pi-workflow/peer/models/compaction-summary.ts';
const ERRORS = 'extension/src/pi-workflow/peer/worker-compaction-context-errors.ts';
const PROMPT = 'extension/src/pi-workflow/peer/worker-compaction-digest-sections.ts';

/** The 10 mutations (each one targets ONE acceptance criterion). */
const MUTATIONS = [
  {
    id: 'M1', ac: '(AC-12)', file: BUDGET, what: 'the hard cap of the block 4000 → 1600 (the old squeeze)',
    edits: [['export const MAX_COMPACTION_CHARS = 4000;', 'export const MAX_COMPACTION_CHARS = 1600;']],
  },
  {
    id: 'M2', ac: '(AC-1)', file: BUDGET, what: 'the budget stops following the REAL context window',
    edits: [['  return Math.max(1, Math.min(MAX_COMPACTION_CHARS, fromWindow));',
      '  return Math.max(1, Math.min(MAX_COMPACTION_CHARS, Math.max(MAX_COMPACTION_CHARS, fromWindow)));']],
  },
  {
    id: 'M3', ac: '(AC-2)', file: BUDGET, what: 'the weights are inverted (Requirements > Decisions)',
    edits: [['  Requirements: 9,', '  Requirements: 45,']],
  },
  {
    id: 'M4', ac: '(AC-9)', file: SECTIONS, what: 'the LLM REPLACES the host line of the Objective',
    edits: [["    { title: 'Objective', lines: mergeLines([hostObjective(input.task)], llm.objective), priority: 60 },",
      "    { title: 'Objective', lines: mergeLines([], llm.objective), priority: 60 },"]],
  },
  {
    id: 'M5', ac: '(AC-9)', file: SECTIONS, what: 'the Next Move host contract is no longer LAST',
    edits: [["    { title: 'Next Move', lines: mergeLines(llm.nextMove, hostNextMove(input.isSynthesis)), priority: 90 },",
      "    { title: 'Next Move', lines: mergeLines(hostNextMove(input.isSynthesis), llm.nextMove), priority: 90 },"]],
  },
  {
    id: 'M6', ac: '(AC-3)', file: HEADERS, what: 'the parser loses the Work State buckets',
    edits: [["const SUBTITLE_BUCKETS: Record<string, keyof CompactionSections> = {\n  Completed: 'completed',\n  Active: 'active',\n  Blocked: 'blocked',\n};",
      'const SUBTITLE_BUCKETS: Record<string, keyof CompactionSections> = {};']],
  },
  {
    id: 'M7', ac: '(AC-4)', file: PARSER, what: 'the parser depends on the ORDER of the legacy headers',
    edits: [["  const bucket = LEGACY_HEADERS[header.title.toUpperCase()];\n  if (!bucket) return;\n  state.bucket = bucket;",
      "  const bucket = LEGACY_HEADERS[header.title.toUpperCase()];\n  if (!bucket) return;\n  if (state.bucket === 'importantContext' && bucket === 'decisions') return;\n  state.bucket = bucket;"]],
  },
  {
    id: 'M8', ac: '(AC-10)', file: ERRORS, what: 'the ledger error lines are never read',
    edits: [['    if (!entry || !isErrorEntry(entry)) continue;', '    if (true) continue;']],
  },
  {
    id: 'M9', ac: '(AC-7)', file: PROMPT, what: 'the digest prompt stops at the 2-section format',
    edits: [['    ...compactionSectionSkeleton(),', '    // MUTATED: the digest prompt stopped at the 2-section format.']],
  },
  {
    id: 'M10', ac: '(AC-15)', file: SUMMARY, what: 'a missing section leaks undefined',
    edits: [['    objective: s?.objective ?? [],', '    objective: s?.objective as unknown as string[],']],
  },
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
  emit('=== SA4E-445 Vòng 6.2.2 (HM6 — DEEP COMPACT CONTEXT) mutation proof ===');
  emit(`--- target: ${TARGET_REL} ---`);
  emit('--- the runs: node node_modules/vitest/vitest.mjs run --retry=0 (cwd=extension, pool=forks) ---');
  emit('--- the verdict is TARGET-SCOPED: the failed test must NAME the target AC ---');
  emit(`--- mutations: ${MUTATIONS.length} (one per acceptance criterion) ---`);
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
