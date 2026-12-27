/** The file-ingest pipeline of SA4E-460 — the steps of `handleIngestFile`. */
import type { MemoryEngine } from '../engine/core.js';
import type { KBScope, ScopeContext } from '../models.js';
import type { ConvertToolResolver } from '../ingest/ConvertToolResolver.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { protectIngestText } from './ingest-protect.js';
import { tierForType, readFileContent, type IngestFileResponse } from './helpers.js';
import { PendingTaskRepository } from '../task-queue/PendingTaskRepository.js';
import { TaskType } from '../task-queue/models.js';
import { EpochService } from '../evolution/EpochService.js';
import { extractAndInsertIngestEdges } from '../engine/edge-on-ingest.js';
import { upsertGraphNode, logger } from './crud-shared.js';
import { deleteStaleIngestFileData } from './ingest-file-cleanup.js';
import { resolveAuditActor, writeGovernedAudit } from '../security/governed-audit.js';
import { ingestProjectFileChunks, chunkDegradedMessage, type ChunkTrust } from './chunk-ingest-wiring.js';
import { buildStructuredMap, provenanceTags, toProvenanceRecord, type ProvenanceRecord } from './ingest-provenance.js';
import type { GovernedIngestResult } from '../chunking/chunk-types.js';
import type { GovernedAuditOperation } from '../security/GovernedAuditWriter.js';
import { createMaskedVectorTask, markEnrichmentPending } from './ingest-entry-support.js';
import { resolveIngestFilePath } from './ingest-file-path.js';
import { isIngestFileUnchanged } from './ingest-file-unchanged.js';
import { extractInlineBase64Images } from './inline-image-extract.js';
import type { MultiWorktreePathResolver } from '../../../shared/multi-worktree-path-resolver.js';
import { normalizeRefName } from '../../../shared/git-ref-normalizer.js';
import { isDirectSharedScope, REF_ERROR_CODES, resolveIngestScope } from '../refs/ref-models.js';

type Args = Record<string, unknown>;

/** The optional dependencies of the file ingest. */
export interface IngestFileOptions {
  resolver?: ConvertToolResolver;
  dbAdapter?: DatabaseAdapter;
  embeddingAvailable?: boolean;
  pathResolver?: MultiWorktreePathResolver;
}

/** What is ingested: the text of one source (a file, an extracted binary or a fetched web page). */
export interface IngestInput {
  source: string;
  text: string;
  /** SA4E-473/478: the provenance of extracted/fetched text (stored in structured_map + tags). */
  provenance?: ProvenanceRecord;
  /** SA4E-478: an allowlisted web page (lowest trust tier, held in quarantine). */
  web?: boolean;
  auditOperation?: GovernedAuditOperation;
}
/** The record of the ingested file (the row + the derived values). */
export interface IngestFileRecord {
  id: number;
  cleanText: string;
  type: string;
  scope: KBScope;
  tags: string;
  summary: string;
  source: string;
  sectionCount: number;
  structuredMap?: string;
  injectionCount: number;
}

/** Run the whole file ingest (the handler of `mem_ingest_file`). */
export async function runIngestFile(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, workspace: string,
  a: Args, opts: IngestFileOptions,
): Promise<string> {
  if (isDirectSharedScope(a.scope)) return `Error: ${REF_ERROR_CODES.DIRECT_SHARED_FORBIDDEN}: Direct SHARED ingest is forbidden`;
  const path = resolveIngestFilePath(a, workspace, opts.pathResolver);
  if (path.error) return path.error;
  const content = await readFileContent(a, path.filePath, path.effectiveRoot, opts.resolver);
  if (!content.ok) return content.response;
  const img = await extractInlineBase64Images(content.text, path.filePath, opts.resolver);
  if (img.imagesFound > 0) logger.info({ file: path.filePath, ...img, text: undefined }, '[ingest-file] processed inline base64 images');
  if (a.force !== true && await isIngestFileUnchanged(engine, scopeCtx, path.filePath, img.text)) {
    return JSON.stringify({ status: 'skipped', entries: 0, file: path.filePath, reason: 'unchanged' } satisfies IngestFileResponse);
  }
  const provenance = content.provenance ? toProvenanceRecord(content.provenance) : undefined;
  const done = await ingestResolvedContent(engine, scopeCtx, workspace, a, { source: path.filePath, text: img.text, provenance }, opts);
  const chunkWarning = chunkDegradedMessage(done.chunks);
  const response: IngestFileResponse = { status: 'ingested', entries: 1, file: path.filePath };
  if (chunkWarning) { response.chunk_status = 'degraded'; response.chunk_error = chunkWarning; }
  return JSON.stringify(response);
}

/**
 * The shared governed ingest of one resolved text (SA4E-460/473/478): stale cleanup, masking + injection
 * scan, insert, enrichment, audit, chunks (trust tier + quarantine) and edges. No caller may bypass it.
 */
