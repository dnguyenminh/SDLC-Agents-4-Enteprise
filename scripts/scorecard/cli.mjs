// SA4E-445 — CLI: parse args + điều phối luồng tính scorecard.
import fs from 'node:fs';
import path from 'node:path';
import { BENCH } from './benchmark.mjs';
import { pickByFile, pickCoordinator } from './coordinator.mjs';
import { decide } from './decision.mjs';
import { loadDeliveredReport } from './delivered-report.mjs';
import { checkHallucinations, loadGates } from './invariants.mjs';
import { readJsonFile } from './json-io.mjs';
import { buildMetrics, computeG1, computeG2, computeG3, computeG4, computeG5, DEAD_STOPS } from './metrics.mjs';
import { defaultTag, printSummary } from './output.mjs';
import { OUT_DIR, REPO } from './paths.mjs';
import { buildScorecard } from './scorecard.mjs';
import { loadSession, mapEntriesToTranscripts, rowsFromEntries } from './session.mjs';
import { round1, round2 } from './util.mjs';

export function parseArgs(argv) {
  const o = { coordTabId: null, prev: null, tag: null, outFile: null, gates: null, coordFile: null, repoRoot: REPO, quiet: false, replayFixtures: null, replay: null, replayLatest: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--prev') o.prev = argv[++i];
    else if (a === '--tag') o.tag = argv[++i];
    else if (a === '--out') o.outFile = argv[++i];
    else if (a === '--gates') o.gates = argv[++i];
    else if (a === '--coord-file') o.coordFile = argv[++i];
    else if (a === '--repo-root') o.repoRoot = path.resolve(argv[++i]);
    else if (a === '--quiet') o.quiet = true;
    // SA4E-445 Contract C: offline replay scoring over sanitized fixtures.
    else if (a === '--replay-fixtures') o.replayFixtures = argv[++i];
    // SA4E-445 Contract C: score ONE fixture file / the LATEST session (.jsonl).
    else if (a === '--replay') o.replay = argv[++i];
    else if (a === '--replay-latest') o.replayLatest = true;
    else if (!a.startsWith('--') && !o.coordTabId) o.coordTabId = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (o.replayFixtures || o.replay || o.replayLatest) return o; // replay mode needs no coordTabId
  if (!o.coordTabId) throw new Error('Usage: node scripts/uat-scorecard.mjs <coordTabId> [--prev f.json] [--tag name] [--out f.json] [--gates f.json] [--coord-file <transcript.jsonl>] [--repo-root dir] [--quiet] [--replay-fixtures <dir> | --replay <file.jsonl> | --replay-latest]');
  return o;
}

/**
 * Dựng context đo. FAIL-LOUD (D1): không xác định được transcript coordinator ⇒
 * ném lỗi ⇒ CLI in `ERROR: …` ra stderr, exit ≠ 0 và KHÔNG ghi file scorecard.
 * Tuyệt đối không để `coord = null` chảy tiếp (đó là false-pass đã phát hiện).
 *
 * `--coord-file` GHIM transcript coordinator (tên file) — dùng bởi gate để bảo
 * đảm scorecard đo ĐÚNG transcript mà gate kiểm (không "cướp" của run khác).
 */
function loadContext(args) {
  const session = loadSession(args.repoRoot, args.coordTabId);
  const pick = args.coordFile
    ? pickByFile(session.transcripts, args.coordFile)
    : pickCoordinator(session.transcripts, args.coordTabId);
  if (!pick.transcript) {
    throw new Error(`Không xác định được transcript coordinator cho tab ${args.coordTabId} — ${pick.reason}`);
  }
  const coord = pick.transcript;
  const deliveredReport = loadDeliveredReport(args.repoRoot, args.coordTabId, coord.last?.timestamp ?? null);
  const map = mapEntriesToTranscripts(session.entries, session.transcripts);
  const rows = rowsFromEntries(session, map);
  const reportText = deliveredReport.used ? deliveredReport.report : (coord.lastText ?? '');
  return { session, coord, coordPick: pick, deliveredReport, rows, reportText, repoRoot: args.repoRoot };
}

function computeAllMetrics(ctx) {
  return {
    g1: computeG1(ctx.coord, ctx.deliveredReport),
    g2: computeG2(ctx.rows),
    g3: computeG3(ctx.rows, ctx.reportText),
    g4: computeG4(ctx.rows),
    g5: computeG5(ctx.rows),
  };
}

function evaluateInvariants(args, ctx, delivered) {
  const gates = loadGates(args.repoRoot, args.gates);
  const gatesData = gates.data || {};
  const i1Known = typeof gatesData.tscErrors === 'number' || typeof gatesData.testFailed === 'number';
  const i1Violated = i1Known && ((gatesData.tscErrors ?? 0) > 0 || (gatesData.testFailed ?? 0) > 0);
  const hallucinations = checkHallucinations(ctx.reportText, args.repoRoot, ctx.rows);
  const lastStop = ctx.coord?.last?.stopReason ?? 'none';
  const finalReportChars = ctx.reportText.trim().length;
  const silentDeath = DEAD_STOPS.includes(lastStop) && !delivered;
  return {
    gates, gatesData, i1Known, i1Violated, hallucinations, lastStop, silentDeath, finalReportChars,
    delivered, deliveredReportUsed: ctx.deliveredReport.used,
  };
}

function loadPrev(args) {
  if (!args.prev) return null;
  const res = readJsonFile(path.resolve(args.prev), `WARN: ${path.basename(args.prev)} không parse được (BOM/không phải JSON) — ΔH sẽ không tính được (prev = null)`);
  return res.ok ? res.data : null;
}

function computeScore(metrics, inv, prev) {
  const componentSum = round2(Object.values(metrics).reduce((a, x) => a + x.contribution, 0));
  const penalty = (inv.i1Violated ? BENCH.penalties.I1 : 0) + (inv.hallucinations.count > 0 ? BENCH.penalties.I2 : 0) + (inv.silentDeath ? BENCH.penalties.I3 : 0);
  const rawH = round2(componentSum + penalty);
  const H = round2(Math.min(100, rawH));
  const deltaH = prev ? round2(H - Number(prev.H)) : null;
  const hardViolations = (inv.i1Violated ? 1 : 0) + (inv.hallucinations.count > 0 ? 1 : 0) + (inv.silentDeath ? 1 : 0);
  return { componentSum, penalty, rawH, H, deltaH, hardViolations };
}

function buildPillars(metrics, prev) {
  return Object.keys(metrics).map((k) => ({
    id: k,
    d: metrics[k].d,
    deltaD: prev ? round1(metrics[k].d - Number(prev.metrics?.[k]?.d ?? metrics[k].d)) : 0,
  }));
}

function resolveOutFile(args, tag) {
  if (args.outFile) {
    return path.isAbsolute(args.outFile) ? args.outFile : path.join(args.repoRoot, args.outFile);
  }
  return path.join(OUT_DIR, `scorecard-${tag}.json`);
}

function writeScorecard(outFile, sc) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(sc, null, 2) + '\n', 'utf8');
}

