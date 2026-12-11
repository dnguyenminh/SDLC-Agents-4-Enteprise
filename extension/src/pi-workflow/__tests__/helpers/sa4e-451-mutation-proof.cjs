// SA4E-451 — the MUTATION PROOF (the regression tests are RED on the pre-fix
// code, GREEN on the fixed code).
//
// WHAT IT PROVES (8 mutations — one per production rule of the fix):
//   the SA4E-451 suites really pin the fix — they are NOT suites that stay
//   green whatever the production code does.
//
// THE DISCIPLINE (the template `mutation-proof-sa4e-450.mjs`):
//   1. the CONTROL (unmutated) run MUST be green — otherwise the mutation is
//      NOT credited;
//   2. the MUTATED run MUST go red AND the failure MUST name the target AC;
//   3. the file is restored BYTE-EXACT (SHA-256 before == after) — the restore
//      lives in a `finally`, so a crash NEVER leaves a mutation behind;
//   4. the residue table at the end MUST be CLEAN (0 residue).
//
// NOTHING in git is touched (no checkout / reset / restore / stash): the
// mutation is a plain in-place text edit and the restore is a byte copy of a
// backup taken in the same run.
//
// Usage (from the `extension/` workspace):
//   node src/pi-workflow/__tests__/helpers/sa4e-451-mutation-proof.cjs
//
// Exit code 0 = the proof passed.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { TESTS, MUTATIONS } = require('./sa4e-451-mutation-cases.cjs');

/** The repo root (this file lives in `extension/src/pi-workflow/__tests__/helpers/`). */
const REPO = path.resolve(__dirname, '../../../../..');
/** The extension workspace (the vitest run happens there). */
const EXT = path.join(REPO, 'extension');
/** The scratch dir (never the repo). */
const SCRATCH = path.join(os.tmpdir(), 'opencode', 'sa4e-451-mutation-proof');

/** The sha256 of a file. */
function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
}

/** The vitest entry point (the extension has no own node_modules — the root has). */
function vitestEntry() {
  const candidates = [
    path.join(EXT, 'node_modules', 'vitest', 'vitest.mjs'),
    path.join(REPO, 'node_modules', 'vitest', 'vitest.mjs'),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('vitest.mjs not found in ' + candidates.join(' / '));
}

/** The number of occurrences of an anchor (a string or a RegExp) in a text. */
function occurrences(text, anchor) {
  if (anchor instanceof RegExp) return (text.match(anchor) || []).length;
  return text.split(anchor).length - 1;
}

/** The failed test names of a vitest JSON report. */
function failedNames(jsonPath) {
  let report = {};
  try { report = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch { report = {}; }
  return (report.testResults || [])
    .flatMap((t) => t.assertionResults || [])
    .filter((a) => a.status === 'failed')
    .map((a) => a.title);
}

/** Run the SA4E-451 regression tests; returns the exit code + the failed names. */
function runTests(tag) {
  const jsonPath = path.join(SCRATCH, `${tag}.json`);
  const res = spawnSync(
    process.execPath,
    [vitestEntry(), 'run', '--retry=0', '--reporter=default', '--reporter=json',
      `--outputFile=${jsonPath}`, ...TESTS],
    { cwd: EXT, encoding: 'utf8', shell: false, maxBuffer: 64 * 1024 * 1024 },
  );
  if (res.error) {
    console.error('  vitest spawn error: ' + res.error.message);
    return { code: 1, names: [] };
  }
  return { code: typeof res.status === 'number' ? res.status : 1, names: failedNames(jsonPath) };
}

/** The backup path of a mutated file. */
function backupPath(m) {
  return path.join(SCRATCH, m.id + '-' + path.basename(m.file));
}

/** Back up every mutated file. */
function backupAll() {
  fs.mkdirSync(SCRATCH, { recursive: true });
  for (const m of MUTATIONS) fs.copyFileSync(path.join(REPO, m.file), backupPath(m));
}

/** Restore ONE mutated file byte-exact; returns true when the hashes match. */
function restoreOne(m) {
  const dst = path.join(REPO, m.file);
  try {
    fs.copyFileSync(backupPath(m), dst);
  } catch (e) {
    console.log(`  RESTORE FAIL ${m.file}: ${e.message}`);
    return false;
  }
  const same = sha(backupPath(m)) === sha(dst);
  console.log(`  RESTORED ${m.file} byte-exact=${same}`);
  return same;
}

/** Mutate one file in place; returns false when the anchor is not UNIQUE. */
function mutate(m) {
  const file = path.join(REPO, m.file);
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const hits = occurrences(text, m.from);
  if (hits !== 1) {
    console.error(`  MUTATE FAIL: the anchor matched ${hits} times in ${m.file} (${m.id}) — a non-unique anchor is NOT a proof`);
    return false;
  }
  fs.writeFileSync(file, text.replace(m.from, m.to), 'utf8');
  console.log(`  MUTATED ${m.file} — ${m.why}`);
  return true;
}

/** Run ONE mutation: mutate → test (must be RED + named) → restore (finally). */
function runOne(m) {
  const before = sha(path.join(REPO, m.file));
  let ok = false;
  try {
    const control = runTests(`${m.id}-control`);
    const controlOk = control.code === 0;
    console.log(`${m.id} | CONTROL(unmutated)=${controlOk ? 'PASS' : 'FAIL'} | targets=${TESTS.length} | exit=${control.code}`);
    if (!controlOk) return false;
    if (!mutate(m)) return false;
    const after = runTests(`${m.id}-mutated`);
    const named = after.names.some((n) => n.includes(m.ac));
    console.log(`${m.id} | MUTATED=${after.code !== 0 ? 'FAIL(expected)' : 'PASS(NOT-PROVEN)'} | targetAC=${m.ac} | failed=${after.names.length} | named=${named ? 'yes' : 'no'} | failedTests=${after.names.join(' ; ') || 'none'} | exit=${after.code}`);
    ok = after.code !== 0 && named;
  } finally {
    const clean = restoreOne(m);
    console.log(`${m.id} | RESTORED=${sha(path.join(REPO, m.file)) === before ? 'byte-exact' : 'BROKEN'} | ${m.file} | before=${before} | after=${sha(path.join(REPO, m.file))}`);
    ok = ok && clean;
  }
  return ok;
}

/** The exported contract (the anchor check of the tooling reads it). */
module.exports = { TESTS, MUTATIONS };

/** The main proof: every mutation must make the tests RED (and be named). */
function main() {
  console.log('SA4E-451 — the AC-451-9 mutation proof (8 mutations)');
  console.log(`repo: ${REPO}`);
  backupAll();
  let proven = 0;
  for (const m of MUTATIONS) {
    console.log(`\n--- ${m.id} | ${m.why} | targetAC=${m.ac} ---`);
    if (runOne(m)) { proven += 1; console.log(`${m.id} | PROVEN`); }
    else console.log(`${m.id} | NOT-PROVEN`);
  }
  const clean = MUTATIONS.every((m) => sha(path.join(REPO, m.file)) === sha(backupPath(m)));
  console.log(`\n${proven}/${MUTATIONS.length} PROVEN`);
  console.log(`--- residue verify: ${clean ? 'CLEAN (0 residue)' : 'FAILED (residue left)'} ---`);
  console.log(`EXITCODE=${proven === MUTATIONS.length && clean ? 0 : 1}`);
  process.exit(proven === MUTATIONS.length && clean ? 0 : 1);
}

main();
