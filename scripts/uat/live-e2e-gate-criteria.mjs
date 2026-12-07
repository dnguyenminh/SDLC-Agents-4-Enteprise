// SA4E-445 — the CRITERIA of the Real-LLM E2E gate.
//
// WHY a separate module: the gate file must stay ≤200 lines and each function
// ≤20 SLOC (repo standard). The criteria are pure functions of the evidence.
import path from 'node:path';
import { criterion } from './live-e2e-gate-criterion.mjs';
import {
  countColdStartOverflows, countUnrecoveredEnvDeaths, duplicateKbIds,
  envDeathsFromArtifacts, failedIngestRows, recallFailuresIgnoringLocal,
} from './live-e2e-gate-checks.mjs';

/** The source label of the NORMAL (model-written) coordinator report. */
const COORDINATOR_REPORT_SOURCE = 'coordinator-report';
/** The minimum characters of a coordinator report that is NOT a truncation. */
const MIN_REPORT_CHARS = 50;
/** The minimum worker reliability (G4) a run must reach to be READY. */
const MIN_G4 = 85;

/**
 * True when the coordinator DIED mid-report and the host patched the stub.
 *
 * THE LIVE DEFECT (E2E run #5 `4aff80cd`): the coordinator's turn ended with
 * `stop=length` and a 2-character text (`"**"`). The host appended the
 * verified findings to that stub and persisted it as `coordinator-report` ⇒
 * the scorecard measured `G1=100` / `I3=OK` and the gate said READY although
 * the user never received a coordinator report.
 *
 * THE LIVE DEFECT #2 (E2E run `preuat-qwen16k`, 2026-12-06): the turn ended
 * with `stop=length` and **0 visible text** — the whole output was REASONING
 * — and the host persisted that monologue as `coordinator-report`. A report
 * sourced from a turn that produced NO visible text is never a report (any
 * stop reason) ⇒ FAIL.
 *
 * A COMPLETE fallback report (`fallback-coordinator-report`) is NOT a defect:
 * the user really did receive the deterministic report of the session.
 */
export function isTruncatedCoordinatorReport(sc) {
  const src = sc?.session?.deliveredReport?.source;
  const stop = sc?.session?.coordinator?.lastStop;
  const chars = Number(sc?.session?.coordinator?.lastTextChars ?? 0);
  if (src !== COORDINATOR_REPORT_SOURCE) return false;
  if (chars === 0) return true;
  return stop === 'length' && chars < MIN_REPORT_CHARS;
}

/** The delivery criteria of the hard gate (the scorecard invariants). */
export function deliveryCriteria(sc) {
  const truncated = isTruncatedCoordinatorReport(sc);
  return [
    criterion('G1', 'G1 === 100 (delivery)', sc.metrics?.G1?.m === 100, `G1=${sc.metrics?.G1?.m}`),
    criterion('G1B', 'the coordinator report was NOT truncated (the turn produced visible text)', !truncated,
      `source=${sc.session?.deliveredReport?.source ?? 'NONE'} stop=${sc.session?.coordinator?.lastStop ?? 'none'} chars=${sc.session?.coordinator?.lastTextChars ?? 0}`),
    criterion('I1', 'I1 === OK (build/test gates)', sc.invariants?.I1?.status === 'OK', `I1=${sc.invariants?.I1?.status}`),
    criterion('I2', 'I2 === OK (no hallucination)', sc.invariants?.I2?.status === 'OK', `I2=${sc.invariants?.I2?.status}`),
    criterion('I3', 'I3 === OK (no silent death)', sc.invariants?.I3?.status === 'OK', `I3=${sc.invariants?.I3?.status}`),
    criterion('HV', 'hardViolations === 0', sc.hardViolations === 0, `${sc.hardViolations}`),
  ];
}

/**
 * The WORKER RELIABILITY criterion (a run whose workers died is NOT ready).
 *
 * SA4E-445 round 2: the hard gate checked `G1` (delivery) but not `G4`
 * (worker reliability) ⇒ a run whose workers kept dying (`stop=length`) could
 * still be READY. The regression gate compared G4 only in FULL mode against a
 * previous scorecard — a smoke run had no such check at all.
 */
