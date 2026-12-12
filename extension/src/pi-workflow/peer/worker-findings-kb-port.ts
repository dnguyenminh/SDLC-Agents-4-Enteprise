/**
 * SA4E-445 — KB port for worker findings.
 *
 * The peer layer has no MCP bridge of its own; the PiWorkflowAdapter
 * registers its McpBridge here at construction so ingest/recall/purge all
 * reach the SAME backend KB (single source of truth).
 */

/** Minimal MCP tool caller (McpBridge satisfies it). */
export interface WorkerFindingsKbPort {
  callTool(name: string, args: Record<string, unknown>): Promise<string>;
}

let currentPort: WorkerFindingsKbPort | undefined;

/**
 * Register the KB port (adapter construction) or clear it (undefined).
 * @param port - MCP caller bound to the backend KB
 */
export function setWorkerFindingsKb(port: WorkerFindingsKbPort | undefined): void {
  currentPort = port;
}

/**
 * Current KB port.
 * @throws Error when no adapter registered one (KB unavailable)
 */
export function requireWorkerFindingsKb(): WorkerFindingsKbPort {
  if (!currentPort) throw new Error('Worker findings KB is not available (no MCP bridge registered).');
  return currentPort;
}

/**
 * Current KB port or undefined (fail-open callers — the task brief must never
 * break a spawn when the backend is down).
 */
export function tryWorkerFindingsKb(): WorkerFindingsKbPort | undefined {
  return currentPort;
}
