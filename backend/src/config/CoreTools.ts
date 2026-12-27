/**
 * CoreTools — CORE allowlist + resolver for Tool Visibility Tiers (SA4E-18).
 * Single source of truth for which tools appear in tools/list (BR-06).
 */

import type { Logger } from 'pino';

/** Meta-tools that MUST always be visible regardless of config (BR-03). */
export const META_TOOLS: readonly string[] = [
  'find_tools', 'execute_dynamic_tool', 'orchestration_status',
] as const;

/** Central CORE allowlist — edit ONLY here to change ListTools visibility (BR-06). */
export const CORE_TOOLS: readonly string[] = [
  'mem_search', 'mem_ingest', 'mem_ingest_file',
  'code_search', 'get_curated_context',
  // SA4E-420 / SA4E-418: core agent tools + repo map (pinned-snapshot retrieval)
  // SA4E-445: read_code_block is CLIENT-side (extension), not a backend MCP tool.
  'search_symbols', 'get_file_skeleton', 'query_call_graph', 'get_repo_map',
  // SA4E-445 v2.11: 3-tier module context pipeline (locate + graph + KB cards).
  // Without this entry the tool is registered but invisible in tools/list
  // (BR-06) — the model can never call it.
  'get_module_context',
  // SA4E-462: KB RAG generation (grounded answer + citations + refusal path).
  'mem_generate',
  'find_tools', 'execute_dynamic_tool', 'orchestration_status',
  'drawio_export_png', 'drawio_auto_layout',
  'pega_get_rule', 'pega_get_session_context',
  'pega_query_rule', 'pega_list_rules', 'pega_save_rule',
  'pega_checkout_rule', 'pega_run_tests', 'pega_get_class_metadata',
  'pega_create_branch', 'pega_index_workspace',
] as const;

/**
 * Normalize allowlist: drop invalid (BR-05), de-dup (BR-08),
 * always include META_TOOLS (BR-03). Never throws (BR-04).
 */
export function resolveCoreToolNames(logger?: Logger): Set<string> {
  const src = Array.isArray(CORE_TOOLS) ? CORE_TOOLS : [];
  const valid = src.filter(n => {
    const ok = typeof n === 'string' && n.trim().length > 0;
    if (!ok) logger?.warn({ entry: n }, 'CORE_TOOLS: ignoring invalid entry (BR-05)');
    return ok;
  });
  return new Set<string>([...valid, ...META_TOOLS]);
}
