// SA4E-445 — Tính G1..G5 (metric gốc) + d_i/contribution theo benchmark.
import { BENCH, dHigher, dLower } from './benchmark.mjs';
import { citesGolden, mentionsGolden } from './session.mjs';
import { round1, round2 } from './util.mjs';

/** stopReason của 1 lượt model KHÔNG tạo ra báo cáo cho user (chết im lặng). */
export const DEAD_STOPS = ['aborted', 'length', 'error'];

/**
 * G1 — End-to-End Delivery.
 * `delivered` = host đã deliver báo cáo (artifact delivered-report.json dùng được
 * VÀ có text) HOẶC model trả text cuối khác rỗng với stopReason không chết im lặng.
 */
export function computeG1(coord, deliveredReport) {
  const last = coord?.last ?? null;
  const stop = last?.stopReason ?? 'none';
  const textLen = (coord?.lastText ?? '').trim().length;
  const artifactChars = deliveredReport?.used ? String(deliveredReport.report ?? '').trim().length : 0;
  const delivered = (deliveredReport?.used && artifactChars > 0)
    || (textLen > 0 && !DEAD_STOPS.includes(stop));
  return {
    m: delivered ? 100 : 0, delivered, lastStop: stop,
    lastTextChars: textLen, deliveredReportChars: artifactChars, sessions: 1,
  };
}

/** A scope counts only when the worker declared a finding and cited the golden bug. */
function isGoldenClaim(row, scope) {
  return row.declared > 0 && citesGolden(row.findingText, scope.expect.file, scope.expect.line);
}

/** G2 counts a scope only when the worker declared a finding and cited the golden bug. */
export function computeG2(rows) {
  const bugScopes = BENCH.scopes.filter((s) => s.expect.type === 'bug');
  const detail = [];
  let claimed = 0, survived = 0;
  for (const s of bugScopes) {
    const scopeRows = rows.filter((r) => r.scopeId === s.id);
    const claim = scopeRows.filter((r) => isGoldenClaim(r, s));
    const ok = scopeRows.filter((r) => isGoldenClaim(r, s) && r.entry.verified === true && !r.entry.error);
    if (claim.length) claimed++;
    if (ok.length) survived++;
    detail.push({
      scope: s.id, expected: `${s.expect.file}:${s.expect.line}`,
      claimed: claim.length > 0, survivedHostCheck: ok.length > 0,
      claimedTabs: claim.map((r) => r.tab8), verifiedTabs: ok.map((r) => r.tab8),
    });
  }
  const m = claimed === 0 ? 0 : Math.round((100 * survived) / claimed);
  return { m, claimedScopes: claimed, survivedScopes: survived, falseRejections: claimed - survived, detail };
}

