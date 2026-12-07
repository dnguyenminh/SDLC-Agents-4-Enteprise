/**
 * SA4E-426 — Dual-mode / env-enforced pinned snapshot guard for legacy search
 * routes (POST /api/v1/code/search and POST /api/v1/context/curated).
 *
 * - Legacy callers omitting pin fields remain 100% backward-compatible unless
 *   ENGINE_ENFORCE_PIN_LEGACY=true.
 * - Callers sending session_id or index_snapshot_id (or any caller when env
 *   enforcement is on) MUST pass resolvePinnedContext() and receive strictly
 *   snapshot-isolated results via CoreAgentTools.searchSymbols().
 */

import type { Context } from 'hono';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { ModuleRegistry } from '../../modules/ModuleRegistry.js';
import { getDbAdapter } from '../../admin/db/core.js';
import { getEngineWorkspacePath } from '../../config/index.js';
import { createEngineEmbedder } from '../chunking/async-embedder.js';
import { SnapshotRetrievalService } from '../retrieval/snapshot-retrieval.js';
import { CoreAgentTools } from '../agent-tools/core-tools.js';
import { createWorkspaceSourceLoader } from '../agent-tools/workspace-source-loader.js';
import type { SessionPin } from '../agent-tools/tool-context.js';
import {
  PinValidationError,
  resolvePinnedContext,
  type PinnedContext,
} from './pinned-snapshot-guard.js';

export type PinnedLegacySearchOutcome =
  | { mode: 'legacy' }
  | { mode: 'handled'; response: Response };

export interface LegacyPinDeps {
  db?: QueryDatabaseAdapter;
  workspace?: string;
}

function resolveDbFromRegistry(registry: ModuleRegistry): QueryDatabaseAdapter | null {
  const codeIntel = registry.getModule('codeIntel') as { getIndexer?: () => { getAdapter?: () => QueryDatabaseAdapter } } | undefined;
  const indexerAdapter = codeIntel?.getIndexer?.()?.getAdapter?.();
  if (indexerAdapter) return indexerAdapter;
  try {
    return getDbAdapter();
  } catch {
    return null;
  }
}

/** Resolve snapshot DB + workspace root from injected engineDeps or runtime registry. */
export function resolveLegacyPinDeps(
  registry: ModuleRegistry,
  engineDeps?: LegacyPinDeps,
): { db: QueryDatabaseAdapter | null; workspaceRoot: string } {
  return {
    db: engineDeps?.db ?? resolveDbFromRegistry(registry),
    workspaceRoot: engineDeps?.workspace ?? getEngineWorkspacePath(),
  };
}

function buildSearchArgs(body: Record<string, unknown>) {
  return {
    query: typeof body.query === 'string' ? body.query : '',
    limit: typeof body.limit === 'number' ? body.limit : undefined,
    kind: typeof body.kind === 'string' ? body.kind : undefined,
    path_filter: typeof body.path_filter === 'string' ? body.path_filter : undefined,
  };
}

function buildPinnedTools(
  db: QueryDatabaseAdapter, retrieval: SnapshotRetrievalService, workspaceRoot: string,
): CoreAgentTools {
  const embedder = createEngineEmbedder();
  return new CoreAgentTools(
    db, retrieval, embedder.embedFn, createWorkspaceSourceLoader(workspaceRoot), () => embedder.toEmbedModel(),
  );
}

async function runPinnedSymbolSearch(
  c: Context, db: QueryDatabaseAdapter, retrieval: SnapshotRetrievalService,
  pinned: PinnedContext, body: Record<string, unknown>, workspaceRoot: string,
): Promise<Response> {
  const tools = buildPinnedTools(db, retrieval, workspaceRoot);
  const pin: SessionPin = { repository_id: pinned.repositoryId, commit_id: pinned.commitId, index_snapshot_id: pinned.indexSnapshotId };
  const offset = typeof body.offset === 'number' ? body.offset : 0;
  try {
    const result = await tools.searchSymbols(pin, buildSearchArgs(body), offset);
    const meta = { sessionId: pinned.sessionId, indexSnapshotId: pinned.indexSnapshotId, commitId: pinned.commitId };
    return c.json({ data: { result, results: result.data, dsl: result.dsl, pinned: meta }, error: null }, 200);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith('INVALID_ARGS')) return c.json({ data: null, error: { code: 'INVALID_ARGS', message: msg } }, 400);
    throw err;
  }
}

async function validatePinOrResponse(
  c: Context,
  db: QueryDatabaseAdapter,
  retrieval: SnapshotRetrievalService,
  body: Record<string, unknown>,
): Promise<{ pinned: PinnedContext } | { errorResponse: Response }> {
  try {
    const pinned = await resolvePinnedContext(db, retrieval, {
      session_id: body.session_id,
      index_snapshot_id: body.index_snapshot_id,
      branch: body.branch,
    });
    return { pinned };
  } catch (err) {
    if (err instanceof PinValidationError) {
      return { errorResponse: c.json({ data: null, error: { code: err.code, message: err.message } }, 400) };
    }
    throw err;
  }
}

/**
 * Dual-mode guard for legacy search endpoints:
 * returns `{ mode: 'legacy' }` when unpinned & env enforcement is off,
 * otherwise validates the pin (400 on error) and runs snapshot-scoped search.
 */
export async function tryPinnedLegacySearch(
  c: Context,
  db: QueryDatabaseAdapter | null,
  body: Record<string, unknown>,
  workspaceRoot: string,
): Promise<PinnedLegacySearchOutcome> {
  const hasPinField = body.session_id !== undefined || body.index_snapshot_id !== undefined;
  const enforceAll = process.env.ENGINE_ENFORCE_PIN_LEGACY === 'true';
  if (!hasPinField && !enforceAll) return { mode: 'legacy' };
  if (!db) {
    return { mode: 'handled', response: c.json({ data: null, error: { code: 'ENGINE_UNAVAILABLE', message: 'Snapshot DB unavailable' } }, 503) };
  }
  const retrieval = new SnapshotRetrievalService(db);
  const check = await validatePinOrResponse(c, db, retrieval, body);
  if ('errorResponse' in check) return { mode: 'handled', response: check.errorResponse };
  const response = await runPinnedSymbolSearch(c, db, retrieval, check.pinned, body, workspaceRoot);
  return { mode: 'handled', response };
}
