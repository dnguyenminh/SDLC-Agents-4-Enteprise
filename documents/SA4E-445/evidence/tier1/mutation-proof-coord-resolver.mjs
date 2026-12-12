// SA4E-445 — MUTATION PROOF of the "coordinator bị cướp" root-cause fixes.
//
// P0-4 (the REAL false-PASS found with the live artifacts): the coordinator
//   was picked by "the latest [AUTO-DELEGATION] candidate" ⇒ judging an OLD
//   run after a NEWER run existed measured the WRONG transcript (the proof:
//   session `9b9af7b5` was judged with the coordinator of E2E run #4, and the
//   recall check then read a coordinator WITHOUT the 12 recall failures ⇒
//   "0 recall failures" ⇒ READY although every recall had failed).
//
// The fixes:
//   F1 — ONE shared resolver (`scripts/scorecard/coordinator.mjs`) used by BOTH
//        the scorecard and the gate (the resolver order: legacy → run window →
//        single candidate → "spawned the workers" → latest);
//   F2 — the gate GHIMS the transcript it judged (`--coord-file`) so the
//        scorecard cannot measure another one;
//   F3 — the new hard-gate criterion COORD fails loud on any divergence.
//
// This script reverts EACH fix and proves the matching check FAILS. The
// original files are restored BYTE-EXACT in a `finally` block.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const EXT = join(REPO, 'extension');

/** The SHA-256 of a file (the byte-exact proof of the restore). */
function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Run vitest for one test file; returns the exit code + the output. */
function vitest(relTest) {
  const bin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const r = spawnSync(bin, ['vitest', 'run', '--config', 'vitest.config.ts', relTest], {
    cwd: EXT, encoding: 'utf8', shell: true, timeout: 600000,
  });
  return {
    code: r.status ?? -1,
    out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `ERR:${r.error.message}` : ''}`,
  };
}

/** Run the GATE CLI on the old run (the end-to-end mutation). */
function gate() {
  const r = spawnSync(process.execPath, [
    join(REPO, 'scripts', 'uat', 'live-e2e-gate.mjs'),
    '9b9af7b5-1b35-4ebb-a279-ad18fc6f017e', '--mode', 'smoke', '--tag', 'mutation-coord',
  ], { cwd: REPO, encoding: 'utf8', timeout: 600000 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  // The verdict of that run is INVALID-ENV even WITHOUT the mutation ⇒ the
  // exit code does NOT discriminate. The COORD criterion does.
  const coordFailed = /FAIL\s+COORD/.test(out);
  const coordPassed = /PASS\s+COORD/.test(out);
  console.log(`   [gate] COORD failed=${coordFailed} passed=${coordPassed}`);
  return { code: coordFailed ? 1 : 0, out };
}

/** Apply a mutation, run the check, restore the original (byte-exact). */
function mutate(label, file, pairs, run) {
  const abs = join(REPO, file);
  const original = readFileSync(abs, 'utf8');
  const before = sha(abs);
  let mutated = original;
  for (const [from, to] of pairs) {
    const hits = mutated.split(from).length - 1;
    if (hits !== 1) {
      console.log(`SKIP ${label}: anchor found ${hits}x (expected 1): ${from.slice(0, 60)}`);
      writeFileSync(abs, original, 'utf8');
      return false;
    }
    mutated = mutated.replace(from, to);
  }
  writeFileSync(abs, mutated, 'utf8');
  let r;
  try { r = run(); } finally { writeFileSync(abs, original, 'utf8'); }
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
  const after = sha(abs);
  console.log(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | detected=${failed} | ${summary} | restored=${before === after}`);
  return failed && before === after;
}

/** The regression suite of the resolver + the COORD criterion. */
const T = 'src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-coord.test.ts';

// 6 — F1a: the resolver forgets "the candidate that spawned the workers".
const m6 = mutate('F1a resolver: the "spawned the workers" rule is gone',
  'scripts/scorecard/coordinator.mjs',
  [[`  const byTime = coordinatorByWorkerTime(candidates, workers);
  if (byTime) return { transcript: byTime, matchedBy: 'auto-delegation-before-workers', reason: \`matched:auto-delegation-before-workers (ứng viên đã spawn \${workers.length} worker của tab này)\` };`,
    `  const byTime = null;`]],
  () => vitest(T));

// 7 — F1b: the resolver forgets the run window.
const m7 = mutate('F1b resolver: the run-window rule is gone',
  'scripts/scorecard/coordinator.mjs',
  [[`  if (opts.window) {`, `  if (false) {`]],
  () => vitest(T));

// 8 — F3: the hard gate no longer contains the COORD criterion.
const m8 = mutate('F3 hard gate: the COORD criterion is gone',
  'scripts/uat/live-e2e-gate-criteria.mjs',
  [[`  const criteria = [coordCriterion(sc, scope), ...deliveryCriteria(sc), ...integrity.criteria];`,
    `  const criteria = [...deliveryCriteria(sc), ...integrity.criteria];`]],
  () => vitest(T));

// 9 — F2: the gate stops pinning the transcript it judged ⇒ the scorecard
//       could measure ANOTHER transcript (the COORD criterion is the alarm).
const m9 = mutate('F2 gate: the scorecard is no longer pinned to the judged transcript',
  'scripts/uat/live-e2e-gate.mjs',
  [[`    ...(coordFile ? ['--coord-file', coordFile] : []), '--out', outFile,`,
    `    '--out', outFile,`]],
  () => vitest(T));

// 10 — F1c: the transcript START is taken from the first MESSAGE instead of
//        the FILE NAME ⇒ a coordinator looks like it started AFTER its own
//        workers ⇒ the resolver picks the previous run's coordinator.
const m10 = mutate('F1c resolver: the transcript start is read from the first message',
  'scripts/scorecard/coordinator.mjs',
  [[`export function startedAt(t) {
  const name = path.basename(t.file ?? '');`,
    `export function startedAt(t) {
  return firstAt(t);
  const name = path.basename(t.file ?? '');`]],
  () => vitest(T));

const results = [m6, m7, m8, m9, m10];
const proven = results.filter(Boolean).length;
console.log(`--- coordinator-resolver mutation proof: ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length ? 0 : 1);
