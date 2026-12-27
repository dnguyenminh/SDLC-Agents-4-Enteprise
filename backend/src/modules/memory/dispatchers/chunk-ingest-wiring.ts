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
import type { GovernedIngestResult } from '../chunking/chunk-types.js';
import { resolveAuditActor } from '../security/governed-audit.js';
import { tierForType } from './helpers.js';

/** The trust classification of a non-default source (extracted binary / allowlisted web page). */
export interface ChunkTrust {
  sourceKind: 'project_file' | 'web';
  webAllowlisted?: boolean;
  /** An ingress signal (e.g. prompt injection found in the extracted text) ⇒ the tier blocks the entry. */
  signals?: readonly string[];
}

/** The context of the chunk ingest of one entry. */
export interface ChunkIngestContext {
  id: number;
  text: string;
  sourceFilePath: string;
  scope: KBScope;
  type: string;
  args: Record<string, unknown>;
  /** SA4E-473/478: how the source is classified (default: a project file inside the allowed root). */
  trust?: ChunkTrust;
}

/** The INLINE ingest — no verifiable provenance ⇒ the trust tier holds the entry. */
export async function ingestInlineChunks(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, ctx: ChunkIngestContext,
): Promise<GovernedIngestResult | null> {
  return ingestChunksIfAvailable(engine.getAdapter(), {
    entryId: ctx.id, text: ctx.text, sourceFilePath: ctx.sourceFilePath,
    sourceKind: 'inline', projectId: scopeCtx?.projectId ?? 'legacy', scope: ctx.scope,
    type: ctx.type, tier: tierForType(ctx.type),
    actor: resolveAuditActor({ args: ctx.args, sessionUserId: scopeCtx?.userId }),
  });
}

/** The PROJECT FILE ingest — the file passed the containment gate ⇒ trusted. */
export async function ingestProjectFileChunks(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, ctx: ChunkIngestContext,
): Promise<GovernedIngestResult | null> {
  return ingestChunksIfAvailable(engine.getAdapter(), {
    entryId: ctx.id, text: ctx.text, sourceFilePath: ctx.sourceFilePath,
    sourceKind: ctx.trust?.sourceKind ?? 'project_file', insideAllowedRoot: ctx.trust?.sourceKind === 'web' ? undefined : true,
    signals: ctx.trust?.signals, webAllowlisted: ctx.trust?.webAllowlisted,
    projectId: scopeCtx?.projectId ?? 'legacy', scope: ctx.scope,
    type: ctx.type, tier: tierForType(ctx.type),
    actor: resolveAuditActor({ args: ctx.args, sessionUserId: scopeCtx?.userId }),
  });
}

/** The user-facing degraded message of a failed chunk ingest — null when it did not fail. */
export function chunkDegradedMessage(result: GovernedIngestResult | null): string | null {
  if (!result?.failed) return null;
  return `chunks not indexed (degraded): ${result.error ?? 'KB_CHUNK_INGEST_FAILED'}`;
}
