// SA4E-445 — the SHARED PROBES of the Real-LLM E2E gate.
//
// NOTHING here is stubbed: the probes hit the REAL LM Studio and the REAL
// code-intel MCP server. Every probe FAILS LOUD (the message says exactly
// which endpoint is broken) — a silent fallback would hide a broken env.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { REPO, readJson, mcpCall, resolveLlmConfig, resolveMcpUrl } from './live-e2e-config.mjs';
import { assertMemGet } from './live-e2e-probe-kb.mjs';

/** The context window of one model entry (the local servers report it variously). */
export function contextWindowOf(entry) {
  const args = Array.isArray(entry?.status?.args) ? entry.status.args : [];
  const ctxArg = args.find((a) => typeof a === 'string' && a.startsWith('--ctx-size='));
  const candidates = [
    entry?.loaded_context_length,
    entry?.max_context_length,
    entry?.context_length,
    entry?.max_model_len,
    entry?.meta?.n_ctx,
    ctxArg ? Number(ctxArg.split('=')[1]) : undefined,
  ];
  const found = candidates.find((v) => typeof v === 'number' && v > 0);
  return found ?? undefined;
}

/** The model entries of `/v1/models` with their load state + window. */
export function parseModelEntries(data) {
  const entries = Array.isArray(data?.data) ? data.data : [];
  return entries.map((m) => ({
    id: m?.id,
    loaded: m?.status?.value === 'loaded',
    nCtx: contextWindowOf(m),
    exposesLoadState: typeof m?.status?.value === 'string',
  }));
}

/** Condition 1b — the model must be LOADED (the load state must be visible). */
function assertModelLoaded(chosen, entries, cfg) {
  if (!chosen.exposesLoadState) {
    if (process.env.LIVE_LLM_ASSUME_LOADED !== '1') {
      throw new Error(
        `LLM ${cfg.baseUrl}/models does NOT report the load state of '${cfg.model}' (no status.value) — ` +
        'the "the model is LOADED" condition CANNOT be verified. Use a server that reports it, ' +
        'or set LIVE_LLM_ASSUME_LOADED=1 to accept it explicitly.',
      );
    }
    return;
  }
  if (chosen.loaded) return;
  const loaded = entries.filter((e) => e.loaded).map((e) => e.id);
  throw new Error(
    `LLM model '${cfg.model}' is NOT loaded (the server serves it but no weights are resident) — ` +
    `loaded now: ${loaded.join(', ') || '(none)'} — set LIVE_LLM_MODEL to a loaded id`,
  );
}

/** Condition 1 — the LLM endpoint is real and the model is LOADED. */
export async function checkLlm(cfg) {
  const res = await fetch(`${cfg.baseUrl}/models`, { signal: AbortSignal.timeout(8000) });
  if (res.status !== 200) throw new Error(`LLM ${cfg.baseUrl}/models → HTTP ${res.status}`);
  const data = await res.json();
  const entries = parseModelEntries(data);
  if (!entries.length) throw new Error(`LLM ${cfg.baseUrl}/models returned NO model`);
  const ids = entries.map((e) => e.id).filter(Boolean);
  const chosen = entries.find((e) => e.id === cfg.model);
  if (!chosen) throw new Error(`LLM model '${cfg.model}' is NOT served (available: ${ids.join(', ')})`);
  assertModelLoaded(chosen, entries, cfg);
  return { modelIds: ids, nCtx: chosen.nCtx, loaded: entries.filter((e) => e.loaded).map((e) => e.id) };
}

/** Condition 2 + 3 — the MCP server is real and exposes the KB tools. */
export async function checkMcp(url) {
  if (!/:(\d+)\//.test(url)) {
    throw new Error(`MCP URL '${url}' has NO explicit port (the MCP bridge dials 127.0.0.1:<port>/mcp)`);
  }
  const init = await mcpCall(url, 'initialize', {
    protocolVersion: '2024-11-05', capabilities: {},
    clientInfo: { name: 'sa4e-445-preflight', version: '1.0' },
  });
  if (init?.error) throw new Error(`MCP initialize failed: ${init.error.message}`);
  const list = await mcpCall(url, 'tools/list', {});
  const tools = list?.result?.tools ?? [];
  if (!tools.length) throw new Error('MCP tools/list returned 0 tool');
  const names = tools.map((t) => t?.name);
  for (const required of ['mem_search', 'mem_ingest']) {
    if (!names.includes(required)) throw new Error(`MCP tool '${required}' is missing (tools/list)`);
  }
  const memGetId = await assertMemGet(url);
  return { toolCount: tools.length, names, memGetId };
}

