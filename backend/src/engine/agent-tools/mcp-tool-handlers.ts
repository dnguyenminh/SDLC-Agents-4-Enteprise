/**
 * SA4E-420 — MCP handlers for the 4 core agent tools.
 *
 * Pre-DB validation order (DEFECT-01b):
 *   1. Check session_id / index_snapshot_id presence synchronously (no DB).
 *   2. Validate tool args (validateToolArgs + MAX_READ_LINES + Zod schema) BEFORE DB.
 *   3. Resolve & verify the pinned snapshot in DB (no branch-head fallback).
 *   4. Delegate to CoreAgentTools.
 */

import { z } from 'zod';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { ToolHandler, ToolResult as McpToolResult } from '../../types/tool.js';
import { PinValidationError, resolvePinnedContext } from '../api/pinned-snapshot-guard.js';
import { RepositoryMapService } from '../map/repo-map-service.js';
import type { SnapshotRetrievalService } from '../retrieval/snapshot-retrieval.js';
import { validateToolArgs } from '../security/tool-schemas.js';
import { MAX_READ_LINES, type CoreAgentTools } from './core-tools.js';
import type { SessionPin, ToolResult } from './tool-context.js';
import type { CoreAgentToolName } from './mcp-tool-definitions.js';
import { readOptionalAuditId, recordEngineToolAudit } from '../../server/routes/engine-audit-hook.js';

const PinArgs = z.object({ session_id: z.string().min(1), index_snapshot_id: z.string().min(1) });

const SearchArgs = PinArgs.extend({
  query: z.string().min(1),
  limit: z.number().optional(),
  offset: z.number().min(0).optional(),
  kind: z.string().optional(),
  path_filter: z.string().optional(),
});
const SkeletonArgs = PinArgs.extend({ file_path: z.string().min(1) });
const BlockArgs = PinArgs.extend({
  file_path: z.string().min(1),
  start_line: z.number(),
  end_line: z.number(),
});
const GraphArgs = PinArgs.extend({
  symbol_id: z.string().min(1),
  direction: z.enum(['CALLERS', 'CALLEES', 'IMPLEMENTATIONS']).default('CALLEES'),
});
const RepoMapArgs = PinArgs.extend({
  query: z.string().max(500).optional(),
  token_budget: z.number().int().min(100).max(8000).optional(),
  symbols_per_file: z.number().int().min(1).max(20).optional(),
});

const SCHEMAS: Record<CoreAgentToolName, z.ZodTypeAny> = {
  search_symbols: SearchArgs,
  get_file_skeleton: SkeletonArgs,
  read_code_block: BlockArgs,
  query_call_graph: GraphArgs,
};

type Runner = (tools: CoreAgentTools, pin: SessionPin, raw: Record<string, unknown>) => Promise<ToolResult<unknown>>;

/** Strategy map: tool name -> arg parsing + delegate call (OCP: add one entry per tool). */
const RUNNERS: Record<CoreAgentToolName, Runner> = {
  search_symbols: (t, pin, raw) => {
    const { query, offset, limit, kind, path_filter } = SearchArgs.parse(raw);
    return t.searchSymbols(pin, { query, limit, kind, path_filter }, offset ?? 0);
  },
  get_file_skeleton: (t, pin, raw) => t.getFileSkeleton(pin, SkeletonArgs.parse(raw).file_path),
  read_code_block: (t, pin, raw) => {
    const a = BlockArgs.parse(raw);
    return t.readCodeBlock(pin, a.file_path, a.start_line, a.end_line);
  },
  query_call_graph: (t, pin, raw) => {
    const a = GraphArgs.parse(raw);
    return t.queryCallGraph(pin, a.symbol_id, a.direction);
  },
};

/** Compact text for the model: DSL body + one metadata footer line. */
export function formatToolResult(r: ToolResult<unknown>): McpToolResult {
  const footer = `[RESULT_ID: ${r.resultId} | TRUNCATED: ${r.truncated}${r.nextPageCursor ? ` | NEXT: ${r.nextPageCursor}` : ''} | TOKENS: ${r.budgetUsedTokens}]`;
  return { content: [{ type: 'text', text: `${r.dsl}\n${footer}` }], isError: false };
}

/** Synchronous pin presence check (zero DB access). */
function assertPinFieldsPresent(raw: Record<string, unknown>): void {
  const sid = raw?.session_id;
  if (typeof sid !== 'string' || sid.trim() === '') throw new Error('SESSION_ID_REQUIRED: session_id is required');
  const snap = raw?.index_snapshot_id;
  if (typeof snap !== 'string' || snap.trim() === '') throw new Error('SNAPSHOT_ID_REQUIRED: index_snapshot_id is required');
}

