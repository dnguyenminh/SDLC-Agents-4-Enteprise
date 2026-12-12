/**
 * McpConfigService-types — the public types of the MCP config service.
 * Extracted from ./McpConfigService.ts so that module stays within the repo
 * line limit (<= 200 lines/file). The types are re-exported by McpConfigService
 * so the existing import paths stay unchanged.
 */

/** One persisted child MCP server configuration. */
export interface ServerConfig {
  name?: string;
  url?: string;
  type?: string;
  transportType?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  disabled?: boolean;
  autoApprove?: string[];
}

/** The summary shape returned by the list endpoint. */
export interface ServerInfo {
  name: string;
  status: 'connected' | 'disconnected' | 'disabled';
  tools: number;
  transport: string;
  url?: string;
  command?: string;
}

/** One rejected configuration entry. */
export interface ValidationError {
  field: string;
  message: string;
}

/** The persisted orchestration.json document. */
export interface OrchestrationConfig {
  mcpServers: Record<string, ServerConfig>;
}
