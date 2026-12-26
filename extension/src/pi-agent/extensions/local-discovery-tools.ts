/**
 * Local discoverable tools registry — allows extension-owned custom tools
 * (e.g. `kb_batch_index`, `audit_loc`) to appear in `find_tools` results and
 * execute cleanly via `execute_dynamic_tool`.
 */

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

/** Returns local tools matching a `find_tools` query (case-insensitive substring/token match). */
export function searchLocalDiscoverableTools(query: string): Array<{
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  source: 'extension-local';
}> {
  const tokens = query.toLowerCase().split(/[^a-z0-9_]+/).filter(Boolean);
  const out: Array<{ name: string; description: string; inputSchema: Record<string, unknown>; source: 'extension-local' }> = [];
  for (const tool of registry.values()) {
    const haystack = `${tool.name} ${tool.description}`.toLowerCase();
    if (tokens.length === 0 || tokens.some((t) => haystack.includes(t))) {
      out.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, source: 'extension-local' });
    }
  }
  return out;
}

/** Merges matching local tool entries into a `find_tools` result (object or JSON string). */
export function mergeLocalToolsIntoFindResult(query: string, rawResult: unknown): unknown {
  const locals = searchLocalDiscoverableTools(query);
  if (locals.length === 0) return rawResult;
  const wasString = typeof rawResult === 'string';
  let parsed: unknown = rawResult;
  if (wasString) {
    try { parsed = JSON.parse(rawResult as string); } catch { return rawResult; }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.tools)) {
      const seen = new Set(obj.tools.map((t) => String((t as { name?: unknown })?.name ?? '')));
      const merged = { ...obj, tools: [...locals.filter((l) => !seen.has(l.name)), ...obj.tools] };
      return wasString ? JSON.stringify(merged) : merged;
    }
  }
  return rawResult;
}
