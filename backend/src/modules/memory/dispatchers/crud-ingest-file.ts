/** mem_ingest_file handler — file ingestion + stale cleanup + task creation (BR-18). */
import type { MemoryEngine } from '../engine/core.js';
import type { ScopeContext } from '../models.js';
import type { ConvertToolResolver } from '../ingest/ConvertToolResolver.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { runIngestFile, type IngestFileOptions } from './ingest-file-pipeline.js';
import type { MultiWorktreePathResolver } from '../../../shared/multi-worktree-path-resolver.js';

type Args = Record<string, unknown>;

/**
 * The file ingest — the steps live in `ingest-file-pipeline.ts` (SA4E-460).
 *
 * The handler only wires the call so it stays inside the function-size gate.
 */
export async function handleIngestFile(
  engine: MemoryEngine,
  scopeCtx: ScopeContext | undefined,
  workspace: string,
  a: Args,
  resolver?: ConvertToolResolver,
  dbAdapter?: DatabaseAdapter,
  embeddingAvailable?: boolean,
  pathResolver?: MultiWorktreePathResolver,
): Promise<string> {
  const opts: IngestFileOptions = { resolver, dbAdapter, embeddingAvailable, pathResolver };
  return runIngestFile(engine, scopeCtx, workspace, a, opts);
}