export async function ingestResolvedContent(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, workspace: string,
  a: Args, input: IngestInput, opts: IngestFileOptions,
): Promise<{ record: IngestFileRecord; chunks: GovernedIngestResult | null }> {
  await deleteStaleIngestFileData(engine, scopeCtx, input.source);
  const record = await insertIngestFile(engine, scopeCtx, workspace, a, input);
  await enrichIngestFile(engine, record, opts);
  const chunks = await finishIngestFile(engine, scopeCtx, a, input, record);
  return { record, chunks };
}
/** Insert the entry of the file (the full document, the first heading as summary). */
async function insertIngestFile(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, workspace: string,
  a: Args, input: IngestInput,
): Promise<IngestFileRecord> {
  const filePath = input.source;
  const rawText = input.text.split('\x00').join('');
  const type = (a.type as string) ?? 'CONTEXT';
  const refName = normalizeRefName((a.ref_name as string | undefined) ?? scopeCtx?.refName ?? null);
  const scope = resolveIngestScope(a.scope, refName);
  const userId = (a.user_id as string) ?? scopeCtx?.userId ?? null;
  const callerTags = Array.isArray(a.tags) ? (a.tags as string[]).join(',') : ((a.tags as string) ?? '');
  const rawTags = [callerTags, ...provenanceTags(input.provenance)].filter(Boolean).join(',');
  // SA4E-463: mask secrets/PII + mark injection BEFORE the file text is stored.
  const guarded = await protectIngestText(rawText, '', rawTags);
  const cleanText = guarded.content;
  const tags = guarded.tags;
  const sections = cleanText.split(/^#{1,3}\s+/m).filter(s => s.trim());
  const summary = (sections[0] ?? cleanText).split('\n')[0]?.trim().slice(0, 120) || filePath;
  const structuredMap = buildStructuredMap(workspace, filePath, input.provenance);
  const id = await engine.insert({
    content: cleanText, summary, type, tier: tierForType(type), scope,
    user_id: userId, project_id: scopeCtx?.projectId ?? null, ref_name: refName, source: filePath, tags,
  });
  return { id, cleanText, type, scope, tags, summary, source: filePath, sectionCount: sections.length, structuredMap, injectionCount: guarded.injectionPatterns.length };
}

/** The enrichment of the inserted entry (the status, the map and the tasks). */
async function enrichIngestFile(
  engine: MemoryEngine, record: IngestFileRecord, opts: IngestFileOptions,
): Promise<void> {
  await markEnrichmentPending(engine.getAdapter(), record.id, '[ingest-file] Failed to set enrichment_status (column may not exist pre-migration)');
  if (record.structuredMap) await engine.updateStructuredMap(record.id, record.structuredMap);
  const taskRepo = opts.dbAdapter ? new PendingTaskRepository(opts.dbAdapter) : undefined;
  if (!taskRepo) return;
  await taskRepo.create({
    task_type: TaskType.TAG_ENRICHMENT, entry_id: record.id,
    payload: { entry_id: record.id, content: record.cleanText, existing_tags: record.tags, source: record.source, options: { threshold: 0.6, autoApply: true } },
  });
  if (opts.embeddingAvailable) await createMaskedVectorTask(taskRepo, record.id, `${record.summary} ${record.cleanText}`, '[ingest-file] The masking gate failed — the vector task is refused (fail closed)');
}

/** The post-insert steps: the graph node, the edges, the audit and the chunks. */
async function finishIngestFile(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args,
  input: IngestInput, record: IngestFileRecord,
): Promise<GovernedIngestResult | null> {
  await upsertGraphNode(record.id, record.summary, record.type, scopeCtx?.projectId ?? null);
  await auditIngestFile(engine, scopeCtx, a, record.scope, record.injectionCount, input.auditOperation);
  const chunks = await ingestProjectFileChunks(engine, scopeCtx, {
    id: record.id, text: record.cleanText, sourceFilePath: input.source,
    scope: record.scope, type: record.type, args: a, trust: chunkTrustFor(input, record),
  });
  // SA4E-471: edges AFTER the chunks so every edge can carry the chunk ids (AC-E.6).
  await extractFileIngestEdges(engine, record, input.source, scopeCtx?.projectId ?? null);
  if (record.sectionCount > 5) triggerBulkIngest(engine);
  return chunks;
}
/** SA4E-473/478: extracted/fetched text is untrusted — injection in it blocks the entry; a web page is tier web. */
function chunkTrustFor(input: IngestInput, record: IngestFileRecord): ChunkTrust | undefined {
  if (!input.provenance && !input.web) return undefined;
  return {
    sourceKind: input.web ? 'web' : 'project_file', webAllowlisted: input.web === true,
    signals: record.injectionCount > 0 ? ['injection-flagged'] : undefined,
  };
}

/** SA4E-250 — the edge extraction of the file (non-blocking). */
async function extractFileIngestEdges(
  engine: MemoryEngine, record: IngestFileRecord, filePath: string, projectId: string | null,
): Promise<void> {
  try {
    await extractAndInsertIngestEdges(engine.getAdapter(), {
      entryId: record.id, content: record.cleanText, source: filePath, tags: record.tags, type: record.type, projectId,
    });
  } catch (err) {
    logger.error({ err }, '[edge-on-ingest] Edge extraction failed for file ingest (ingest kept; run kb:docgraph:backfill to repair)');
  }
}

/** B-22 (TDD §7.3): the actor-attributed audit row of the INGEST_FILE operation. */
async function auditIngestFile(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args, scope: KBScope, injectionCount: number,
  operation: GovernedAuditOperation = 'INGEST_FILE',
): Promise<void> {
  await writeGovernedAudit(engine.getAdapter(), {
    operation,
    projectId: scopeCtx?.projectId ?? 'legacy',
    scope,
    actor: resolveAuditActor({ args: a, sessionUserId: scopeCtx?.userId }),
    sessionId: engine.getSessionId(),
    details: injectionCount > 0 ? { INJECTION_FLAGGED: true, INJECTION_PATTERNS: injectionCount } : undefined,
  });
}

/** The bulk-ingest epoch of a large file (fire and forget). */
function triggerBulkIngest(engine: MemoryEngine): void {
  const epochId = `epoch-ingest-${Date.now()}`;
  new EpochService(engine.getAdapter(), logger).trigger('BULK_INGEST', epochId)
    .catch((err) => logger.warn({ err, epochId }, '[ingest-file] BULK_INGEST epoch trigger failed'));
}
