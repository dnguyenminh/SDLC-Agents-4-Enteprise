// SA4E-450 — SANITIZER DRIFT FAIL-SAFE — MUTATION PROOF (the runner).
//
// WHAT IS PROVED (21 mutations, one per rule of the fail-safe — the cases
// live in `mutation-proof-sa4e-450-cases.mjs`):
//   the SA4E-450 suites really pin the SANITIZER DRIFT FAIL-SAFE — they are
//   NOT suites that stay green whatever the production code does.
//
// THE DISCIPLINE (the template `mutation-proof-hm7-served-window.mjs`):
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
import { MUTATIONS, TARGET_RELS } from './mutation-proof-sa4e-450-cases.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const EXT = join(REPO, 'extension');
const ENTRY = join(REPO, 'node_modules', 'vitest', 'vitest.mjs');
const LOG = join(HERE, 'mutation-proof-sa4e-450.log');
const TMP = join(tmpdir(), 'sa4e-450-mutation');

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

/** The target files' outcome in the JSON report (one entry per vitest project). */
export function parseTarget(jsonPath) {
  let report = {};
  try { report = JSON.parse(readFileSync(jsonPath, 'utf8')); } catch { report = {}; }
  const entries = (report.testResults ?? [])
    .filter((t) => TARGET_RELS.some((rel) => String(t.name).replace(/\\/g, '/').endsWith(rel)));
  const assertions = entries.flatMap((t) => t.assertionResults ?? []);
  const failed = assertions.filter((a) => a.status === 'failed');
  return { entries: entries.length, total: assertions.length, failed: failed.length, names: failed.map((a) => a.title) };
}

/** Run the target suites (the real vitest binary, cwd = extension). */
export function runTarget(jsonPath) {
  const args = ['run', '--retry=0', '--reporter=default', '--reporter=json', `--outputFile=${jsonPath}`, ...TARGET_RELS];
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
  emit(`${m.id} | CONTROL(unmutated)=${ok ? 'PASS' : 'FAIL'} | targets=${TARGET_RELS.length} | tests=${control.total} | failed=${control.failed} | exit=${control.code}`);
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

/** EVERY source of the ticket (the SHA-256 of each one is logged). */
const TICKET_SOURCES = [
  'extension/src/pi-workflow/peer/finding-line-content.ts',
  'extension/src/pi-workflow/peer/finding-line-bounds.ts',
  'extension/src/pi-workflow/peer/finding-line-range.ts',
  'extension/src/pi-workflow/peer/finding-line-drift.ts',
  'extension/src/pi-workflow/peer/finding-block-split.ts',
  'extension/src/pi-workflow/peer/finding-cite-marks.ts',
  'extension/src/pi-workflow/peer/finding-cite-claims.ts',
  'extension/src/pi-workflow/peer/finding-claim-ownership.ts',
  'extension/src/pi-workflow/peer/finding-claim-fallback.ts',
  'extension/src/pi-workflow/peer/finding-claim-subject.ts',
  'extension/src/pi-workflow/peer/anchor-comment-strip.ts',
  'extension/src/pi-workflow/peer/report-confirmed-pass.ts',
  'extension/src/pi-workflow/peer/report-confirmed-scope.ts',
  'extension/src/pi-workflow/peer/report-heading-claim.ts',
  'extension/src/pi-workflow/peer/report-missing-citations-pass.ts',
  'extension/src/pi-workflow/peer/report-block-verdict.ts',
  'extension/src/pi-workflow/peer/report-block-downgrade.ts',
  'extension/src/pi-workflow/peer/report-sanitize.ts',
  'extension/src/pi-workflow/peer/source-matcher.ts',
  'extension/src/pi-workflow/peer/source-matcher-anchors.ts',
  'extension/src/pi-workflow/peer/source-matcher-fences.ts',
  'scripts/uat/live-e2e-ctx-size.mjs',
  'scripts/uat/live-e2e-probe.mjs',
];

/** The header of the proof log (the run conditions). */
export function emitHeader(emit) {
  emit('=== SA4E-450 SANITIZER DRIFT FAIL-SAFE mutation proof ===');
  for (const t of TARGET_RELS) emit(`--- target: ${t} ---`);
  emit('--- the runs: node node_modules/vitest/vitest.mjs run --retry=0 (cwd=extension) ---');
  emit('--- the verdict is TARGET-SCOPED: the failed test must NAME the target AC ---');
  emit(`--- mutations: ${MUTATIONS.length} (one per rule of the fail-safe) ---`);
  for (const f of [...new Set(MUTATIONS.map((m) => m.file))]) {
    emit(`--- source SHA-256 (before): ${f}=${sha(join(REPO, f))} ---`);
  }
  emit('--- source SHA-256 (current, every source of the ticket) ---');
  for (const f of TICKET_SOURCES) emit(`--- source SHA-256: ${f}=${sha(join(REPO, f))} ---`);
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
