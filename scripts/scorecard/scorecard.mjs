// SA4E-445 — Dựng JSON scorecard (thứ tự key cố định ⇒ output byte-equivalent).
import path from 'node:path';
import { BENCH } from './benchmark.mjs';
import { relPath } from './paths.mjs';

function buildHeader(args, tag) {
  return {
    schema: 'sa4e-445/scorecard/v1',
    generatedAt: new Date().toISOString(),
    tag,
    coordTabId: args.coordTabId,
    prevFile: args.prev ?? null,
  };
}

/** Audit coordinator: file RELATIVE + lý do chọn (KHÔNG absolute path). */
function buildCoordinatorSection(ctx) {
  const coord = ctx.coord;
  const pick = ctx.coordPick;
  return {
    file: coord?.file ? relPath(ctx.repoRoot, coord.file) : null,
    matchedBy: pick?.matchedBy ?? null,
    reason: pick?.reason ?? null,
    lastStop: coord?.last?.stopReason ?? 'none',
    lastTextChars: (coord?.lastText ?? '').trim().length,
  };
}

/** Audit artifact delivered-report.json (deliveredAt là volatile). */
function buildDeliveredReportSection(dr) {
  return {
    used: dr.used,
    stale: dr.stale,
    file: dr.file,
    deliveredAt: dr.deliveredAt,
    source: dr.source,
  };
}

/** Phần `session` — audit coordinator + artifact (đường dẫn RELATIVE, không tuyệt đối). */
function buildSessionSection(ctx) {
  return {
    coordinatorJsonl: ctx.coord?.file ? path.basename(ctx.coord.file) : null,
    coordinator: buildCoordinatorSection(ctx),
    deliveredReport: buildDeliveredReportSection(ctx.deliveredReport),
    workerTranscripts: ctx.rows.filter((r) => r.transcript).length,
    workerTabs: ctx.rows.length,
    unmappedEntries: ctx.rows.filter((r) => !r.transcript).map((r) => r.tab8),
    scopesDetected: [...new Set(ctx.rows.map((r) => r.scopeId).filter(Boolean))],
  };
}

function buildMetricsSection(metrics, raw) {
  return {
    G1: { ...metrics.G1, name: 'End-to-End Delivery', unit: '%', detail: raw.g1 },
    G2: { ...metrics.G2, name: 'Signal Precision & Integrity', unit: '%', detail: raw.g2 },
    G3: { ...metrics.G3, name: 'Golden Bug Recall', unit: '%', detail: raw.g3 },
    G4: { ...metrics.G4, name: 'Worker Reliability', unit: '%', detail: raw.g4 },
    G5: { ...metrics.G5, name: 'Efficiency / Forced-Turn Latency', unit: 's', detail: raw.g5 },
  };
}

function buildInvariantI1(inv) {
  const { gates, gatesData, i1Known, i1Violated } = inv;
  return {
    name: 'Build & Test Hygiene',
    violated: i1Violated,
    status: i1Violated ? 'VIOLATED' : (i1Known ? 'OK' : 'UNKNOWN'),
    penalty: i1Violated ? BENCH.penalties.I1 : 0,
    source: gates.source,
    gates: gatesData,
    note: i1Known ? 'tsc --noEmit + unit test Part 16–19/regression' : 'chưa có gates-latest.json — I1 không xác định (KHÔNG tính penalty)',
  };
}

function buildInvariantI2(inv) {
  const violated = inv.hallucinations.count > 0;
  return {
    name: 'Zero Hallucination Leak',
    violated,
    status: violated ? 'VIOLATED' : 'OK',
    penalty: violated ? BENCH.penalties.I2 : 0,
    detail: inv.hallucinations,
  };
}

function buildInvariantI3(inv) {
  return {
    name: 'Zero Silent Death',
    violated: inv.silentDeath,
    status: inv.silentDeath ? 'VIOLATED' : 'OK',
    penalty: inv.silentDeath ? BENCH.penalties.I3 : 0,
    detail: {
      lastStopReason: inv.lastStop,
      finalReportChars: inv.finalReportChars,
      delivered: inv.delivered,
      deliveredReportUsed: inv.deliveredReportUsed,
    },
  };
}

function buildInvariants(inv) {
  return { I1: buildInvariantI1(inv), I2: buildInvariantI2(inv), I3: buildInvariantI3(inv) };
}

function buildScoreFields(score) {
  return {
    hardViolations: score.hardViolations,
    penalty: score.penalty,
    componentSum: score.componentSum,
    rawH: score.rawH,
    H: score.H,
    deltaH: score.deltaH,
  };
}

function buildDecisionFields(decision, prev) {
  return {
    recommendation: decision.recommendation,
    reason: decision.reason,
    regressionPillars: decision.regressionPillars ?? [],
    shipReady: decision.recommendation === 'CONVERGED' && prev?.recommendation === 'CONVERGED',
  };
}

export function buildScorecard(input) {
  return {
    ...buildHeader(input.args, input.tag),
    session: buildSessionSection(input.ctx),
    metrics: buildMetricsSection(input.metrics, input.rawMetrics),
    invariants: buildInvariants(input.inv),
    ...buildScoreFields(input.score),
    ...buildDecisionFields(input.decision, input.prev),
    benchmark: BENCH,
  };
}