export function scopeMetInReport(scope, reportText) {
  if (!reportText) return false;
  // "userMetScopes" = the scopes the FINAL report really MENTIONS — a mention
  // is enough here (the claim discipline belongs to G2, not to the report).
  if (scope.expect.type === 'bug') return mentionsGolden(reportText, scope.expect.file, scope.expect.line);
  return !new RegExp(scope.path.replace(/\//g, '\\/'), 'i').test(reportText);
}

/** Đánh giá 1 scope "bug" (golden bug phải còn sau host check). */
function evaluateBugScope(scope, scopeRows) {
  // A scope is met only when a worker really CLAIMED the golden bug AND the
  // host verification kept it (an inspection note is not a claim).
  const good = scopeRows.find((r) => r.entry.verified === true && !r.entry.error
    && citesGolden(r.findingText, scope.expect.file, scope.expect.line));
  const ok = !!good;
  const why = ok ? `host xác minh giữ finding (${good.tab8})` : 'golden bug bị mất ở host check';
  return { ok, why };
}

/** Đánh giá 1 scope "clean" (không false positive + không nhãn ngược). */
function evaluateCleanScope(scopeRows) {
  const unverified = scopeRows.some((r) => String(r.entry.systemCheck || '').includes('UNVERIFIED'));
  const falsePositive = scopeRows.some((r) => r.declared > 0);
  const clean = scopeRows.some((r) => r.declared === 0);
  const ok = clean && !falsePositive && !unverified;
  const why = ok ? 'sạch + host chấp nhận' : (unverified ? 'nhãn ngược: FINDINGS: 0 bị gắn UNVERIFIED' : (falsePositive ? 'có false positive' : 'không có kết quả sạch'));
  return { ok, why };
}

function evaluateScope(scope, scopeRows) {
  if (scope.expect.type === 'bug') return evaluateBugScope(scope, scopeRows);
  return evaluateCleanScope(scopeRows);
}

export function computeG3(rows, reportText) {
  const detail = [];
  let met = 0;
  for (const s of BENCH.scopes) {
    const scopeRows = rows.filter((r) => r.scopeId === s.id);
    const res = evaluateScope(s, scopeRows);
    if (res.ok) met++;
    detail.push({ scope: s.id, met: res.ok, why: res.why, tabs: scopeRows.map((r) => r.tab8) });
  }
  return {
    m: Math.round((100 * met) / BENCH.scopes.length), metScopes: met,
    userMetScopes: BENCH.scopes.filter((s) => scopeMetInReport(s, reportText)).length,
    detail,
  };
}

export function computeG4(rows) {
  const detail = rows.map((r) => {
    const reasons = [];
    if (r.transcript?.hasLength) reasons.push('forced turn chết stop=length');
    if (String(r.entry.systemCheck || '').includes('UNVERIFIED') && r.declared === 0) reasons.push('nhãn ngược: FINDINGS: 0 bị gắn UNVERIFIED');
    if (/synthesis truncated/i.test(String(r.entry.error || '')) && r.entry.verified === true) reasons.push('nhãn ngược: GAP bị chấm verified:true');
    if (r.entry.verifier === true && /\[INCOMPLETE SYNTHESIS/i.test(r.brief)) reasons.push('sinh nhầm Verifier cho [INCOMPLETE SYNTHESIS]');
    return { tab: r.tab8, scope: r.scopeId, declared: r.declared, clean: reasons.length === 0, reasons, stops: r.transcript?.stops ?? [] };
  });
  const clean = detail.filter((d) => d.clean).length;
  return { m: detail.length ? Math.round((100 * clean) / detail.length) : 0, cleanWorkers: clean, totalWorkers: detail.length, detail };
}

export function computeG5(rows) {
  const durs = rows.map((r) => r.transcript?.forcedSec).filter((v) => typeof v === 'number');
  const sum = durs.reduce((a, b) => a + b, 0);
  const m = durs.length ? round1(sum / durs.length) : 0;
  const total = durationsFromTranscripts(rows);
  return {
    m, forcedTurns: durs.length, workersWithoutForcedTurn: rows.length - durs.length,
    totalForcedSeconds: round1(sum), maxForcedSeconds: durs.length ? round1(Math.max(...durs)) : 0,
    wallClockPerWorkerSec: total.length ? round1(total.reduce((a, b) => a + b, 0) / total.length) : 0,
    perWorker: rows.map((r) => ({ tab: r.tab8, forcedSec: r.transcript?.forcedSec ?? null, tabSec: r.transcript ? (Date.parse(r.transcript.last.timestamp) - Date.parse(r.transcript.msgs[0].timestamp)) / 1000 : null })),
  };
}

export function durationsFromTranscripts(rows) {
  return rows.map((r) => {
    if (!r.transcript?.last) return null;
    return (Date.parse(r.transcript.last.timestamp) - Date.parse(r.transcript.msgs[0].timestamp)) / 1000;
  }).filter((v) => typeof v === 'number');
}

export function buildMetrics(g1, g2, g3, g4, g5) {
  const raw = {
    G1: { m: g1.m, target: BENCH.targets.G1, weight: BENCH.weights.G1, d: dHigher(g1.m, BENCH.targets.G1) },
    G2: { m: g2.m, target: BENCH.targets.G2, weight: BENCH.weights.G2, d: dHigher(g2.m, BENCH.targets.G2) },
    G3: { m: g3.m, target: BENCH.targets.G3, weight: BENCH.weights.G3, d: dHigher(g3.m, BENCH.targets.G3) },
    G4: { m: g4.m, target: BENCH.targets.G4, weight: BENCH.weights.G4, d: dHigher(g4.m, BENCH.targets.G4) },
    G5: { m: g5.m, target: BENCH.g5.target, weight: BENCH.weights.G5, d: dLower(g5.m, BENCH.g5.target, BENCH.g5.baseline) },
  };
  for (const k of Object.keys(raw)) raw[k].contribution = round2((raw[k].weight / 100) * raw[k].d);
  return raw;
}
