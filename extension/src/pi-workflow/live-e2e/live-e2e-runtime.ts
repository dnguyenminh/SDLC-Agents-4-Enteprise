/**
 * SA4E-445 — the RUNTIME of the Real-LLM E2E.
 *
 * It wires the REAL production pieces and NOTHING else:
 *   - `PiWorkflowAdapter` (the production turn pipeline),
 *   - `McpBridge` over the REAL code-intel MCP (HTTP JSON-RPC),
 *   - the REAL LLM provider pointed at LM Studio,
 *   - the REAL peer runtime (workers spawn, ingest, recall, synthesize).
 *
 * The ONLY test-infra seam is the injected VS Code configuration (the
 * `sdlcAgents.llm.*` values) — production code is NOT modified.
 */
import { PiWorkflowAdapter } from '../pi-workflow-adapter.js';
import { createLlmProvider } from '../../mcp/providers/index.js';
import { setPeerTabManager } from '../peer/runtime.js';
import { __setConfigurationValues } from '../../test/mocks/vscode-config.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LiveE2eTabManager } from './live-e2e-tab-manager.js';
import { LiveMcpServerManager } from './live-e2e-server-manager.js';
import { LiveE2eProgressLog } from './live-e2e-progress.js';
import { LiveE2eWatcher } from './live-e2e-watcher.js';
import { buildManifest, writeManifest, type LiveE2eManifest, type LiveE2eManifestInput } from './live-e2e-manifest.js';

/** The options of ONE live E2E run. */
export interface LiveE2eRunOptions {
  workspaceRoot: string;
  coordTabId: string;
  mode: string;
  prompt: string;
  provider: string;
  baseUrl: string;
  model: string;
  mcpUrl: string;
  manifestFile: string;
  progressFile: string;
  timeoutMin: number;
}

/** Inject the `sdlcAgents.llm.*` values the production code reads. */
function injectLlmConfig(opts: LiveE2eRunOptions): void {
  const values: Record<string, unknown> = {
    'llm.provider': opts.provider,
    'llm.model': opts.model,
  };
  values[`llm.${opts.provider}.baseUrl`] = opts.baseUrl;
  values.llmBaseUrl = opts.baseUrl;
  __setConfigurationValues(values);
}

/** Build the REAL adapter (the production MCP manager + the REAL provider). */
function buildAdapter(opts: LiveE2eRunOptions, progress: LiveE2eProgressLog): PiWorkflowAdapter {
  const mcp = new LiveMcpServerManager({ url: opts.mcpUrl });
  return new PiWorkflowAdapter({
    mcpManager: mcp,
    workspaceRoot: opts.workspaceRoot,
    onEvent: (msg) => progress.handle(msg),
    llmProvider: createLlmProvider(undefined),
  });
}

/** Wait for the turn, aborting it cleanly when the budget is exhausted. */
async function runTurnWithBudget(
  adapter: PiWorkflowAdapter, opts: LiveE2eRunOptions, progress: LiveE2eProgressLog,
): Promise<{ timedOut: boolean; error?: string }> {
  const budgetMs = Math.max(1, opts.timeoutMin) * 60_000;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), budgetMs);
  });
  const turn = adapter.invokeChat(opts.prompt, undefined, undefined, opts.coordTabId)
    .then(() => 'done' as const)
    .catch((err: unknown) => `error:${(err as Error)?.message ?? String(err)}`);
  const outcome = await Promise.race([turn, timeout]);
  if (timer) clearTimeout(timer);
  if (outcome === 'timeout') {
    progress.push('timeout', `turn exceeded ${opts.timeoutMin} min — aborting cleanly`);
    adapter.cancel(opts.coordTabId);
    return { timedOut: true };
  }
  if (outcome.startsWith('error:')) {
    return { timedOut: false, error: outcome.slice('error:'.length) };
  }
  return { timedOut: false };
}

/** The raw facts of ONE run (the manifest is derived from them). */
function manifestInput(
  opts: LiveE2eRunOptions, progress: LiveE2eProgressLog, tabs: LiveE2eTabManager,
  startedAt: Date, finishedAt: Date, result: { timedOut: boolean; error?: string },
): LiveE2eManifestInput {
  const errors = progress.all().filter((l) => l.kind === 'error');
  const delivered = readDeliveredReport(opts.workspaceRoot, opts.coordTabId);
  return {
    mode: opts.mode, coordTabId: opts.coordTabId, workspaceRoot: opts.workspaceRoot,
    mcpUrl: opts.mcpUrl,
    llm: { provider: opts.provider, baseUrl: opts.baseUrl, model: opts.model },
    prompt: opts.prompt, startedAt: startedAt.toISOString(), finishedAt: finishedAt.toISOString(),
    durationSec: Math.round(progress.elapsedMs() / 1000), timedOut: result.timedOut,
    ...(result.error ? { error: result.error } : {}),
    workerTabIds: tabs.created.map((t) => t.tabId),
    progressFile: opts.progressFile, progressLines: progress.all().length,
    finalTextChars: delivered.length, errorCount: errors.length,
  };
}

/** The delivered report of the coordinator (the REAL final answer). */
export function readDeliveredReport(workspaceRoot: string, coordTabId: string): string {
  const file = path.join(workspaceRoot, '.code-intel', 'sessions', coordTabId, 'delivered-report.json');
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return typeof data?.report === 'string' ? data.report : '';
  } catch {
    return '';
  }
}

/** The key of the prompt inside a transcript (the SDK strips the slash command). */
export function promptKeyOf(prompt: string): string {
  return String(prompt ?? '').replace(/^\/\S+\s*/, '').trim();
}

/** Run ONE live E2E (the REAL adapter against the REAL LLM + MCP). */
export async function runLiveE2e(opts: LiveE2eRunOptions): Promise<LiveE2eManifest> {
  const progress = new LiveE2eProgressLog(opts.progressFile);
  const startedAt = new Date();
  injectLlmConfig(opts);
  const tabs = new LiveE2eTabManager();
  setPeerTabManager(tabs);
  const adapter = buildAdapter(opts, progress);
  const watcher = new LiveE2eWatcher(opts.workspaceRoot, opts.coordTabId, progress, promptKeyOf(opts.prompt));
  watcher.start();
  progress.push('start', `${opts.mode} — model=${opts.model} mcp=${opts.mcpUrl}`);
  const result = await runTurnWithBudget(adapter, opts, progress);
  watcher.stop();
  const finishedAt = new Date();
  const manifest = buildManifest(manifestInput(opts, progress, tabs, startedAt, finishedAt, result));
  writeManifest(opts.manifestFile, manifest);
  progress.push('done', `manifest=${opts.manifestFile} workers=${manifest.workerCount} finalChars=${manifest.finalTextChars}`);
  return manifest;
}
