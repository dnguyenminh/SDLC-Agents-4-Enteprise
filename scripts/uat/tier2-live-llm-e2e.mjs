#!/usr/bin/env node
// SA4E-445 — the Real-LLM E2E RUNNER (Tier 2).
//
//   node scripts/uat/tier2-live-llm-e2e.mjs [--mode smoke|full] [--prev f.json]
//        [--tag name] [--out f.json] [--timeout-min n]
//
// WHAT IT DOES
//   1. the PREFLIGHT (real LM Studio + real code-intel MCP) — a failure stops
//      the run BEFORE a single token is spent;
//   2. a FRESH coordinator session (`coordTabId` = a new UUID) under
//      `.pi/sessions/<coordTabId>/` — the scorecard reads it later;
//   3. the REAL pipeline (vitest entry → production PiWorkflowAdapter +
//      McpBridge + peer runtime) against the REAL LM Studio;
//   4. the SCORECARD of the run (`scripts/uat-scorecard.mjs <coordTabId>`).
//
// NOTHING is stubbed: the LLM, the MCP, the KB, the peer workers and the
// transcripts are the production ones. A timeout aborts the run CLEANLY
// (exit 1) instead of pretending it finished.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REPO, resolveLlmConfig } from './live-e2e-config.mjs';
import { runPreflight } from './live-e2e-probe.mjs';
import { gateVerdict } from './tier2-live-e2e-gate-run.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCORECARDS = path.join(REPO, 'documents', 'SA4E-445', 'scorecards');
const DEFAULT_TIMEOUT_MIN = { smoke: 12, full: 30 };

/** Parse the CLI args of the runner. */
export function parseArgs(argv) {
  const o = { mode: 'smoke', prev: null, tag: null, outFile: null, timeoutMin: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode') o.mode = argv[++i];
    else if (a === '--prev') o.prev = argv[++i];
    else if (a === '--tag') o.tag = argv[++i];
    else if (a === '--out') o.outFile = argv[++i];
    else if (a === '--timeout-min') o.timeoutMin = Number(argv[++i]);
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (o.mode !== 'smoke' && o.mode !== 'full') throw new Error(`--mode must be 'smoke' or 'full' (got '${o.mode}')`);
  if (o.timeoutMin !== null && (!Number.isFinite(o.timeoutMin) || o.timeoutMin <= 0)) {
    throw new Error(`--timeout-min must be a number > 0 (got '${o.timeoutMin}')`);
  }
  return o;
}

/** The default previous scorecard (the best one, when it exists). */
function defaultPrev() {
  const best = path.join(SCORECARDS, 'scorecard-best.json');
  return fs.existsSync(best) ? best : null;
}

/** The artifact paths of ONE run. */
function buildPaths(args, tag) {
  return {
    outFile: args.outFile ?? path.join('documents', 'SA4E-445', 'scorecards', `e2e-${tag}.json`),
    runFile: path.join(SCORECARDS, `e2e-${tag}.run.json`),
    progressFile: path.join(SCORECARDS, `e2e-${tag}.progress.jsonl`),
    entryManifest: path.join(SCORECARDS, `e2e-${tag}.entry.json`),
  };
}

/** The env of the vitest child (the whole run configuration). */
function buildEnv(args, llm, mcpUrl, coordTabId, paths) {
  return {
    ...process.env,
    LIVE_E2E_MODE: args.mode,
    LIVE_E2E_COORD_TAB_ID: coordTabId,
    LIVE_E2E_WORKSPACE: REPO,
    LIVE_E2E_MANIFEST: paths.entryManifest,
    LIVE_E2E_PROGRESS: paths.progressFile,
    LIVE_E2E_TIMEOUT_MIN: String(args.timeoutMin),
    LIVE_LLM_BASE_URL: llm.baseUrl,
    LIVE_LLM_MODEL: llm.model,
    LIVE_LLM_PROVIDER: llm.provider,
    LIVE_MCP_URL: mcpUrl,
  };
}

/** Run the vitest entry (the REAL pipeline) with a hard wall-clock budget. */
function runVitest(env, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn('npx.cmd', ['vitest', 'run', '--config', 'vitest.live-e2e.config.ts'], {
      cwd: path.join(REPO, 'extension'), env, shell: true, stdio: 'inherit',
    });
    const killer = setTimeout(() => {
      console.error(`[live-e2e] TIMEOUT after ${Math.round(timeoutMs / 60000)} min — killing the run`);
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { encoding: 'utf8' });
    }, timeoutMs);
    child.on('close', (code) => { clearTimeout(killer); resolve(code ?? 1); });
  });
}

