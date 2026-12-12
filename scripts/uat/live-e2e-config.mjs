// SA4E-445 — the SHARED RESOLUTION helpers of the Real-LLM E2E gate.
//
// Every endpoint is resolved from the environment FIRST, then from the user
// `settings.json` (`sdlcAgents.*`), then from the repo runtime settings, and
// ONLY THEN from the documented defaults — a wrong endpoint must never be
// silently replaced by a fallback that hides the misconfiguration.
//
// The PROBES (the real LM Studio / real code-intel MCP calls) live in
// ./live-e2e-probe.mjs; this file only RESOLVES.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');

/** Documented defaults (the LAST resort of the resolution chain). */
const DEFAULT_LLM_BASE_URL = 'http://127.0.0.1:1234/v1';
const DEFAULT_LLM_PROVIDER = 'lmstudio';
const DEFAULT_LLM_MODEL = 'qwen-text';

/** Read + parse a JSON file (null when missing / broken). */
export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/** The candidate user `settings.json` files (the first existing one wins). */
function settingsCandidates() {
  const appdata = process.env.APPDATA ?? '';
  return [
    process.env.LIVE_LLM_SETTINGS,
    path.join(os.homedir(), '.kiro', 'settings.json'),
    appdata ? path.join(appdata, 'Kiro', 'User', 'settings.json') : null,
    appdata ? path.join(appdata, 'Code', 'User', 'settings.json') : null,
  ].filter(Boolean);
}

/** The `sdlcAgents.*` values of the user settings ({} when there is none). */
function readUserSettings() {
  for (const file of settingsCandidates()) {
    const data = readJson(file);
    if (!data || typeof data !== 'object') continue;
    const picked = {};
    for (const [key, value] of Object.entries(data)) {
      if (key.startsWith('sdlcAgents.')) picked[key.slice('sdlcAgents.'.length)] = value;
    }
    if (Object.keys(picked).length > 0) return picked;
  }
  return {};
}

/** The effective LLM configuration (env → user settings → defaults). */
export function resolveLlmConfig(env = process.env) {
  const settings = readUserSettings();
  const provider = env.LIVE_LLM_PROVIDER || settings['llm.provider'] || settings.llmProvider || DEFAULT_LLM_PROVIDER;
  const baseUrl = env.LIVE_LLM_BASE_URL || settings[`llm.${provider}.baseUrl`] || settings.llmBaseUrl || DEFAULT_LLM_BASE_URL;
  const model = env.LIVE_LLM_MODEL || settings['llm.model'] || DEFAULT_LLM_MODEL;
  const nCtx = env.LIVE_LLM_NCTX ? Number(env.LIVE_LLM_NCTX) : undefined;
  return { provider, baseUrl: String(baseUrl).replace(/\/+$/, ''), model, nCtx };
}

/**
 * The effective MCP URL (env → repo runtime settings → opencode.json).
 *
 * FAIL-LOUD: there is NO default any more. A hardcoded fallback could probe
 * the code-intel of ANOTHER workspace (a different KB) and report a green
 * gate for the wrong server. An ambiguous configuration must be explicit.
 */
export function resolveMcpUrl(env = process.env) {
  if (env.LIVE_MCP_URL) return env.LIVE_MCP_URL;
  const runtime = readJson(path.join(REPO, '.code-intel', 'settings.json'));
  if (runtime?.mcpUrl) return runtime.mcpUrl;
  const cfg = readJson(path.join(REPO, 'opencode.json'));
  const servers = cfg?.mcp?.servers ?? cfg?.mcp ?? {};
  const urls = Object.values(servers).map((s) => s?.url).filter((u) => typeof u === 'string');
  if (urls.length === 1) return urls[0];
  throw new Error(
    `the MCP URL is ambiguous (${urls.length} server(s) in opencode.json, none in .code-intel/settings.json) — ` +
    'set LIVE_MCP_URL to the code-intel MCP of THIS workspace',
  );
}

/** One JSON-RPC round-trip against the MCP server. */
export async function mcpCall(url, method, params) {
  const body = { jsonrpc: '2.0', id: Date.now(), method, params };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`MCP ${method} → HTTP ${res.status}`);
  return res.json();
}
