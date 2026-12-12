/**
 * SA4E-411 — Live HTTP routes for 16K Engine v6 endpoints:
 *  - SA4E-426 Pinned-snapshot guarded endpoints: /search, /skeleton, /call-graph, /repo-map
 *    (SA4E-445: read_code_block is CLIENT-side — the body is read from the live
 *    workspace file by the extension, not the backend.)
 *  - SA4E-416 Non-fatal tool execution + retrieval evidence audit hooks
 *  - SA4E-425 Durable SSE replay + persistent live push stream: GET /runs/:runId/events
 * Mounted behind jwtAuthStrict in HttpRouteRegistrar (SEC-12).
 */

import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type { Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../../admin/db/core.js';
import { getEngineWorkspacePath } from '../../config/index.js';
import { SnapshotRetrievalService } from '../../engine/retrieval/snapshot-retrieval.js';
import { CoreAgentTools } from '../../engine/agent-tools/core-tools.js';
import type { GraphDirection } from '../../engine/agent-tools/call-graph-query.js';
import type { SessionPin } from '../../engine/agent-tools/tool-context.js';
import { createWorkspaceSourceLoader } from '../../engine/agent-tools/workspace-source-loader.js';
import { createEngineEmbedder } from '../../engine/chunking/async-embedder.js';
import { RepositoryMapService } from '../../engine/map/repo-map-service.js';
import { pinnedSnapshotGuard, type PinnedContext } from '../../engine/api/pinned-snapshot-guard.js';
import { extractProjectId } from './engine-agent-helpers.js';
import { createEngineAgentRoutes } from './engine-agent-routes.js';
import { readOptionalAuditId, recordEngineToolAudit } from './engine-audit-hook.js';
import { createEnginePatchRoutes } from './engine-patch-routes.js';
import { handleEngineSse } from './engine-sse-handler.js';

export interface EngineRouteDeps {
  db?: QueryDatabaseAdapter;
  workspace?: string;
  embedFn?: (text: string) => Buffer | Promise<Buffer>;
  sourceLoader?: (relativePath: string) => Promise<string>;
  sseHeartbeatMs?: number;
}

const VALID_DIRECTIONS = new Set<GraphDirection>(['CALLERS', 'CALLEES', 'IMPLEMENTATIONS']);

const toPin = (ctx: PinnedContext): SessionPin => ({
  repository_id: ctx.repositoryId,
  commit_id: ctx.commitId,
  index_snapshot_id: ctx.indexSnapshotId,
});

function readPinned(c: Context): { pinned: PinnedContext; body: Record<string, unknown> } {
  return {
    pinned: c.get('pinned' as never) as PinnedContext,
    body: c.get('pinnedBody' as never) as Record<string, unknown>,
  };
}

function buildTools(db: QueryDatabaseAdapter, deps: EngineRouteDeps): CoreAgentTools {
  const retrieval = new SnapshotRetrievalService(db);
  const embedder = deps.embedFn ? null : createEngineEmbedder();
  const embedFn = deps.embedFn ?? embedder!.embedFn;
  const model = embedder ? () => embedder.toEmbedModel() : undefined;
  const loader = deps.sourceLoader ?? createWorkspaceSourceLoader(deps.workspace ?? getEngineWorkspacePath());
  return new CoreAgentTools(db, retrieval, embedFn, loader, model);
}

function mapToolError(c: Context, err: unknown, logger: Logger): Response {
  const msg = err instanceof Error ? err.message : String(err);
  for (const code of ['INVALID_ARGS', 'LINE_RANGE_EXCEEDED', 'PATH_OUTSIDE_WORKSPACE']) {
    if (msg.startsWith(code)) return c.json({ data: null, error: { code, message: msg } }, 400);
  }
  logger.error({ err }, '[engine-routes] handler failed');
  return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: msg } }, 500);
}

async function auditRouteTool(
  c: Context, db: QueryDatabaseAdapter, logger: Logger, pinned: PinnedContext,
  body: Record<string, unknown>, toolName: string, opts: { query?: string; evidenceIds?: string[]; resultId?: string },
): Promise<void> {
  await recordEngineToolAudit(db, {
    sessionId: pinned.sessionId,
    snapshotId: pinned.indexSnapshotId,
    projectId: extractProjectId(c) ?? undefined,
    runId: readOptionalAuditId(body, 'run_id'),
    stepId: readOptionalAuditId(body, 'step_id'),
    toolName,
    argsRef: { ...body, ...(opts.resultId ? { resultId: opts.resultId } : {}) },
    query: opts.query,
    evidenceIds: opts.evidenceIds,
    logger,
  });
}

async function handleSearch(c: Context, db: QueryDatabaseAdapter, deps: EngineRouteDeps, logger: Logger): Promise<Response> {
  const { pinned, body } = readPinned(c);
  // SA4E-411: offset must be a non-negative integer (negative/fractional broke pagination).
  const offset = body.offset === undefined ? 0 : body.offset;
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) {
    return c.json({ data: null, error: { code: 'INVALID_ARGS', message: 'offset must be a non-negative integer' } }, 400);
  }
  try {
    const query = String(body.query ?? '');
    const result = await buildTools(db, deps).searchSymbols(
      toPin(pinned),
      { query, limit: body.limit as number | undefined, kind: body.kind as string | undefined, path_filter: body.path_filter as string | undefined },
      offset,
    );
    await auditRouteTool(c, db, logger, pinned, body, 'search_symbols', { query, evidenceIds: result.evidenceIds, resultId: result.resultId });
    return c.json({ data: { pinned, result }, error: null }, 200);
  } catch (err) {
    return mapToolError(c, err, logger);
  }
}