export function g4Criterion(sc) {
  const g4 = Number(sc?.metrics?.G4?.m ?? 0);
  return criterion('G4', 'G4 >= 85% (worker reliability)', g4 >= MIN_G4, `G4=${g4}%`);
}

/**
 * The scorecard must have measured the SAME coordinator transcript the gate
 * inspected. Without it the gate could judge run A's artifacts with run B's
 * metrics (the real "coordinator bị cướp" defect).
 */
export function coordCriterion(sc, scope) {
  const scored = sc.session?.coordinatorJsonl ?? null;
  const scoped = scope.coord ? path.basename(scope.coord.file) : null;
  const ok = !!scored && !!scoped && scored === scoped;
  return criterion('COORD', 'the scorecard measured the SAME coordinator transcript', ok,
    ok ? scored : `scorecard=${scored ?? 'NONE'} gate=${scoped ?? 'NONE'}`);
}

/** The integrity criteria of the hard gate (the artifacts of the run). */
export function integrityCriteria(rows, scope, coordText) {
  const cold = countColdStartOverflows(scope.all);
  const dupes = duplicateKbIds(rows);
  const failed = failedIngestRows(rows);
  const recall = recallFailuresIgnoringLocal(rows, coordText);
  const artifactDeaths = envDeathsFromArtifacts(rows, coordText);
  const assistantDeaths = countUnrecoveredEnvDeaths(scope.all);
  const criteria = [
    criterion('IDX', 'the worker-findings index is readable and non-empty', rows.length > 0, `${rows.length} row(s)`),
    criterion('CS', '0 cold-start 400 exceed_context_size_error', cold === 0, `${cold} transcript(s)`),
    criterion('KB', '0 KB integrity violations (duplicate kbId / failed ingest)',
      dupes.length === 0 && failed.length === 0,
      dupes.length ? JSON.stringify(dupes) : (failed.length ? `${failed.length} failed ingest(s)` : '0')),
    criterion('RC', '0 recall failures (ignored local copy / unresolved)', recall.length === 0,
      recall.length ? JSON.stringify(recall).slice(0, 200) : '0'),
    criterion('ENV', '0 unrecovered env deaths', assistantDeaths + artifactDeaths.length === 0,
      `${assistantDeaths + artifactDeaths.length} (${assistantDeaths} assistant, ${artifactDeaths.length} artifact)`),
  ];
  return { criteria, envDeaths: assistantDeaths + artifactDeaths.length };
}

/** The hard gate (100% for BOTH smoke and full). */
export function hardGate(sc, rows, scope, coordText) {
  const integrity = integrityCriteria(rows, scope, coordText);
  const criteria = [coordCriterion(sc, scope), ...deliveryCriteria(sc), g4Criterion(sc), ...integrity.criteria];
  return { criteria, pass: criteria.every((c) => c.pass), envDeaths: integrity.envDeaths };
}

/** The regression gate (full mode + a previous scorecard). */
export function regressionGate(sc, prev, mode) {
  if (mode !== 'full' || !prev) {
    return { applicable: false, criteria: [criterion('REG', 'regression vs --prev (full mode only)', true, 'SKIPPED — not applicable', true)], pass: true };
  }
  const deltaH = typeof sc.deltaH === 'number' ? sc.deltaH : null;
  const prevG4 = Number(prev?.metrics?.G4?.m ?? 0);
  const nowG4 = Number(sc?.metrics?.G4?.m ?? 0);
  const drop = prevG4 - nowG4;
  const out = [
    criterion('DH', 'ΔH <= +2', deltaH !== null && deltaH <= 2, `ΔH=${deltaH}`),
    criterion('G4', 'G4 >= 85% OR drop <= 10 points', nowG4 >= 85 || drop <= 10, `G4=${nowG4}% (prev ${prevG4}%, drop ${drop})`),
  ];
  return { applicable: true, criteria: out, pass: out.every((c) => c.pass) };
}
