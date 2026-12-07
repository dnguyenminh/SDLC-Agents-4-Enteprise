/**
 * SA4E-445 — the ENTRY of the Real-LLM E2E.
 *
 * It runs inside vitest (the ONLY runner that can alias the `vscode` module
 * id to the test mock — `tsx` cannot), but NOTHING about the pipeline is
 * mocked: the adapter, the MCP bridge, the peer runtime, the KB and the LLM
 * are the production ones.
 *
 * The runner (`scripts/uat/tier2-live-llm-e2e.mjs`) passes the whole
 * configuration through env vars so the run is reproducible from the CLI.
 */
import { describe, expect, it } from 'vitest';
import { runLiveE2e } from './live-e2e-runtime.js';
import { promptOf, type LiveE2eMode } from './live-e2e-prompt.js';

/** Read a REQUIRED env var (the runner always sets it). */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`LIVE E2E: env '${name}' is required`);
  return value;
}

/** The workspace root of the run (the repo root). */
function workspaceRoot(): string {
  return process.env.LIVE_E2E_WORKSPACE || process.cwd();
}

describe('SA4E-445 — Real-LLM E2E (live LM Studio + live code-intel MCP)', () => {
  it('runs the REAL pipeline and writes the run manifest', async () => {
    const mode = (process.env.LIVE_E2E_MODE ?? 'smoke') as LiveE2eMode;
    const timeoutMin = Number(process.env.LIVE_E2E_TIMEOUT_MIN ?? '12');
    const manifest = await runLiveE2e({
      workspaceRoot: workspaceRoot(),
      coordTabId: required('LIVE_E2E_COORD_TAB_ID'),
      mode,
      prompt: promptOf(mode),
      provider: process.env.LIVE_LLM_PROVIDER ?? 'lmstudio',
      baseUrl: (process.env.LIVE_LLM_BASE_URL ?? 'http://127.0.0.1:1234/v1').replace(/\/+$/, ''),
      model: process.env.LIVE_LLM_MODEL ?? 'qwen-text',
      mcpUrl: required('LIVE_MCP_URL'),
      manifestFile: required('LIVE_E2E_MANIFEST'),
      progressFile: required('LIVE_E2E_PROGRESS'),
      timeoutMin,
    });
    expect(manifest.timedOut, 'the live E2E timed out').toBe(false);
    expect(manifest.error, 'the live E2E raised an error').toBeUndefined();
    expect(manifest.workerCount, 'no worker was spawned — the delegation did not run').toBeGreaterThan(0);
  }, 60 * 60 * 1000);
});
