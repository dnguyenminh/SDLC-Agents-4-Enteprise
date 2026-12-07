// SA4E-445 — MUTATION PROOF of the round-4 fixes (the P0-E `disableThinking`
// seam + the 2 P2 defects of `scripts/uat/tier2-live-llm-e2e.mjs`).
//
// THE LIVE EVIDENCE (the real artifacts — NOT a theory)
//   1. the E2E run `preuat-qwen16k` (2026-12-06, `qwen-text` 16K): the
//      coordinator's LAST continuation (the thinking-cap trip that granted
//      `abortOnCap = false`) kept `thinkingLevel: 'medium'` ⇒ the model burned
//      8.811 REASONING chars and died `stop=length` with 0 visible text ⇒ the
//      coordinator produced NO synthesis (the user only got the deterministic
//      fallback report);
//   2. the size gate of the canonical run reported `finishRun@147 (22 lines)` —
//      the `.mjs` scripts of `scripts/uat/` were NEVER scanned (the touched
//      list only covered `extension/src/**/*.ts`) ⇒ the violation slipped
//      through every canonical gate;
//   3. `finishRun` passed `{ ...args }` to the gate ⇒ the RESOLVED `prev`
//      (`defaultPrev()`) was lost ⇒ the gate measured the scorecard against
//      one baseline and the regression group against NONE (silently skipped).
//
// THE FIXES (each one is reverted here)
//   M11 — the coordinator's final continuation runs with the reasoning OFF
//         (`disableThinking: true` on the attempt options) and the host
//         honours the flag (`setThinkingLevel('off')` + restore);
//   M12 — the RESOLVED `prev` MUST reach the gate (the regression group must
//         never be silently skipped).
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

/** The regression suite of the `disableThinking` seam (round 4). */
const T4 = ['src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-falsepass-round4.test.ts'];

/** The regression suite of the runner (the auto-gate + the resolved `prev`). */
const T2W = ['src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-falsepass-round2-worker.test.ts'];

// 11a — the seam: the coordinator's final continuation keeps the reasoning ON.
const m11a = mutate('M11a host: the coordinator final continuation keeps the reasoning ON',
  'extension/src/pi-workflow/pi-workflow-adapter/stream-loop-continuation.ts',
  [[`  if (ctx.isCoordinator === true && signal.abortOnCap === false) return { disableThinking: true };`,
    `  if (false) return { disableThinking: true };`]],
  T4);

// 11b — the host: the `disableThinking` flag is ignored by the turn.
const m11b = mutate('M11b host: the turn ignores the disableThinking flag',
  'extension/src/pi-workflow/session-host/turn-executor-run.ts',
  [[`  const forced = opts?.lockAllTools === true || opts?.disableThinking === true;`,
    `  const forced = opts?.lockAllTools === true;`]],
  T4);

// 12 — the runner: the RESOLVED `prev` is lost before the gate call.
const m12 = mutate('M12 runner: the resolved prev never reaches the gate',
  'scripts/uat/tier2-live-e2e-gate-run.mjs',
  [[`  const gateStatus = runGate({ ...args, prev, coordTabId, tag: args.tag ?? args.mode }, paths.outFile);`,
    `  const gateStatus = runGate({ ...args, coordTabId, tag: args.tag ?? args.mode }, paths.outFile);`]],
  T2W);

const results = [m11a, m11b, m12];
const proven = results.filter(Boolean).length;
console.log(`--- round-4 mutation proof: ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length ? 0 : 1);
