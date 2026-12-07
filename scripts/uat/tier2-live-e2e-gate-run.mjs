/**
 * SA4E-445 — the Pre-UAT GATE call of the Tier-2 runner.
 *
 * Split out of `tier2-live-llm-e2e.mjs` (the repo standard: every file ≤200
 * lines AND every function ≤20 logical SLOC).
 *
 * THE CONTRACT: ONE command = E2E + the hard Pre-UAT verdict.
 *   0 = READY FOR USER UAT · 1 = CODE FAIL · 2 = ENV INVALID.
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO } from './live-e2e-config.mjs';

/** The argv of the GATE call (the runner runs the gate by itself). */
export function gateArgs(args, outFile) {
  return [
    path.join(REPO, 'scripts', 'uat', 'live-e2e-gate.mjs'), args.coordTabId,
    ...(args.prev ? ['--prev', args.prev] : []),
    ...(args.tag ? ['--tag', args.tag] : []),
    '--mode', args.mode, '--out', outFile,
  ];
}

/**
 * Run the Pre-UAT GATE of the run (its exit code IS the verdict).
 *
 * The gate re-computes the scorecard WITH the transcript pinned (`--coord-file`)
 * ⇒ the scorecard artifact of the run is the pinned one (one authoritative file).
 */
export function runGate(args, outFile) {
  const res = spawnSync(process.execPath, gateArgs(args, outFile),
    { cwd: REPO, encoding: 'utf8', stdio: 'inherit' });
  return res.status ?? 1;
}

/**
 * The Pre-UAT verdict of the run (0 READY · 1 CODE FAIL · 2 ENV INVALID).
 *
 * SA4E-445 vòng 4: the RESOLVED `prev` MUST reach the gate. The scorecard
 * measured against it, so the regression group (ΔH ≤ +2 + the G4 drop) must
 * measure against the SAME baseline — otherwise the gate SILENTLY skips the
 * whole regression group (`REG … SKIPPED — not applicable` ⇒ pass) whenever
 * `--prev` was omitted and only `defaultPrev()` resolved it.
 */
export function gateVerdict(args, paths, coordTabId, prev) {
  const gateStatus = runGate({ ...args, prev, coordTabId, tag: args.tag ?? args.mode }, paths.outFile);
  if (gateStatus === 0) return 0;
  console.error(`FAIL: the Pre-UAT gate rejected the run (exit=${gateStatus} — 1=CODE FAIL, 2=ENV INVALID)`);
  return gateStatus;
}
