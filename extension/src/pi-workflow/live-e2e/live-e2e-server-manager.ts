/**
 * SA4E-445 — the REAL MCP server manager of the live E2E.
 *
 * WHY a custom manager: the production `RemoteBackendClient` talks to the REST
 * backend + a local wrapper server; the live E2E must talk to the REAL
 * code-intel MCP over JSON-RPC HTTP — no stub, no mock, no in-process double.
 *
 * The `McpBridge` dials `http://127.0.0.1:<port>/mcp` for `tools/list`, so the
 * URL MUST carry an explicit port (the preflight enforces the same rule).
 */
import * as vscode from 'vscode';
import type { IServerManager, ServerStatus } from '../../types/server-types';

/** The options of the live MCP manager. */
export interface LiveMcpOptions {
  /** The full MCP URL (e.g. `http://127.0.0.1:9183/mcp`). */
  url: string;
  /** The per-tool timeout (the KB tools can be slow). */
  timeoutMs?: number;
}

/** The port of an MCP URL (throws when the URL has no explicit port). */
export function portOf(url: string): number {
  const m = /:(\d+)\//.exec(url);
  if (!m) throw new Error(`MCP URL '${url}' has NO explicit port (the bridge dials 127.0.0.1:<port>/mcp)`);
  return Number(m[1]);
}

/** The JSON-RPC response of one `tools/call`. */
interface McpCallResponse {
  result?: unknown;
  error?: { code?: number; message?: string };
}

/** The REAL MCP server, reached over JSON-RPC HTTP. */
export class LiveMcpServerManager implements IServerManager {
  readonly status: ServerStatus = 'running';
  readonly pid: number | null = null;
  readonly port: number;
  readonly onStatusChange: vscode.Event<ServerStatus>;
  private readonly url: string;
  private readonly timeoutMs: number;

  constructor(opts: LiveMcpOptions) {
    this.url = opts.url;
    this.port = portOf(opts.url);
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.onStatusChange = new vscode.EventEmitter<ServerStatus>().event;
  }

  async spawn(): Promise<void> { /* the server is already running (external process) */ }
  async kill(): Promise<void> { /* never kill the user's MCP server */ }
  async restart(): Promise<void> { /* never restart the user's MCP server */ }
  async reconnect(): Promise<void> { /* the URL never changes during a run */ }

  /** Call ONE real MCP tool (the production envelope is preserved verbatim). */
  async invokeTool(name: string, args: Record<string, unknown>): Promise<string> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name, arguments: args },
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`MCP tools/call '${name}' → HTTP ${res.status}`);
    const data = await res.json() as McpCallResponse;
    if (data.error) throw new Error(`MCP tool '${name}' failed: ${data.error.message ?? 'unknown error'}`);
    return JSON.stringify(data.result ?? {});
  }
}
