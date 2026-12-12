/**
 * code_search tool — Full-text search across indexed codebase using FTS5.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { QueryLayer } from '../query/query-layer.js';

/** Tool description: states the contract so callers do not expect text/usage search. */
export const CODE_SEARCH_DESCRIPTION =
  'Search DECLARED symbol names (functions/classes/interfaces) via FTS5. Does not search usages, imports or string literals - use grep for those.';

/** Message for an empty result: explains WHY and what to use instead (A5). */
export function emptySearchMessage(query: string): string {
  return `No results found for "${query}". NOTE: code_search matches DECLARED symbol names/signatures (functions, classes, interfaces), not call sites or free text; punctuation such as "(" is dropped and words are AND-ed. To find usages or literal text use grep "<q-core>" in the folder.`;
}

export function registerCodeSearch(server: McpServer, queryLayer: QueryLayer): void {
  server.tool(
    'code_search',
    CODE_SEARCH_DESCRIPTION,
    {
      query: z.string().describe('Search query (supports FTS5 syntax: AND, OR, NOT, prefix*)'),
      limit: z.number().optional().default(20).describe('Max results (default 20)'),
      __projectId: z.string().optional().describe('SA4E-41 tenant scope (injected)'),
    },
    async ({ query, limit, __projectId }) => {
      const results = await queryLayer.searchCode(__projectId, query, limit);
      const text = formatSearchResults(results, query);
      return { content: [{ type: 'text', text }] };
    }
  );
}

function formatSearchResults(results: any[], query: string): string {
  if (results.length === 0) {
    return emptySearchMessage(query);
  }

  const lines = [`Found ${results.length} results for "${query}":\n`];
  for (const r of results) {
    lines.push(`[${r.kind}] ${r.name}`);
    lines.push(`  File: ${r.filePath}:${r.startLine}`);
    if (r.signature) lines.push(`  Sig: ${r.signature.slice(0, 120)}`);
    if (r.docComment) lines.push(`  Doc: ${r.docComment.slice(0, 100)}`);
    lines.push('');
  }
  return lines.join('\n');
}
