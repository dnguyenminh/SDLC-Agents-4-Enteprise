// SA4E-445 — the REPORTS of the Real-LLM E2E gate.
//
// Every report has the SAME shape (the verdict + the groups of the criteria)
// so the console output, the `e2e-<tag>.gate.json` artifact and any reader
// script see the same thing.
import { criterion } from './live-e2e-gate-criterion.mjs';

export { criterion };

/** The anti-cheat failure report (a run without real tokens is NOT a run). */
export function antiCheatReport(args, outFile, sc, ac) {
  return {
    verdict: 'FAIL: NOT A REAL LLM RUN', coordTabId: args.coordTabId, mode: args.mode,
    scorecard: outFile, H: sc.H, deltaH: sc.deltaH,
    G1: sc.metrics?.G1?.m, G4: sc.metrics?.G4?.m,
    groups: [{ title: 'ANTI-CHEAT', criteria: ac.criteria }],
  };
}

/** The report of an UNREADABLE evidence (the gate must stop, not pass). */
export function indexFailureReport(args, outFile, sc, err) {
  return {
    verdict: 'CODE FAIL', coordTabId: args.coordTabId, mode: args.mode, scorecard: outFile,
    H: sc.H, deltaH: sc.deltaH, G1: sc.metrics?.G1?.m, G4: sc.metrics?.G4?.m,
    matchedBy: null, tokens: 0, durationSec: 0, workerTranscripts: 0,
    groups: [{ title: 'HARD GATE', criteria: [criterion('IDX', 'the worker-findings index is readable', false, err.message)] }],
  };
}

/** Print the report of the gate (the verdict + every criterion). */
export function printReport(report) {
  const line = '─'.repeat(78);
  console.log(line);
  console.log(`SA4E-445 LIVE E2E GATE — ${report.verdict}`);
  console.log(`coordTabId=${report.coordTabId}  mode=${report.mode ?? '(n/a)'}  scorecard=${report.scorecard}`);
  console.log(line);
  for (const group of report.groups) {
    console.log(`[${group.title}]`);
    for (const c of group.criteria) {
      const mark = c.skipped ? 'SKIP' : (c.pass ? 'PASS' : 'FAIL');
      console.log(`  ${mark}  ${c.id.padEnd(3)} ${c.label} — ${c.detail}`);
    }
  }
  console.log(line);
  console.log(`H(s)=${report.H}  ΔH=${report.deltaH ?? 'n/a'}  G1=${report.G1}  G4=${report.G4}`);
  console.log(line);
}

/** The full report of the gate (the verdict + every criterion). */
export function buildReport(args, outFile, sc, ac, hard, reg, matchedBy) {
  const groups = [
    { title: 'ANTI-CHEAT', criteria: ac.criteria },
    { title: 'HARD GATE', criteria: hard.criteria },
    { title: 'REGRESSION', criteria: reg.criteria },
  ];
  const passed = hard.pass && reg.pass;
  const verdict = hard.envDeaths > 0 ? 'INVALID-ENV' : (passed ? 'READY FOR USER UAT' : 'CODE FAIL');
  return {
    verdict, coordTabId: args.coordTabId, mode: args.mode, scorecard: outFile,
    H: sc.H, deltaH: sc.deltaH, G1: sc.metrics?.G1?.m, G4: sc.metrics?.G4?.m,
    matchedBy, tokens: ac.tokens, durationSec: ac.durationSec,
    workerTranscripts: ac.workerCount, groups,
  };
}
