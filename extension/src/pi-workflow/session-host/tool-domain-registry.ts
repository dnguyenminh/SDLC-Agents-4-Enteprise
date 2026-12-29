/**
 * Tool Domain Registry — metadata-driven classification of tools into semantic
 * domains. Replaces hardcoded blocklists (`KB_OPS_EXCLUDED_EXACT`, `peer_*`).
 */

/** Semantic tool domains supported by the loadout router. */
export type ToolDomain = 'kb' | 'code' | 'shell' | 'peer' | 'discovery' | 'general';

/** Non-general domains eligible for semantic prototype scoring. */
export type ScorableDomain = Exclude<ToolDomain, 'general'>;

/** Minimal tool metadata used to build live domain prototypes. */
export interface ToolDescription {
  name: string;
  description?: string;
}

/** Static registry mapping known tool names to their owning domain. */
export const TOOL_DOMAIN_REGISTRY: Readonly<Record<string, ToolDomain>> = Object.freeze({
  kb_batch_index: 'kb',
  mem_search: 'kb',
  mem_ingest: 'kb',
  mem_ingest_file: 'kb',
  mem_get: 'kb',
  mem_delete: 'kb',
  mem_list: 'kb',
  kb_search: 'kb',
  kb_ingest: 'kb',
  kb_status: 'kb',

  code_search: 'code',
  get_curated_context: 'code',
  read: 'code',
  read_code_block: 'code',
  read_method: 'code',
  write: 'code',
  edit: 'code',
  grep: 'code',
  find: 'code',
  ls: 'code',
  get_workspace_info: 'code',
  get_file_skeleton: 'code',
  get_module_context: 'code',
  get_repo_map: 'code',
  query_call_graph: 'code',
  search_symbols: 'code',
  audit_loc: 'code',

  sandbox_exec: 'shell',
  bash: 'shell',
  powershell: 'shell',
  exec: 'shell',
  terminal: 'shell',

  peer_spawn_tab: 'peer',
  peer_spawn_worker: 'peer',
  peer_send_message: 'peer',
  peer_list: 'peer',
  peer_status: 'peer',
  peer_close: 'peer',
  submit_finding: 'peer',
  worker_findings_recall: 'peer',

  find_tools: 'discovery',
  execute_dynamic_tool: 'discovery',
  toggle_tool: 'discovery',
});

/** Ordered list of scorable domains. */
export const SCORABLE_DOMAINS: readonly ScorableDomain[] = Object.freeze([
  'kb',
  'code',
  'shell',
  'peer',
  'discovery',
]);

/**
 * Concise bilingual seed descriptions representing the tools themselves.
 * Used as fallback prototypes when callers do not supply live MCP metadata.
 */
export const TOOL_DOMAIN_SEED_DESCRIPTIONS: Readonly<Record<ScorableDomain, string>> = Object.freeze({
  kb: 'knowledge base kb ingest index batch_index search memory notes documents docs pdf markdown folder kho tri thuc tai lieu chi muc day nap',
  code: 'source code compile refactor edit file write read grep find controller auth service bug test api ma nguon sua loi doc ghi tep',
  shell: 'shell terminal command execute bash powershell sandbox_exec script run process build cli lenh',
  peer: 'peer agent subagent worker spawn delegate tab message coordinator finding recall phoi hop team dieu phoi giao viec cong tac pipeline workflow',
  discovery: 'find_tools execute_dynamic_tool discover dynamic mcp tool schema catalog tim cong cu',
});

/** Resolve the owning domain for a tool name (`'general'` when unknown). */
export function getToolDomain(toolName: string): ToolDomain {
  if (!toolName) return 'general';
  const mapped = TOOL_DOMAIN_REGISTRY[toolName];
  if (mapped) return mapped;
  if (toolName.startsWith('peer_')) return 'peer';
  return 'general';
}

/**
 * Derive the allowed tool list for a selected domain using registry metadata.
 * Always keeps discovery tools, plus `ls` when operating in the `kb` domain.
 */
export function deriveAllowlistForDomain(tools: readonly string[], domain: ToolDomain): string[] {
  // 'discovery' (find_tools / execute_dynamic_tool) is a cross-cutting meta-capability,
  // never an exclusive domain that strips concrete workspace/MCP tools on <=32K windows.
  if (domain === 'general' || domain === 'discovery') return [...tools];
  return tools.filter((tool) => {
    const owned = getToolDomain(tool);
    return owned === domain || owned === 'discovery'
      || ((domain === 'kb' || domain === 'shell' || domain === 'peer') && tool === 'ls')
      || ((domain === 'shell' || domain === 'peer') && tool === 'read')
      || (domain === 'peer' && (tool === 'mem_search' || tool === 'grep' || tool === 'find'));
  });
}

/**
 * Build prototype text per scorable domain from tool names (`_` -> space)
 * and descriptions, seeded with `TOOL_DOMAIN_SEED_DESCRIPTIONS`.
 */
export function buildDomainPrototypes(
  toolDescriptions?: readonly ToolDescription[],
): Record<ScorableDomain, string> {
  const parts: Record<ScorableDomain, string[]> = {
    kb: [TOOL_DOMAIN_SEED_DESCRIPTIONS.kb],
    code: [TOOL_DOMAIN_SEED_DESCRIPTIONS.code],
    shell: [TOOL_DOMAIN_SEED_DESCRIPTIONS.shell],
    peer: [TOOL_DOMAIN_SEED_DESCRIPTIONS.peer],
    discovery: [TOOL_DOMAIN_SEED_DESCRIPTIONS.discovery],
  };

  if (toolDescriptions) {
    for (const item of toolDescriptions) {
      if (!item?.name) continue;
      const domain = getToolDomain(item.name);
      // Skip 'discovery' meta-tools too: find_tools summarizes every extension/backend
      // tool group, so appending its description into parts.discovery poisons TF-IDF routing.
      if (domain === 'general' || domain === 'discovery') continue;
      const normalizedName = item.name.replace(/_/g, ' ');
      parts[domain].push(item.description ? `${normalizedName} ${item.description}` : normalizedName);
    }
  }

  return {
    kb: parts.kb.join(' '),
    code: parts.code.join(' '),
    shell: parts.shell.join(' '),
    peer: parts.peer.join(' '),
    discovery: parts.discovery.join(' '),
  };
}
