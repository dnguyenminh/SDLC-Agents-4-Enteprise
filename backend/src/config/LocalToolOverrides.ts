/**
 * LOCAL_TOOL_OVERRIDES — tool names owned by local backend modules.
 *
 * A child MCP server that also publishes one of these names must NOT shadow the
 * local handler (ProxiedToolRegistry reserved-name rule, SA4E-218). The local
 * handler stays authoritative and may delegate to the child implementation via
 * McpClientManager.executeShadowedTool().
 *
 * Kept in config (not derived from a live module scan) so reservation is
 * deterministic: ModuleRegistry.initializeAll() runs modules in parallel, so
 * `getToolHandlers()` is not guaranteed to be complete when the orchestration
 * module starts connecting child servers.
 */

/** Locally-owned tool names that must always win over child-server tools. */
export const LOCAL_TOOL_OVERRIDES: readonly string[] = ['export_docx'] as const;