async function handleSkeleton(c: Context, db: QueryDatabaseAdapter, deps: EngineRouteDeps, logger: Logger): Promise<Response> {
  const { pinned, body } = readPinned(c);
  try {
    const filePath = String(body.file_path ?? '');
    const result = await buildTools(db, deps).getFileSkeleton(toPin(pinned), filePath);
    await auditRouteTool(c, db, logger, pinned, body, 'get_file_skeleton', { query: filePath, evidenceIds: result.evidenceIds, resultId: result.resultId });
    return c.json({ data: { pinned, result }, error: null }, 200);
  } catch (err) {
    return mapToolError(c, err, logger);
  }
}

async function handleCallGraph(c: Context, db: QueryDatabaseAdapter, deps: EngineRouteDeps, logger: Logger): Promise<Response> {
  const { pinned, body } = readPinned(c);
  const direction = (body.direction ?? 'CALLEES') as GraphDirection;
  if (!VALID_DIRECTIONS.has(direction)) {
    return c.json({ data: null, error: { code: 'INVALID_ARGS', message: `invalid direction: ${String(direction)}` } }, 400);
  }
  try {
    const symbolId = String(body.symbol_id ?? '');
    const result = await buildTools(db, deps).queryCallGraph(toPin(pinned), symbolId, direction);
    await auditRouteTool(c, db, logger, pinned, body, 'query_call_graph', { query: `${symbolId}:${direction}`, evidenceIds: result.evidenceIds, resultId: result.resultId });
    return c.json({ data: { pinned, result }, error: null }, 200);
  } catch (err) {
    return mapToolError(c, err, logger);
  }
}

async function handleRepoMap(c: Context, db: QueryDatabaseAdapter, logger: Logger): Promise<Response> {
  const { pinned, body } = readPinned(c);
  const budget = body.token_budget;
  if (budget !== undefined && (typeof budget !== 'number' || !Number.isFinite(budget) || budget < 1 || budget > 8000)) {
    return c.json({ data: null, error: { code: 'INVALID_ARGS', message: 'token_budget must be between 1 and 8000' } }, 400);
  }
  // SA4E-411: symbols_per_file must be a positive integer (negative/huge broke slicing/budget).
  const spf = body.symbols_per_file;
  if (spf !== undefined && (typeof spf !== 'number' || !Number.isInteger(spf) || spf < 1 || spf > 200)) {
    return c.json({ data: null, error: { code: 'INVALID_ARGS', message: 'symbols_per_file must be an integer between 1 and 200' } }, 400);
  }
  try {
    const query = typeof body.query === 'string' && body.query.trim() ? body.query : undefined;
    const res = await new RepositoryMapService(db).generate(pinned.indexSnapshotId, {
      query, tokenBudget: budget, symbolsPerFile: typeof spf === 'number' ? spf : undefined,
    });
    await auditRouteTool(c, db, logger, pinned, body, 'get_repo_map', { query: query ?? 'get_repo_map', evidenceIds: res.filesRanked.map((f) => f.path) });
    return c.json({ data: { map: res.dsl, tokenCount: res.tokenEstimate, fileCount: res.filesRanked.length, truncated: res.truncated, pinned }, error: null }, 200);
  } catch (err) {
    return mapToolError(c, err, logger);
  }
}

/** Create the Hono router for /api/engine/* (SA4E-416 + SA4E-425 + SA4E-426). */
export function createEngineRoutes(logger: Logger, deps: EngineRouteDeps = {}): Hono {
  const app = new Hono();
  const resolveDb = (): QueryDatabaseAdapter => deps.db ?? getDbAdapter();
  const pinGuard: MiddlewareHandler = (c, next) => {
    const db = resolveDb();
    return pinnedSnapshotGuard(db, new SnapshotRetrievalService(db))(c as never, next);
  };
  app.post('/search', pinGuard, (c) => handleSearch(c, resolveDb(), deps, logger));
  app.post('/skeleton', pinGuard, (c) => handleSkeleton(c, resolveDb(), deps, logger));
  app.post('/call-graph', pinGuard, (c) => handleCallGraph(c, resolveDb(), deps, logger));
  app.post('/repo-map', pinGuard, (c) => handleRepoMap(c, resolveDb(), logger));
  app.get('/runs/:runId/events', (c) => handleEngineSse(c, resolveDb(), logger, deps.sseHeartbeatMs));
  app.route('/', createEngineAgentRoutes({ db: resolveDb, logger }));
  app.route('/', createEnginePatchRoutes({ db: resolveDb, workspaceRoot: () => deps.workspace ?? getEngineWorkspacePath(), logger }));
  return app;
}