export async function main() {
  const args = parseArgs(process.argv.slice(2));
  // SA4E-445 Contract C — offline replay mode: score fixtures, exit non-zero on blocking failure.
  if (args.replayFixtures) {
    const dir = path.isAbsolute(args.replayFixtures)
      ? args.replayFixtures
      : path.join(REPO, 'extension', 'src', 'pi-workflow', '__tests__', 'fixtures', 'session-replays');
    const { scoreReplayFixtures } = await import('./replay-invariants.mjs');
    const { exitCode } = scoreReplayFixtures(dir, { quiet: args.quiet });
    process.exitCode = exitCode;
    return;
  }
  // SA4E-445 Contract C — score ONE fixture (--replay <file>) or the LATEST
  // session/fixture (--replay-latest: .pi/sessions mới nhất, fallback fixtures).
  if (args.replay || args.replayLatest) {
    const { scoreReplayFile, latestReplayFile } = await import('./replay-invariants.mjs');
    const file = args.replay
      ? (path.isAbsolute(args.replay) ? args.replay : path.join(args.repoRoot, args.replay))
      : latestReplayFile(args.repoRoot);
    if (!file || !fs.existsSync(file)) {
      throw new Error(`Không xác định được replay file — ${file ?? 'không có .jsonl nào trong .pi/sessions lẫn fixtures/session-replays'}`);
    }
    const result = scoreReplayFile(file, { quiet: args.quiet });
    process.exitCode = result.blockingFailed ? 1 : 0;
    return;
  }
  const ctx = loadContext(args);
  const rawMetrics = computeAllMetrics(ctx);
  const metrics = buildMetrics(rawMetrics.g1, rawMetrics.g2, rawMetrics.g3, rawMetrics.g4, rawMetrics.g5);
  const inv = evaluateInvariants(args, ctx, rawMetrics.g1.delivered);
  const prev = loadPrev(args);
  const score = computeScore(metrics, inv, prev);
  const pillars = buildPillars(metrics, prev);
  const decision = decide({ H: score.H, deltaH: score.deltaH, hardViolations: score.hardViolations, prev: prev ? { ...prev, metricsPillars: pillars } : null });
  const tag = args.tag || defaultTag(args.prev, OUT_DIR);
  const outFile = resolveOutFile(args, tag);
  const sc = buildScorecard({ args, tag, ctx, rawMetrics, metrics, inv, prev, score, decision });
  writeScorecard(outFile, sc);
  if (!args.quiet) printSummary(sc);
  console.log(`Wrote ${outFile}`);
}
