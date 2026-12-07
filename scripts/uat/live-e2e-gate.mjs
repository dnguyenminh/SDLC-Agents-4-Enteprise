#!/usr/bin/env node
// SA4E-445 — the Real-LLM E2E GATE (the Pre-UAT verdict).
//
//   node scripts/uat/live-e2e-gate.mjs <coordTabId> [--prev f.json] [--tag name]
//        [--out f.json] [--mode smoke|full]
//
// IT COMPUTES
//   1. the SCORECARD of the run (`scripts/uat-scorecard.mjs <coordTabId>`);
//   2. the ANTI-CHEAT gate (no real tokens / real workers ⇒ NOT a run);
//   3. the HARD gate (100% for BOTH smoke and full);
//   4. the REGRESSION gate (full mode only, against `--prev`).
//
// EXIT CODES
//   0 = READY FOR USER UAT
//   1 = CODE FAIL
//   2 = ENV INVALID (the LLM/MCP died — NOT a product verdict)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REPO } from './live-e2e-config.mjs';
import {
  coordinatorText, loadIndexRows, loadTranscripts, spanSecOf, splitRun, tokensOf,
} from './live-e2e-gate-checks.mjs';
import { hardGate, regressionGate } from './live-e2e-gate-criteria.mjs';
import { loadRunManifest } from './live-e2e-run-scope.mjs';
import { antiCheatReport, buildReport, criterion, indexFailureReport, printReport } from './live-e2e-gate-report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCORECARDS = path.join(REPO, 'documents', 'SA4E-445', 'scorecards');

/** Parse the CLI args of the gate. */
export function parseArgs(argv) {
  const o = { coordTabId: null, prev: null, tag: null, outFile: null, mode: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--prev') o.prev = argv[++i];
    else if (a === '--tag') o.tag = argv[++i];
    else if (a === '--out') o.outFile = argv[++i];
    else if (a === '--mode') o.mode = argv[++i];
    else if (!a.startsWith('--') && !o.coordTabId) o.coordTabId = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!o.coordTabId) {
    throw new Error('Usage: node scripts/uat/live-e2e-gate.mjs <coordTabId> [--prev f.json] [--tag name] [--out f.json] [--mode smoke|full]');
  }
  return o;
}

/** The argv of the scorecard call (the gate NEVER computes the scorecard itself). */
export function scorecardArgs(args, outFile, coordFile) {
  return [
    path.join(REPO, 'scripts', 'uat-scorecard.mjs'), args.coordTabId,
    ...(args.prev ? ['--prev', args.prev] : []),
    ...(args.tag ? ['--tag', args.tag] : []),
    ...(coordFile ? ['--coord-file', coordFile] : []), '--out', outFile,
  ];
}

/** Run the scorecard of the run (the gate NEVER computes it itself). */
function runScorecard(args, outFile, coordFile) {
  const res = spawnSync(process.execPath, scorecardArgs(args, outFile, coordFile),
    { cwd: REPO, encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

/** Load the scorecard of the run + the previous scorecard (null = FAILED). */
function loadScores(args, outFile, coordFile) {
  const score = runScorecard(args, outFile, coordFile);
  if (score.status !== 0) {
    console.error(`FAIL: the scorecard could not be computed — ${score.stderr.trim() || score.stdout.trim()}`);
    return null;
  }
  const sc = JSON.parse(fs.readFileSync(path.resolve(REPO, outFile), 'utf8'));
  const prevFile = args.prev ? path.resolve(REPO, args.prev) : null;
  const prev = prevFile && fs.existsSync(prevFile)
    ? JSON.parse(fs.readFileSync(prevFile, 'utf8')) : null;
  return { sc, prev };
}

/** The anti-cheat gate (a run without real tokens/workers is NOT a run). */
function antiCheat(transcripts, coord, workers) {
  const tokens = [...transcripts].reduce((sum, t) => sum + tokensOf(t), 0);
  const durationSec = Math.max(0, ...transcripts.map((t) => spanSecOf(t)));
  const out = [
    criterion('AC1', 'duration >= 10s', durationSec >= 10, `${durationSec}s`),
    criterion('AC2', 'tokens > 0', tokens > 0, `${tokens} tokens`),
    criterion('AC3', '>= 2 worker transcripts of THIS run', workers.length >= 2, `${workers.length} worker transcript(s)`),
    criterion('AC4', 'coordinator transcript found', !!coord, coord ? path.basename(coord.file) : 'NOT FOUND'),
  ];
  return { criteria: out, pass: out.every((c) => c.pass), tokens, durationSec, workerCount: workers.length };
}

/** Evaluate the run: the anti-cheat + the hard + the regression gates. */
function evaluate(args, outFile, scores, scope) {
  const coordText = coordinatorText(scope.coord);
  const ac = antiCheat(scope.all, scope.coord, scope.workers);
  if (!ac.pass) return { report: antiCheatReport(args, outFile, scores.sc, ac), exitCode: 1 };
  let rows;
  try { rows = loadIndexRows(REPO, args.coordTabId); }
  catch (err) {
    const report = indexFailureReport(args, outFile, scores.sc, err);
    return { report, exitCode: 1 };
  }
  const hard = hardGate(scores.sc, rows, scope, coordText);
  const reg = regressionGate(scores.sc, scores.prev, args.mode);
  const report = buildReport(args, outFile, scores.sc, ac, hard, reg, scope.matchedBy);
  return { report, exitCode: hard.envDeaths > 0 ? 2 : (hard.pass && reg.pass ? 0 : 1) };
}

/** The CLI entry of the gate. */
export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const tag = args.tag ?? 'gate';
  const outFile = args.outFile ?? path.join('documents', 'SA4E-445', 'scorecards', `e2e-${tag}.json`);
  const transcripts = loadTranscripts(REPO);
  const manifest = loadRunManifest(REPO, args.coordTabId, args.tag);
  const scope = splitRun(transcripts, args.coordTabId, manifest);
  const coordFile = scope.coord ? path.basename(scope.coord.file) : null;
  const scores = loadScores(args, outFile, coordFile);
  if (!scores) return 1;
  const { report, exitCode } = evaluate(args, outFile, scores, scope);
  printReport(report);
  fs.mkdirSync(SCORECARDS, { recursive: true });
  fs.writeFileSync(path.join(SCORECARDS, `e2e-${tag}.gate.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().then((code) => process.exit(code)).catch((err) => {
    console.error(`FAIL: the gate crashed — ${err.message}`);
    process.exit(1);
  });
}
