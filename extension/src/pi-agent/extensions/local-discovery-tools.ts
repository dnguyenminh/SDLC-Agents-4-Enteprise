/**
 * Local discoverable tools registry — allows extension-owned custom tools
 * (e.g. `kb_batch_index`, `audit_loc`) to appear in `find_tools` results and
 * execute cleanly via `execute_dynamic_tool`.
 */

import { getLocalToolDefinitions } from '../../backend-local-tools';

export interface LocalDiscoverableTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly execute: (id: string, params: Record<string, unknown>) => Promise<unknown>;
}

const registry = new Map<string, LocalDiscoverableTool>();

/** Registers (or replaces) a local extension tool for `find_tools` discovery. */
export function registerLocalDiscoverableTool(tool: LocalDiscoverableTool): void {
  registry.set(tool.name, tool);
}

/** Gets a registered local tool by exact name. */
export function getLocalDiscoverableTool(name: string): LocalDiscoverableTool | undefined {
  return registry.get(name);
}

/** Lists names of all registered extension-owned discoverable tools. */
export function listLocalDiscoverableToolNames(): string[] {
  return [...registry.keys()].sort();
}

const META_TOOLS = new Set(['find_tools', 'execute_dynamic_tool']);

/** Summarizes a list of tool names into sorted prefix groups (e.g. `jira (12), mem (5)`). */
export function summarizeToolCatalog(toolNames: readonly string[]): string {
  const counts = new Map<string, number>();
  const unique = new Set<string>();
  for (const raw of toolNames) {
    const name = raw.trim();
    if (!name || META_TOOLS.has(name) || unique.has(name)) continue;
    unique.add(name);
    const prefix = name.includes('_') ? name.split('_')[0] : name;
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([group, count]) => (count > 1 ? `${group} (${count})` : group))
    .join(', ');
}

/** Collects all extension-owned tool names from both local registries safely. */
function collectExtensionToolNames(): string[] {
  return collectSearchableExtensionTools().map((t) => t.name);
}

/** Builds a dynamic `find_tools` description summarizing actual extension and backend tool catalogs. */
export function buildFindToolsDescription(
  baseDescription?: string,
  backendToolNames?: readonly string[],
): string {
  const base = (baseDescription && baseDescription.trim())
    || 'Discover available MCP and extension tools by semantic query (pair with execute_dynamic_tool).';
  const parts = [base];
  const extSummary = summarizeToolCatalog(collectExtensionToolNames());
  if (extSummary) parts.push(`Extension tool groups: ${extSummary}.`);
  const backendSummary = backendToolNames ? summarizeToolCatalog(backendToolNames) : '';
  if (backendSummary) parts.push(`Backend tool groups: ${backendSummary}.`);
  parts.push(
    'Call find_tools directly (never inside execute_dynamic_tool) to get the exact tool name and schema, then invoke it via execute_dynamic_tool.',
  );
  return parts.join(' ');
}

/** Collects all searchable extension-owned tools (local discovery + backend-local-tools, including hidden:true tools meant for find_tools). */
function collectSearchableExtensionTools(): Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> {
  const byName = new Map<string, { name: string; description: string; inputSchema: Record<string, unknown> }>();
  for (const tool of registry.values()) {
    byName.set(tool.name, { name: tool.name, description: tool.description, inputSchema: tool.inputSchema });
  }
  try {
    for (const def of getLocalToolDefinitions()) {
      if (!def?.name || byName.has(def.name)) continue;
      byName.set(def.name, {
        name: def.name,
        description: def.description ?? '',
        inputSchema: def.inputSchema ?? { type: 'object', properties: {} },
      });
    }
  } catch (err) {
    console.warn('[local-discovery-tools] getLocalToolDefinitions failed:', (err as Error)?.message ?? err);
  }
  return [...byName.values()];
}

/** Generic verbs/nouns excluded from fuzzy local tool matching so unrelated tools never crowd out backend results. */
export const DISCOVERY_STOPWORDS = new Set([
  'the', 'and', 'for', 'from', 'with', 'into', 'find', 'run', 'use', 'can', 'this', 'that',
  'in', 'to', 'of', 'on', 'by', 'is', 'at', 'or', 'as', 'an', 'be',
  'file', 'files', 'document', 'documents', 'list', 'read', 'write', 'search', 'check', 'show',
  'view', 'directory', 'folder', 'path', 'markdown', 'status', 'content', 'contents', 'data', 'info',
  'item', 'items',
]);

