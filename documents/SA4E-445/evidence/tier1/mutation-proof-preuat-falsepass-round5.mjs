// SA4E-445 — MUTATION PROOF of the round-5 fixes (the 2 defects the live run
// `preuat-qwen16k-r2` exposed).
//
// THE LIVE EVIDENCE (the real artifacts — NOT a theory)
//   1. the E2E run `preuat-qwen16k-r2` (2026-12-06, tab `ee20d4f6`, coordinator
//      transcript `2026-12-06T06-57-57-745Z_01a24a25-…jsonl`): the host's OWN
//      continuation prompts were auto-chunked and the chunked path then sent a
//      THIRD prompt — "Synthesize the following parts into a coherent final
//      answer:" — with the coordinator's OWN finished report as its payload:
//        - chunked turn #1: the chunk answers were `[3122, ""]` ⇒ the finished
//          3.122-char report was re-sent as a prompt ⇒ the coordinator burned
//          4.659 reasoning chars and died `stop=length` with 0 text ⇒ THE
//          REPORT WAS LOST;
//        - chunked turn #2: the synthesis prompt was 6.815 chars ⇒
//          `usage.input` jumped from 2.960 to 16.289 of the 16.384 window;
//   2. the same run, worker tab `cf1140d9` (kb `#654276`): the report cited
//      `withWorkbench.ts:37` and the symptom "an uncaught `TypeError` at
//      `getWorkbench()`" ⇒ `TypeError` matched the PascalCase rule of
//      `looksLikeCodeSymbol` and exists nowhere in the repository ⇒ the host
//      reported `[SYSTEM-CHECK UNVERIFIED — not found: TypeError]` and DROPPED
//      a real finding (the live G4 row of the `interactions` scope).
//
// THE FIXES (each one is reverted here)
//   M13a — a HOST CONTROL turn (a continuation / a peer inbound) is NEVER
//          auto-chunked;
//   M13b — a reasoning-off / synthesis turn is NEVER auto-chunked;
//   M13c — the chunked path never calls the model a second time when there is
//          NOTHING to merge (one chunk or one real answer);
//   M14  — a JS/TS runtime built-in (`TypeError`, …) is NOT a workspace symbol.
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

/** The regression suite of the chunk decision + the chunked path (round 5). */
const T5A = ['src/pi-workflow/__tests__/sa4e-445-uat-round5-chunk-continuation.test.ts'];

/** The regression suite of the runtime built-ins (round 5). */
const T5B = ['src/pi-workflow/__tests__/sa4e-445-uat-round5-builtin-symbols.test.ts'];

// 13a — the control-turn rule is gone: the continuation is chunked again.
const m13a = mutate('M13a chunk decision: a host control turn is chunked again',
  'extension/src/pi-workflow/session-host/turn-chunk-decision.ts',
  [[`  return CONTROL_TURN_MARKERS.some((marker) => text.includes(marker));`,
    `  return text.length < 0;`]],
  T5A);

// 13b — the options rule is gone: a reasoning-off / synthesis turn is chunked.
const m13b = mutate('M13b chunk decision: the reasoning-off / synthesis turn is chunked',
  'extension/src/pi-workflow/session-host/turn-chunk-decision.ts',
  [[`  return opts?.disableThinking === true || opts?.synthesisMode === true;`,
    `  return false;`]],
  T5A);

// 13c — the chunked path calls the model a second time for NOTHING.
const m13c = mutate('M13c chunked path: the wasted synthesis call is back',
  'extension/src/pi-workflow/session-host/turn-chunked.ts',
  [[`  if (hasNothingToSynthesize(chunks, parts)) {`,
    `  if (false && hasNothingToSynthesize(chunks, parts)) {`]],
  T5A);

// 14 — the runtime built-ins are workspace symbols again.
const m14 = mutate('M14 citations: a runtime built-in is a workspace symbol again',
  'extension/src/pi-workflow/peer/finding-citations.ts',
  [[`  if (isBuiltinRuntimeToken(name)) return false;`,
    `  if (false && isBuiltinRuntimeToken(name)) return false;`]],
  T5B);

const results = [m13a, m13b, m13c, m14];
const proven = results.filter(Boolean).length;
console.log(`--- round-5 mutation proof: ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length ? 0 : 1);
