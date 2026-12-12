/**
 * code_file_meta — SA4E-445 thin MCP tool.
 *
 * Returns the LATEST indexed content_hash + line_count for a file, from the
 * legacy `files` index (keyed by project + relative_path). The CLIENT-side
 * `read_code_block` compares this hash against the live file's sha256 and
 * triggers a re-index when they differ (index-freshness guardrail).
 *
 * THIN by design (BR-11): single indexed lookup, compact JSON envelope —
 * metadata only, NEVER the file body. Mirrors code-locate.ts / code-extract.ts.
 *
 * SA4E-445 NEW-15: the tenant scope is FAIL-CLOSED exactly like the sibling
 * `code-locate.ts` — without a project id the WHERE clause short-circuits to
 * `1=0` (no rows) instead of binding an empty project id, so a forgotten scope
 * can never read another tenant's index.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { buildCodeScopeFilter } from '../query/code-intel-isolation.js';

export const CODE_FILE_META_TOOL_DEFINITION = {
  name: 'code_file_meta',
  description:
    'Return the latest indexed content_hash + line_count for a workspace-relative file ' +
    '(metadata only, no body). Used by read_code_block to detect a stale index.',
  inputSchema: {
    type: 'object',
    properties: {
      file_path: { type: 'string', description: 'Workspace-relative file path' },
      __projectId: { type: 'string', description: 'SA4E-41 tenant scope (injected)' },
    },
    required: ['file_path'],
  },
} as const;

export interface FileMetaResult {
  found: boolean;
  content_hash: string | null;
  line_count: number | null;
}

/** Normalise a client path to the index's forward-slash relative form. */
export function normalizeRelativePath(raw: unknown): string {
  return String(raw ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Thin handler — JSON envelope { found, content_hash, line_count }. */
export async function handleCodeFileMeta(
  args: Record<string, unknown>,
  adapter: DatabaseAdapter,
  projectId?: string
): Promise<string> {
  const filePath = normalizeRelativePath(args.file_path);
  if (!filePath) {
    return JSON.stringify({ found: false, content_hash: null, line_count: null, error: 'file_path is required' });
  }
  // NEW-15: the shared fail-closed scope filter (no project id ⇒ `1=0`).
  const scope = buildCodeScopeFilter(projectId, 'files');
  const row = await adapter.getAsync<{ content_hash: string; line_count: number | null }>(
    `SELECT content_hash, line_count FROM files WHERE ${scope.clause} AND relative_path = ?`,
    [...scope.params, filePath]
  );
  const result: FileMetaResult = row
    ? { found: true, content_hash: row.content_hash, line_count: row.line_count }
    : { found: false, content_hash: null, line_count: null };
  return JSON.stringify(result);
}

/** MCP-SDK registration twin (same shape as code-symbols.ts registerCodeSymbols). */
export function registerCodeFileMeta(server: McpServer, adapter: DatabaseAdapter): void {
  server.tool(
    'code_file_meta',
    'Return the latest indexed content_hash + line_count for a file (metadata only). Used by read_code_block to detect a stale index.',
    {
      file_path: z.string().min(1).describe('Workspace-relative file path'),
      __projectId: z.string().optional().describe('SA4E-41 tenant scope (injected)'),
    },
    async ({ file_path, __projectId }) => ({
      content: [{ type: 'text', text: await handleCodeFileMeta({ file_path }, adapter, __projectId) }],
    })
  );
}