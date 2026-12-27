/**
 * SA4E-454 (SIZE campaign) — Shared helpers for the cross-process E2E tests
 * (cross-process.e2e.test.ts, drawio-convert.e2e.test.ts).
 *
 * Extracted so each test file stays ≤200 lines with functions ≤20 SLOC while
 * keeping the exact same spawn/wait/connect behavior as before the split.
 */
import * as cp from 'child_process';
import * as path from 'path';
import { vi } from 'vitest';
import type * as vscode from 'vscode';

export interface SpawnBackendOptions {
  /** Backend working directory (contains src/index.ts + node_modules sibling). */
  cwd: string;
  /** CODE_INTEL_PORT value for the spawned process. */
  port: number;
  /** Extra env vars (e.g. CODE_INTEL_WORKSPACE / CODE_INTEL_DATA_DIR). */
  extraEnv?: Record<string, string>;
}

/** Forks the backend MCP server via tsx with an isolated env. */
export function spawnBackend(opts: SpawnBackendOptions): cp.ChildProcess {
  const cli = path.resolve(opts.cwd, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
  return cp.fork(cli, ['src/index.ts'], {
    cwd: opts.cwd, execPath: 'node', stdio: 'pipe',
    env: { ...process.env, CODE_INTEL_PORT: opts.port.toString(), ...opts.extraEnv },
  });
}

/** Resolves when the backend logs "Backend MCP Server ready" (60s cap). */
export function waitForBackendReady(proc: cp.ChildProcess): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let isReady = false;
    const timeout = setTimeout(() => {
      if (!isReady) { proc.kill('SIGKILL'); reject(new Error('Backend server failed to start within 60 seconds.')); }
    }, 60000);
    let buffer = '';
    proc.stdout?.on('data', (data) => {
      buffer += data.toString();
      if (buffer.includes('Backend MCP Server ready')) { isReady = true; clearTimeout(timeout); resolve(); }
    });
    proc.on('error', (err) => { clearTimeout(timeout); reject(err); });
  });
}

/** Minimal OutputChannel stub for McpServerManager in tests. */
export function mockOutputChannel(): vscode.OutputChannel {
  return {
    name: 'MockChannel', append: vi.fn(), appendLine: vi.fn(), clear: vi.fn(),
    show: vi.fn(), hide: vi.fn(), dispose: vi.fn(), replace: vi.fn(),
  } as unknown as vscode.OutputChannel;
}