/**
 * The PowerShell executable to spawn.
 *
 * WHY `pwsh` FIRST: a Windows PowerShell 5.1 child spawned from Node inherits
 * the pwsh-7 PSModulePath, so `Get-FileHash` (Microsoft.PowerShell.Utility) is
 * NOT autoloadable and the script dies with "Get-FileHash is not recognized".
 * pwsh 7 resolves the cmdlet with the inherited module path.
 */
function powershellExe() {
  for (const exe of ['pwsh', 'powershell']) {
    const probe = spawnSync(exe, ['-NoProfile', '-Command', '(Get-Command Get-FileHash -ErrorAction SilentlyContinue).Source'], { encoding: 'utf8' });
    if (probe.status === 0 && (probe.stdout ?? '').includes('Get-FileHash')) return exe;
  }
  return 'pwsh';
}

/** Condition 4 — the repo bundle is byte-identical to the INSTALLED one. */
export function checkBundle() {
  const script = path.join(REPO, 'scripts', 'uat', 'tier1', 'deploy-verify.ps1');
  const version = readJson(path.join(REPO, 'extension', 'package.json'))?.version ?? '0.0.0';
  const run = spawnSync(powershellExe(), [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Version', String(version), '-RepoRoot', REPO,
  ], { encoding: 'utf8' });
  const out = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  const sha = /repo\s+SHA-256\s*:\s*([0-9A-Fa-f]{64})/.exec(out);
  if (!sha) throw new Error(`bundle check produced NO SHA-256:\n${out.slice(0, 300)}`);
  if (!/RESULT:\s*MATCH/i.test(out)) throw new Error(`bundle MISMATCH (repo vs installed):\n${out}`);
  return { bundleSha: sha[1].toUpperCase(), version };
}

/** The SHA-256 of the repo bundle (Node crypto — no PowerShell needed). */
export function repoBundleSha() {
  const file = path.join(REPO, 'extension', 'out', 'extension.js');
  if (!fs.existsSync(file)) return undefined;
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
}

/** Probe the LLM (the failure is captured, never thrown). */
async function probeLlm(cfg) {
  try {
    const llm = await checkLlm(cfg);
    return { failure: null, nCtx: llm.nCtx, loaded: llm.loaded };
  } catch (err) {
    return { failure: `LLM: ${err.message}`, nCtx: undefined, loaded: [] };
  }
}

/** Probe the MCP server (the failure is captured, never thrown). */
async function probeMcp(url) {
  try {
    const mcp = await checkMcp(url);
    return { failure: null, toolCount: mcp.toolCount, memGetId: mcp.memGetId };
  } catch (err) {
    return { failure: `MCP: ${err.message}`, toolCount: 0, memGetId: null };
  }
}

/** Probe the installed bundle (the failure is captured, never thrown). */
function probeBundle(checkVsix) {
  let bundleSha = repoBundleSha();
  if (!checkVsix) return { failure: null, bundleSha };
  try {
    bundleSha = checkBundle().bundleSha;
    return { failure: null, bundleSha };
  } catch (err) {
    return { failure: `BUNDLE: ${err.message}`, bundleSha };
  }
}

/**
 * Run EVERY preflight condition.
 *
 * @returns the failures (empty = ready) + the summary the table prints.
 */
export async function runPreflight(opts = {}) {
  const cfg = resolveLlmConfig();
  const llm = await probeLlm(cfg);
  let mcpUrl = '(unresolved)';
  let mcp = { failure: null, toolCount: 0, memGetId: null };
  try {
    mcpUrl = resolveMcpUrl();
    mcp = await probeMcp(mcpUrl);
  } catch (err) {
    mcp = { failure: `MCP: ${err.message}`, toolCount: 0, memGetId: null };
  }
  const bundle = probeBundle(opts.checkVsix === true);
  const info = {
    llmUrl: cfg.baseUrl, modelId: cfg.model, mcpUrl,
    toolCount: mcp.toolCount, bundleSha: bundle.bundleSha,
    nCtx: llm.nCtx, loadedModels: llm.loaded, memGetId: mcp.memGetId,
  };
  return { failures: [llm.failure, mcp.failure, bundle.failure].filter(Boolean), info };
}