/** The scorecard of the run (the gate NEVER computes it itself). */
function runScorecard(coordTabId, prev, tag, outFile) {
  const score = spawnSync(process.execPath, [
    path.join(REPO, 'scripts', 'uat-scorecard.mjs'), coordTabId,
    ...(prev ? ['--prev', prev] : []), '--tag', tag, '--out', outFile,
  ], { cwd: REPO, encoding: 'utf8', stdio: 'inherit' });
  return score.status;
}

/** The argv of the GATE call (the runner runs the gate by itself). */
export { gateArgs } from './tier2-live-e2e-gate-run.mjs';

/** Write the run manifest of the runner (the E2E entry writes its own). */
function writeRunManifest(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

/** The data of the run manifest of the runner. */
function runManifestData(args, paths, coordTabId, llm, mcpUrl, entry, code) {
  return {
    schema: 'sa4e-445-live-e2e-run', mode: args.mode, tag: args.tag ?? args.mode, coordTabId,
    startedAt: entry?.startedAt ?? null, finishedAt: entry?.finishedAt ?? null,
    durationSec: entry?.durationSec ?? null, vitestExitCode: code,
    timedOut: entry?.timedOut ?? null, workerCount: entry?.workerCount ?? 0,
    llm: llm.model, mcpUrl, scorecard: paths.outFile,
    entryManifest: paths.entryManifest, progressFile: paths.progressFile,
  };
}

/** Finish the run: the run manifest + the scorecard + the Pre-UAT gate verdict. */
export function finishRun(args, paths, coordTabId, llm, mcpUrl, prev, code) {
  const entry = fs.existsSync(paths.entryManifest)
    ? JSON.parse(fs.readFileSync(paths.entryManifest, 'utf8')) : null;
  writeRunManifest(paths.runFile, runManifestData(args, paths, coordTabId, llm, mcpUrl, entry, code));
  if (!entry || code !== 0) {
    console.error(`FAIL: the live E2E did not complete (vitest exit=${code}, manifest=${entry ? 'written' : 'missing'})`);
    return 1;
  }
  const status = runScorecard(coordTabId, prev, args.tag ?? args.mode, paths.outFile);
  if (status !== 0) {
    console.error('FAIL: the scorecard could not be computed');
    return 1;
  }
  const gateStatus = gateVerdict(args, paths, coordTabId, prev);
  if (gateStatus !== 0) return gateStatus;
  console.log(`[live-e2e] DONE coordTabId=${coordTabId} scorecard=${paths.outFile}`);
  return 0;
}

/** The CLI entry of the runner. */
export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const tag = args.tag ?? args.mode;
  const paths = buildPaths(args, tag);
  args.timeoutMin = args.timeoutMin ?? DEFAULT_TIMEOUT_MIN[args.mode];
  const prev = args.prev ?? defaultPrev();
  // The runner checks the INSTALLED bundle too (condition 4) — the run must
  // not spend a token against a bundle the user has not installed yet.
  const preflight = await runPreflight({ checkVsix: true });
  for (const failure of preflight.failures) console.error(`FAIL: ${failure}`);
  if (preflight.failures.length) return 1;
  const coordTabId = crypto.randomUUID();
  const llm = resolveLlmConfig();
  const mcpUrl = preflight.info.mcpUrl;
  console.log(`[live-e2e] mode=${args.mode} coordTabId=${coordTabId} model=${llm.model} timeout=${args.timeoutMin}min`);
  const env = buildEnv(args, llm, mcpUrl, coordTabId, paths);
  const code = await runVitest(env, (args.timeoutMin + 5) * 60_000);
  return finishRun(args, paths, coordTabId, llm, mcpUrl, prev, code);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().then((code) => process.exit(code)).catch((err) => {
    console.error(`FAIL: the live E2E runner crashed — ${err.message}`);
    process.exit(1);
  });
}
