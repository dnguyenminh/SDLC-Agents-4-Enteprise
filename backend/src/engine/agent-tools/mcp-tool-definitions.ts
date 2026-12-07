/**
 * SA4E-420 — MCP tool definitions for the 4 core agent tools.
 * Derived from CORE_TOOL_SCHEMAS (SA4E-417) so the schema stays single-source;
 * only the session-pin properties and tool-specific extras are added here.
 */

import { CORE_TOOL_SCHEMAS, type ArgFieldSpec } from '../security/tool-schemas.js';
import type { ToolDefinition } from '../../types/tool.js';

/** Names of the core agent tools (order = 16K Doc §7).
 *  SA4E-445: `read_code_block` is CLIENT-side only — the body is read from the
 *  live workspace file by the extension, not the backend (which stores no body). */
export const CORE_AGENT_TOOL_NAMES = [
  'search_symbols',
  'get_file_skeleton',
  'query_call_graph',
] as const;

export type CoreAgentToolName = (typeof CORE_AGENT_TOOL_NAMES)[number];

/** Session pin properties — every call is bound to its pinned snapshot. */
const PIN_PROPERTIES: Record<string, unknown> = {
  session_id: { type: 'string', description: 'Chat session id (owns the pin)' },
  index_snapshot_id: { type: 'string', description: 'Snapshot pinned at session start' },
};

/** Properties supported by the tool method but absent from the 417 schema. */
const EXTRA_PROPERTIES: Partial<Record<CoreAgentToolName, Record<string, unknown>>> = {
  search_symbols: { offset: { type: 'number', description: 'Pagination offset (from nextPageCursor)' } },
  query_call_graph: {
    direction: { type: 'string', enum: ['CALLERS', 'CALLEES', 'IMPLEMENTATIONS'], description: 'Default CALLEES' },
  },
};

function fieldProperty(f: ArgFieldSpec): Record<string, unknown> {
  const prop: Record<string, unknown> = { type: f.type };
  if (f.maxLength !== undefined) prop.maxLength = f.maxLength;
  if (f.min !== undefined) prop.minimum = f.min;
  if (f.max !== undefined) prop.maximum = f.max;
  return prop;
}

function buildDefinition(name: CoreAgentToolName): ToolDefinition {
  const schema = CORE_TOOL_SCHEMAS[name];
  const properties: Record<string, unknown> = { ...PIN_PROPERTIES, ...EXTRA_PROPERTIES[name] };
  for (const f of schema.fields) properties[f.name] = fieldProperty(f);
  const required = ['session_id', 'index_snapshot_id', ...schema.fields.filter((f) => f.required).map((f) => f.name)];
  return {
    name,
    description: schema.description,
    inputSchema: { type: 'object', properties, required },
    category: 'code',
  };
}

/** SA4E-418 — Pinned-snapshot ranked repository map tool (kept separate from 4-tool CORE_TOOL_SCHEMAS budget). */
export const REPO_MAP_TOOL_DEFINITION: ToolDefinition = {
  name: 'get_repo_map',
  description: 'PageRank-ranked compact DSL repository map for the pinned snapshot.',
  inputSchema: {
    type: 'object',
    properties: {
      ...PIN_PROPERTIES,
      query: { type: 'string', maxLength: 500, description: 'Optional focus query to bias PageRank personalization' },
      token_budget: { type: 'number', minimum: 100, maximum: 8000, description: 'Max DSL tokens (default 1500)' },
      symbols_per_file: { type: 'number', minimum: 1, maximum: 20, description: 'Top symbols rendered per file (default 3)' },
    },
    required: ['session_id', 'index_snapshot_id'],
  },
  category: 'code',
};

export const CORE_AGENT_TOOL_DEFINITIONS: ToolDefinition[] = [
  ...CORE_AGENT_TOOL_NAMES.map(buildDefinition),
  REPO_MAP_TOOL_DEFINITION,
];
