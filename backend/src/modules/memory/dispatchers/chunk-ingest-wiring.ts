/**
 * The chunk-ingest wiring of the KB dispatchers (SA4E-460).
 *
 * The dispatchers stay thin: the governed chunk path (the production caller
 * of the shipped `Chunker` + `BodyExtractor`) lives in the chunking module;
 * this module only adapts the dispatcher context to the ingest contract.
 */
import type { MemoryEngine } from '../engine/core.js';
import type { KBScope, ScopeContext } from '../models.js';
import { ingestChunksIfAvailable } from '../chunking/GovernedChunkIngest.js';
import { resolveAuditActor } from '../security/governed-audit.js';
import { tierForType } from './helpers.js';

/** The context of the chunk ingest of one entry. */
export interface ChunkIngestContext {
  id: number;
  text: string;
  sourceFilePath: string;
  scope: KBScope;
  type: string;
  args: Record<string, unknown>;
}

/** The INLINE ingest — no verifiable provenance ⇒ the trust tier holds the entry. */
export async function ingestInlineChunks(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, ctx: ChunkIngestContext,
): Promise<void> {
  await ingestChunksIfAvailable(engine.getAdapter(), {
    entryId: ctx.id, text: ctx.text, sourceFilePath: ctx.sourceFilePath,
    sourceKind: 'inline', projectId: scopeCtx?.projectId ?? 'legacy', scope: ctx.scope,
    type: ctx.type, tier: tierForType(ctx.type),
    actor: resolveAuditActor({ args: ctx.args, sessionUserId: scopeCtx?.userId }),
  });
}

/** The PROJECT FILE ingest — the file passed the containment gate ⇒ trusted. */
export async function ingestProjectFileChunks(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, ctx: ChunkIngestContext,
): Promise<void> {
  await ingestChunksIfAvailable(engine.getAdapter(), {
    entryId: ctx.id, text: ctx.text, sourceFilePath: ctx.sourceFilePath,
    sourceKind: 'project_file', insideAllowedRoot: true,
    projectId: scopeCtx?.projectId ?? 'legacy', scope: ctx.scope,
    type: ctx.type, tier: tierForType(ctx.type),
    actor: resolveAuditActor({ args: ctx.args, sessionUserId: scopeCtx?.userId }),
  });
}