/** Synchronous security + schema validation BEFORE any DB query. */
function assertToolArgsValid(name: CoreAgentToolName, raw: Record<string, unknown>): void {
  const v = validateToolArgs(name, raw);
  if (!v.valid) throw new Error(`INVALID_ARGS: ${v.errors.join('; ')}`);
  if (name === 'read_code_block') {
    const start = v.sanitized.start_line as number;
    const end = v.sanitized.end_line as number;
    if (end - start + 1 > MAX_READ_LINES) {
      throw new Error(`LINE_RANGE_EXCEEDED: ${end - start + 1} > ${MAX_READ_LINES} lines/turn — narrow the range`);
    }
  }
  SCHEMAS[name].parse(raw);
}

async function resolvePin(
  db: QueryDatabaseAdapter,
  retrieval: SnapshotRetrievalService,
  raw: Record<string, unknown>,
): Promise<SessionPin> {
  try {
    const ctx = await resolvePinnedContext(db, retrieval, raw);
    return { repository_id: ctx.repositoryId, commit_id: ctx.commitId, index_snapshot_id: ctx.indexSnapshotId };
  } catch (err) {
    // Surface the machine-readable code so the model/user can act on it.
    if (err instanceof PinValidationError) throw new Error(`${err.code}: ${err.message}`);
    throw err;
  }
}

function auditQueryFor(name: CoreAgentToolName, raw: Record<string, unknown>): string {
  if (name === 'search_symbols') return String(raw.query ?? '');
  if (name === 'query_call_graph') return `${String(raw.symbol_id ?? '')}:${String(raw.direction ?? 'CALLEES')}`;
  return String(raw.file_path ?? name);
}

async function handleRepoMap(
  db: QueryDatabaseAdapter, retrieval: SnapshotRetrievalService, raw: Record<string, unknown>,
): Promise<McpToolResult> {
  assertPinFieldsPresent(raw);
  const parsed = RepoMapArgs.parse(raw);
  const pin = await resolvePin(db, retrieval, raw);
  const res = await new RepositoryMapService(db).generate(pin.index_snapshot_id, {
    query: parsed.query,
    tokenBudget: parsed.token_budget,
    symbolsPerFile: parsed.symbols_per_file,
  });
  await recordEngineToolAudit(db, {
    sessionId: parsed.session_id, snapshotId: pin.index_snapshot_id, toolName: 'get_repo_map',
    runId: readOptionalAuditId(raw, 'run_id'), stepId: readOptionalAuditId(raw, 'step_id'),
    argsRef: raw, query: parsed.query ?? 'get_repo_map', evidenceIds: res.filesRanked.map((f) => f.path),
  });
  const footer = `[REPO_MAP | FILES: ${res.filesRanked.length} | TRUNCATED: ${res.truncated} | TOKENS: ${res.tokenEstimate}]`;
  return { content: [{ type: 'text', text: `${res.dsl}\n${footer}` }], isError: false };
}

/** Build one MCP handler per core tool + get_repo_map. Errors propagate to withErrorHandling. */
export function createCoreAgentToolHandlers(
  db: QueryDatabaseAdapter,
  retrieval: SnapshotRetrievalService,
  tools: CoreAgentTools,
): Map<string, ToolHandler> {
  const handlers = new Map<string, ToolHandler>();
  for (const [name, run] of Object.entries(RUNNERS) as Array<[CoreAgentToolName, Runner]>) {
    handlers.set(name, async (raw) => {
      assertPinFieldsPresent(raw);
      assertToolArgsValid(name, raw);
      const pin = await resolvePin(db, retrieval, raw);
      const result = await run(tools, pin, raw);
      await recordEngineToolAudit(db, {
        sessionId: String(raw.session_id), snapshotId: pin.index_snapshot_id, toolName: name,
        runId: readOptionalAuditId(raw, 'run_id'), stepId: readOptionalAuditId(raw, 'step_id'),
        argsRef: { ...raw, resultId: result.resultId }, query: auditQueryFor(name, raw), evidenceIds: result.evidenceIds,
      });
      return formatToolResult(result);
    });
  }
  handlers.set('get_repo_map', (raw) => handleRepoMap(db, retrieval, raw));
  return handlers;
}
