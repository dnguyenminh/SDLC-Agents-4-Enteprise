/**
 * SA4E-445 Wave 3 — CANONICAL runtime endpoints, timeouts and workspace paths.
 *
 * Replaces scattered hardcoded localhost URLs/ports, per-file timeout literals
 * and raw `.code-intel` / `.pi` path segments with ONE portable source of
 * truth. Consumers import these constants; tests assert no drift.
 */
import * as path from 'node:path';

/** Canonical local endpoints (all run on loopback by design). */
export const LOCAL_ENDPOINTS = Object.freeze({
  backend: 'http://127.0.0.1:48721',
  ollama: 'http://localhost:11434',
  lmStudio: 'http://localhost:1234/v1',
  llamacpp: 'http://localhost:8080/v1',
  vllm: 'http://localhost:8000/v1',
  kiroGateway: 'http://127.0.0.1:8990/anthropic',
  pega: 'http://localhost:8080/prweb',
  devServer: 'http://localhost:5173',
});

/** Loopback base URL of a local port (e.g. 48721 ⇒ http://127.0.0.1:48721). */
export function localBaseUrlOf(port: number | string): string {
  return `http://127.0.0.1:${port}`;
}

/** Loopback MCP HTTP URL of a local port (e.g. 9181 ⇒ http://127.0.0.1:9181/mcp). */
export function mcpUrlOf(port: number | string): string {
  return `${localBaseUrlOf(port)}/mcp`;
}

/** Canonical harness timeouts (ms). */
export const HARNESS_TIMEOUTS_MS = Object.freeze({
  /** Raised from 15s: busy local LM Studio caused `LLM_COMPACTED: 0` heuristic fallback. */
  thinkingCapCompact: 30_000,
  healthCheck: 5_000,
  llmQuick: 3_000,
  llmStandard: 15_000,
  llmLong: 30_000,
  conversion: 30_000,
});

/** Canonical workspace directory names under `<workspaceRoot>`. */
export const WORKSPACE_DIRS = Object.freeze({
  codeIntel: '.code-intel',
  pi: '.code-intel',
  sessions: '.code-intel/sessions',
  cache: '.code-intel/cache',
  economizer: '.code-intel/economizer',
  /** SA4E-445: durable background job records (`<jobId>.json`, atomic writes). */
  jobs: '.code-intel/jobs',
});

/** Join a workspace root with canonical workspace sub-paths (OS separator safe). */
export function workspacePath(root: string, ...parts: string[]): string {
  return path.join(root, ...parts);
}