const QUERY_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  ticket: ['issue'],
  bug: ['issue'],
  story: ['issue'],
  epic: ['issue'],
};
const READ_INTENT_WORDS = new Set(['read', 'get', 'fetch', 'show', 'view', 'details', 'info', 'lookup', 'inspect', 'status']);
const READ_TOOL_SEGMENT_RE = /(?:^|_)(?:get|read|fetch|list|search|find|lookup)(?:_|$)/;

/** Returns ranked local tools matching a `find_tools` query, capped to `limit`. */
export function searchLocalDiscoverableTools(query: string, limit = 5): Array<{
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  source: 'extension-local';
}> {
  const rawTokens = query.toLowerCase().split(/[^a-z0-9_]+/).filter((t) => t.length >= 2);
  const hasReadIntent = rawTokens.some((t) => READ_INTENT_WORDS.has(t));
  const tokens = new Set<string>(rawTokens);
  for (const tok of rawTokens) {
    const syns = QUERY_SYNONYMS[tok];
    if (syns) for (const s of syns) tokens.add(s);
  }
  const normQuery = query.trim().toLowerCase();
  const scored: Array<{ score: number; tool: { name: string; description: string; inputSchema: Record<string, unknown> } }> = [];
  for (const tool of collectSearchableExtensionTools()) {
    if (tokens.size === 0) continue;
    const nameLower = tool.name.toLowerCase();
    const nameSegments = new Set(nameLower.split('_').filter(Boolean));
    const descLower = tool.description.toLowerCase();
    let score = 0;
    if (normQuery && nameLower === normQuery) score += 10;
    for (const tok of tokens) {
      if (DISCOVERY_STOPWORDS.has(tok)) continue;
      if (nameSegments.has(tok)) score += 4;
      else if (nameLower.includes(tok)) score += 3;
      else if (descLower.includes(tok)) score += 1;
    }
    if (score >= 3 && hasReadIntent && READ_TOOL_SEGMENT_RE.test(nameLower)) score += 2;
    if (score >= 3) scored.push({ score, tool });
  }
  scored.sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
  const safeLimit = Math.max(1, Math.min(limit || 5, 20));
  return scored.slice(0, safeLimit).map(({ tool }) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    source: 'extension-local' as const,
  }));
}

/** Merges ranked local tool entries into a `find_tools` result (flat `{ tools }` or MCP `{ content: [{ text }] }` envelope). */
export function mergeLocalToolsIntoFindResult(query: string, rawResult: unknown, limit = 5): unknown {
  const locals = searchLocalDiscoverableTools(query, limit);
  if (locals.length === 0) return rawResult;
  const safeLimit = Math.max(1, Math.min(limit || 5, 20));
  const mergeIntoToolsObj = (obj: Record<string, unknown>): Record<string, unknown> | null => {
    if (!Array.isArray(obj.tools)) return null;
    // Put ranked local matches FIRST and deduplicate backend/appended copies so a
    // local tool appended at the tail (e.g. by WrapperServer) is never sliced off.
    const localNames = new Set(locals.map((l) => l.name));
    const rest = obj.tools.filter((t) => !localNames.has(String((t as { name?: unknown })?.name ?? '')));
    return { ...obj, tools: [...locals, ...rest].slice(0, safeLimit) };
  };
  const wasString = typeof rawResult === 'string';
  let parsed: unknown = rawResult;
  if (wasString) {
    try { parsed = JSON.parse(rawResult as string); } catch { return rawResult; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return rawResult;
  const obj = parsed as Record<string, unknown>;
  const direct = mergeIntoToolsObj(obj);
  if (direct) return wasString ? JSON.stringify(direct) : direct;
  // Real MCP tool response envelope: { content: [{ type: 'text', text: '{"tools":[...]}' }] }
  if (Array.isArray(obj.content) && obj.content.length > 0) {
    const first = obj.content[0] as { type?: unknown; text?: unknown };
    if (first && typeof first.text === 'string') {
      try {
        const inner = JSON.parse(first.text) as Record<string, unknown>;
        const mergedInner = inner && typeof inner === 'object' ? mergeIntoToolsObj(inner) : null;
        if (mergedInner) {
          const next = {
            ...obj,
            content: [{ ...first, text: JSON.stringify(mergedInner) }, ...obj.content.slice(1)],
          };
          return wasString ? JSON.stringify(next) : next;
        }
      } catch {
        // Inner text is not JSON — leave untouched.
      }
    }
  }
  return rawResult;
}
