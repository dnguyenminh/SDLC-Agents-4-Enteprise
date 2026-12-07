// SA4E-445 — MUTATION PROOF of the round-2 false-PASS fixes (E2E run #5 `4aff80cd`).
//
// THE LIVE DEFECTS (the real artifacts of the run — NOT a theory)
//   1. the coordinator transcript ends with `stop=length` and a 2-char text
//      (`"**"`); the host persisted the stub + the patched appendix as
//      `source: "coordinator-report"` ⇒ the scorecard measured G1=100 / I3=OK
//      and the Pre-UAT gate said READY although the coordinator DIED;
//   2. the worker report STARTS with `FINDINGS: 0`, lists 23 findings and
//      ENDS with `FINDINGS: 15` — the old rule (ANY line) declared it a
//      NO-FINDINGS report ⇒ the index row carried a CONTRADICTORY
//      `[SYSTEM-CHECK NO-FINDINGS]` label;
//   3. the hard gate checked G1 but NOT G4 (worker reliability) and the E2E
//      runner did NOT run the gate at all.
//
// THE FIXES (each one is reverted here)
//   M1 — the host must treat a TRUNCATED draft as empty (the fallback report);
//   M2 — the truncation detector must read the dead-stop signal;
//   M3 — the gate must FAIL LOUD on a truncated coordinator report (G1B);
//   M4 — the hard gate must require G4 >= 85% (both smoke and full);
//   M5 — `declaresNoFindings` must read the LAST sentinel (one source of truth);
//   M6 — the runner must run the gate and propagate its exit code.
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

/** The regression suite of the host + the gate criteria. */
const T = 'src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-falsepass-round2.test.ts';
/** The regression suite of the worker sentinel + the runner auto-gate. */
const W = 'src/pi-workflow/__tests__/sa4e-445-uat-preuat-gate-falsepass-round2-worker.test.ts';

// 1 — the host: only an EMPTY draft was treated as "no report" (`"**"` was kept).
const m1 = mutate('M1 host: a truncated draft is NOT treated as empty',
  'extension/src/pi-workflow/session-host/turn-visible-prompt.ts',
  [[`  if (isTruncatedOrEmptyDraft(raw, collector.stopReason) && workspaceRoot && tabId) {`,
    `  if (raw.trim().length === 0 && workspaceRoot && tabId) {`]],
  T);

// 2 — the detector: the dead-stop signal ("the turn was cut") was ignored.
const m2 = mutate('M2 detector: the dead-stop signal is ignored',
  'extension/src/pi-workflow/session-host/draft-truncation.ts',
  [[`  if (stopReason && (DEAD_STOP_REASONS as readonly string[]).includes(stopReason)) {
    logger.warn('[DraftTruncation] the turn was cut — the draft is a fragment', {
      stopReason, alnumChars: alnum.length,
    });
    return true;
  }`, `  if (false) return true;`]],
  T);

// 3 — the gate: G1B never failed (the truncated report was READY).
const m3 = mutate('M3 gate: G1B never fails on a truncated coordinator report',
  'scripts/uat/live-e2e-gate-criteria.mjs',
  [[`  return src === COORDINATOR_REPORT_SOURCE && stop === 'length' && chars < MIN_REPORT_CHARS;`,
    `  return false;`]],
  T);

// 4 — the hard gate: G4 (worker reliability) was not checked at all.
const m4 = mutate('M4 gate: the hard gate does NOT check G4',
  'scripts/uat/live-e2e-gate-criteria.mjs',
  [[`  const criteria = [coordCriterion(sc, scope), ...deliveryCriteria(sc), g4Criterion(sc), ...integrity.criteria];`,
    `  const criteria = [coordCriterion(sc, scope), ...deliveryCriteria(sc), ...integrity.criteria];`]],
  T);

// 5 — the sentinel: ANY `FINDINGS: 0` line declared the report empty.
const m5 = mutate('M5 sentinel: ANY "FINDINGS: 0" line declares a no-findings report',
  'extension/src/pi-workflow/peer/finding-verify-verdict.ts',
  [[`  return declaredFindingsCount(text) === 0;`,
    `  return /\\bFINDINGS:\\s*0\\b/i.test(text);`]],
  W);

// 6 — the runner: the Pre-UAT gate was never run (the E2E exit code was always 0).
const m6 = mutate('M6 runner: the E2E runner does NOT run the gate',
  'scripts/uat/tier2-live-llm-e2e.mjs',
  [[`  const gateStatus = runGate({ ...args, coordTabId, tag: args.tag ?? args.mode }, paths.outFile);`,
    `  const gateStatus = 0;`]],
  W);

const results = [m1, m2, m3, m4, m5, m6];
const proven = results.filter(Boolean).length;
console.log(`--- round-2 mutation proof: ${proven}/${results.length} PROVEN ---`);
process.exit(proven === results.length ? 0 : 1);
