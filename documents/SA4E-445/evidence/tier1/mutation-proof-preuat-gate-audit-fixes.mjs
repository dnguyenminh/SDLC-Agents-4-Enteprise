// SA4E-445 — MUTATION PROOF of the Pre-UAT Gate audit fixes.
//
// An independent audit of the gate found 3 P0 false-PASS holes + 4 P1 holes.
// This script reverts EACH fix and proves the new regression test FAILS (the
// test discriminates the pre-fix behaviour). The original files are restored
// BYTE-EXACT in a `finally` block (the SHA-256 before == after).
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

/** Apply a mutation, run the test, restore the original (byte-exact). */
function mutate(label, file, pairs, relTest) {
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
  try { r = vitest(relTest); } finally { writeFileSync(abs, original, 'utf8'); }
  const failed = r.code !== 0;
  const summary = (r.out.match(/Tests\s+.*/) || [''])[0].trim().replace(/\s+/g, ' ');
  const after = sha(abs);
  console.log(`${failed ? 'PROVEN' : 'NOT-PROVEN'} | ${label} | exit=${r.code} | ${summary} | restored=${before === after}`);
  return failed && before === after;
}

/** The regression suite of the gate checks. */
const T = 'src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-checks.test.ts';
// 1 — P0-1: the recall failure only matched `RECALL ERROR` (the production
// `#<kbId>: recall failed (<reason>)` was invisible ⇒ 0 failures reported).
const m1 = mutate('P0-1 recall: the production fold gap is invisible',
  'scripts/uat/live-e2e-error-patterns.mjs',
  [[`export const RECALL_FAILURE_PATTERNS = [
  /recall failed/i,
  /RECALL ERROR/i,
  /system issue,\\s*NOT a missing finding/i,
];`, `export const RECALL_FAILURE_PATTERNS = [/RECALL ERROR|system issue, NOT a missing finding/];`]],
  T);

// 2 — P0-2: a missing / broken index returned `[]` (every check then saw "0").
const m2 = mutate('P0-2 index: a missing index returns [] instead of throwing',
  'scripts/uat/live-e2e-gate-checks.mjs',
  [[`  if (!fs.existsSync(file)) throw new Error(\`worker-findings-index.json is MISSING (\${file})\`);`,
    `  if (!fs.existsSync(file)) return [];`]],
  T);

// 3 — P1-1/P2-6: an `aborted` turn counted as a recovery of the env death.
const m3 = mutate('P1-1 env: an aborted turn counts as a recovery',
  'scripts/uat/live-e2e-gate-checks.mjs',
  [[`function isRecovery(msg) {
  if (msg.stopReason === 'error' || msg.stopReason === 'aborted') return false;`,
    `function isRecovery(msg) {
  if (msg.stopReason === 'error') return false;`]],
  T);

// 4 — P0-3: the coordinator was picked by "the latest candidate" (no run window).
// The rule now lives in the SHARED resolver (scripts/scorecard/coordinator.mjs).
const m4 = mutate('P0-3 scope: the run window does not restrict the coordinator',
  'scripts/scorecard/coordinator.mjs',
  [[`    const inside = candidates.filter((t) => overlapsWindow(t, opts.window, opts.graceMs));`,
    `    const inside = candidates;`]],
  T);

// 5 — P2-7: every duplicate kbId was reported (the same row twice = false FAIL).
const m5 = mutate('P2-7 kb: the same row listed twice is reported as a duplicate',
  'scripts/uat/live-e2e-gate-checks.mjs',
  [[`    .filter(([, g]) => g.count > 1 && g.keys.size > 1)`,
    `    .filter(([, g]) => g.count > 1)`]],
  T);

const results = [m1, m2, m3, m4, m5];
const proven = results.filter(Boolean).length;
console.log(`--- audit mutation proof: ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length ? 0 : 1);
