// SA4E-445 — MUTATION PROOF of the round-3 false-PASS fixes (E2E run `preuat-qwen16k`).
//
// THE LIVE DEFECTS (the real artifacts of the run — NOT a theory)
//   1. the coordinator transcript ends with `stop=length` and **0 visible text**
//      (8.811 REASONING chars) ⇒ the host substituted the internal monologue as
//      the coordinator's report and persisted it as `source: "coordinator-report"`;
//   2. the artifact was written by an EARLIER aborted turn ⇒ it was STALE ⇒ the
//      scorecard measured `G1=0` / `I3=VIOLATED` / `hardViolations=1` ⇒ the
//      Pre-UAT gate said CODE FAIL (`G1B` caught the truncation);
//   3. the `PI_OUTPUT_TRUNCATED_EMPTY` error (the model was cut off BEFORE any
//      visible text) aborted the turn INSIDE the pump ⇒ the deterministic
//      fallback report (P0-A) was NEVER delivered ⇒ the user got NO report.
//
// THE FIXES (each one is reverted here)
//   M7  — the REPORT is the TEXT channel: the reasoning monologue is NEVER
//         the user's answer (any stop reason);
//   M8  — the cut-off error must not preempt the delivery (the deterministic
//         report answers when there is one, the error stays loud otherwise);
//   M9  — the gate must FAIL LOUD when the delivered `coordinator-report` came
//         from a turn with 0 visible text (any stop reason);
//   M10 — the visible text must not fall back to the monologue when there is
//         no deterministic report to deliver.
//
// This script reverts EACH fix and proves the matching regression test FAILS.
// The original files are restored BYTE-EXACT in a `finally` block (the SHA-256
// before == after).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const EXT = join(REPO, 'extension');

/** The SHA-256 of a file (the byte-exact proof of the restore). */
function sha(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex').toUpperCase();
}

/** Run vitest for the round-3 suites; returns the exit code + the output. */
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

/** The regression suites of the host + the gate criteria (round 3). */
const T = [
  'src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-falsepass-round3.test.ts',
  'src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-falsepass-round3-gate.test.ts',
];

// 7 — the report channel: the REASONING monologue was taken as the report.
const m7 = mutate('M7 host: a reasoning-only turn delivers the REASONING monologue as the report',
  'extension/src/pi-workflow/session-host/coordinator-report-channel.ts',
  [[`  const text = collector.text ?? '';
  if (text.trim().length > 0) return text;`,
    `  const text = collector.text ?? '';
  if (text.trim().length > 0) return text;
  return collector.thinking ?? '';`]],
  T);

// 8 — the cut-off error: the delivery was preempted (the user got NO report).
const m8 = mutate('M8 host: the cut-off error preempts the deterministic delivery',
  'extension/src/pi-workflow/session-host/turn-truncated-empty-recovery.ts',
  [[`  if (!isOutputTruncatedEmptyError(err)) return undefined;`,
    `  return undefined;`]],
  T);

// 9 — the gate: G1B did not fail on a report produced by a turn with NO text.
const m9 = mutate('M9 gate: G1B never fails on a report with 0 visible text',
  'scripts/uat/live-e2e-gate-criteria.mjs',
  [[`  if (chars === 0) return true;
  return stop === 'length' && chars < MIN_REPORT_CHARS;`,
    `  return stop === 'length' && chars < MIN_REPORT_CHARS;`]],
  T);

// 10 — the visible text: the monologue was returned when nothing was deliverable.
const m10 = mutate('M10 host: the visible text falls back to the monologue when there is no report',
  'extension/src/pi-workflow/session-host/turn-visible-prompt.ts',
  [[`    if (!raw) return '';`,
    `    if (!raw) return sanitizeVisibleReport(collector.thinking ?? '', workspaceRoot);`]],
  T);

const results = [m7, m8, m9, m10];
const proven = results.filter(Boolean).length;
console.log(`--- round-3 mutation proof: ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length ? 0 : 1);
