/**
 * Tool definitions for Pi Extensions MCP bridge
 * Defines schemas and metadata for tools exposed to Pi agent
 */
import { CORE_ENGINE_TOOLS, SMALL_TIER_CODE_INTEL_TOOLS, SMALL_TIER_CODE_INTEL_TOOL_SET } from '../tool-loadout';

export interface ToolDefinition {
  name: string;
  label: string;
  description: string;
  parameters: unknown;
}

export const TOOLS: ToolDefinition[] = [
  {
    name: 'jira_get_issue',
    label: 'Jira Get Issue',
    description: 'Fetch a Jira issue by key',
    parameters: {
      type: 'object',
      properties: { issue_key: { type: 'string', description: 'Jira issue key' } },
      required: ['issue_key'],
    },
  },
  {
    name: 'mem_search',
    label: 'Memory Search',
    description: 'Search knowledge base memory',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number' } },
      required: ['query'],
    },
  },
  {
    name: 'mem_generate',
    label: 'Memory Generate (RAG + CRAG)',
    description: 'Generate a cited answer from the knowledge base using hybrid retrieval, enough-context loop and CRAG. Read-only: never writes workspace files.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Question or knowledge/docs lookup' },
        options: { type: 'object', description: 'Optional loopRounds / maxTokens / stream / async settings' },
      },
      required: ['query'],
    },
  },
  {
    name: 'mem_ingest',
    label: 'Memory Ingest',
    description:
      'Ingest a SHORT inline note or lesson learned into memory (passes content through context). ' +
      'Do NOT use for workspace files or folders — for one file use execute_dynamic_tool(toolName: "mem_ingest_file", arguments: { file_path, type }) (zero-context); ' +
      'for an entire folder (e.g. "documents/") use kb_batch_index(action: "start", dir: "documents").',
    parameters: {
      type: 'object',
      properties: { content: { type: 'string' }, type: { type: 'string' }, tags: { type: 'string' } },
      required: ['content'],
    },
  },
  {
    name: 'code_search',
    label: 'Code Search',
    description: 'Search DECLARED symbol names (functions/classes/interfaces) via FTS5. Does not search usages, imports or string literals - use grep for those.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number' } },
      required: ['query'],
    },
  },
  {
    name: 'get_curated_context',
    label: 'Get Curated Context',
    description: 'Semantic curated context combining code symbols, knowledge base memory, and graph',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' }, max_tokens: { type: 'number' }, top_k: { type: 'number' } },
      required: ['query'],
    },
  },
  {
    name: 'find_tools',
    label: 'Find Tools',
    description: 'Discover available MCP tools by semantic query (dynamic chaining: pair with execute_dynamic_tool)',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Semantic search query for tools' },
        threshold: { type: 'number', description: 'Match threshold 0..1' },
        top_k: { type: 'number', description: 'Max results' },
        limit: { type: 'number', description: 'Max results (alias)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'execute_dynamic_tool',
    label: 'Execute Dynamic Tool',
    description: 'Execute dynamic tool via MCP wrapper',
    parameters: {
      type: 'object',
      properties: { tool_name: { type: 'string' }, arguments: { type: 'object' } },
      required: ['tool_name'],
    },
  },
];

export const MAX_STRING_PARAM_LENGTH = 4000;
/** Base64 file payload cap (~15 MB raw file) so backend RAG chunking receives full documents. */
export const MAX_BASE64_PARAM_LENGTH = 20 * 1024 * 1024;

/** Validate tool parameters against schema (hardened per SEC-324-03). */
export function validateParams(schema: any, params: Record<string, unknown>): { valid: boolean; error?: string } {
  try {
    if (typeof params !== "object" || params === null || Array.isArray(params)) {
      return { valid: false, error: "params must be an object" };
    }
    for (const field of schema.required || []) {
      if (!(field in params)) return { valid: false, error: `Missing required field: ${field}` };
    }
    for (const [key, value] of Object.entries(params)) {
      const cap = key === "content_base64" ? MAX_BASE64_PARAM_LENGTH : MAX_STRING_PARAM_LENGTH;
      if (typeof value === "string" && value.length > cap) {
        return { valid: false, error: `Field '${key}' exceeds ${cap} chars` };
      }
    }
    return { valid: true };
  } catch (err) {
    return { valid: false, error: (err as Error).message };
  }
}

export const DYNAMIC_TOOL_NAME = "execute_dynamic_tool";
export const FIND_TOOL_NAME = "find_tools";

/** True when the tool is part of the gated discovery pair. */
export function isDiscoveryTool(toolName: string): boolean {
  return toolName === FIND_TOOL_NAME || toolName === DYNAMIC_TOOL_NAME;
}

/** Concrete tools allowed on the Pi->MCP bridge path (includes SA4E-420 core engine tools). */
export const TOOL_ALLOWLIST: ReadonlySet<string> = new Set([
  "jira_get_issue",
  "mem_search",
  "mem_generate",
  "mem_ingest",
  "code_search",
  "get_curated_context",
  // SA4E-445 v2.11: read-only 3-tier module context pipeline (locate + graph + KB cards).
  "get_module_context",
  ...CORE_ENGINE_TOOLS,
]);

const CORE_ENGINE_TOOL_SET: ReadonlySet<string> = new Set(CORE_ENGINE_TOOLS);

/** True when the tool is one of the 5 pinned-snapshot core engine tools (SA4E-420). */
export function isCoreEngineTool(toolName: string): boolean {
  return CORE_ENGINE_TOOL_SET.has(toolName);
}

/** 16K small-tier code intelligence tools allowed across MCP bridge. */
export { SMALL_TIER_CODE_INTEL_TOOLS };

/**
 * True when tool belongs to small tier non-negotiable tools or discovery pair.
 * SA4E-445 v2.11: reads the canonical set (SMALL_TIER_CODE_INTEL_TOOL_SET) instead
 * of a duplicated literal list — a new small-tier tool must be registered in ONE
 * place (tool-loadout.ts), otherwise it is silently stripped on the 16K tier.
 */
export function isSmallTierBridgeTool(toolName: string): boolean {
  return isCoreEngineTool(toolName) || isDiscoveryTool(toolName) ||
    SMALL_TIER_CODE_INTEL_TOOL_SET.has(toolName);
}

/** True when the tool may be bridged without the dynamic-chaining opt-in. */
export function isAllowedBridgeTool(toolName: string): boolean {
  return TOOL_ALLOWLIST.has(toolName);
}

const AUTO_PINNED_SCHEMA_FIELDS = new Set(['session_id', 'index_snapshot_id', 'context_length']);

/** DEFECT-LIVE-05 (SA4E-420): clone schema without auto-injected pin fields. */
export function stripAutoPinnedSchemaFields(schema: Record<string, unknown>): Record<string, unknown> {
  const cloned: Record<string, unknown> = { ...schema };
  if (Array.isArray(schema.required)) {
    cloned.required = schema.required.filter((f) => typeof f !== 'string' || !AUTO_PINNED_SCHEMA_FIELDS.has(f));
  }
  if (schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)) {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(schema.properties as Record<string, unknown>)) {
      if (!AUTO_PINNED_SCHEMA_FIELDS.has(k)) props[k] = v;
    }
    cloned.properties = props;
  }
  return cloned;
}
