/**
 * The file-ingest pipeline of SA4E-460 — the steps of `handleIngestFile`.
 *
 * The dispatcher (`crud-ingest-file.ts`) only wires the call; every step
 * lives in a small helper so the handler stays inside the function-size gate
 * (≤ 20 logical SLOC per function).
 */
import type { MemoryEngine } from '../engine/core.js';
import type { KBScope, ScopeContext } from '../models.js';
import type { ConvertToolResolver } from '../ingest/ConvertToolResolver.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { protectIngestText } from './ingest-protect.js';
import { tierForType, readFileContent, type IngestFileResponse } from './helpers.js';
import { PendingTaskRepository } from '../task-queue/PendingTaskRepository.js';
import { TaskType } from '../task-queue/models.js';
import { EpochService } from '../evolution/EpochService.js';
import { loadFileMetadata } from '../../../engine/indexer/file-scanner.js';
import { extractAndInsertIngestEdges } from '../engine/edge-on-ingest.js';
import { upsertGraphNode, logger } from './crud-shared.js';
import { deleteStaleIngestFileData } from './ingest-file-cleanup.js';
import { resolveAuditActor, writeGovernedAudit } from '../security/governed-audit.js';
import { ingestProjectFileChunks, chunkDegradedMessage } from './chunk-ingest-wiring.js';
import { createMaskedVectorTask, markEnrichmentPending } from './ingest-entry-support.js';
import { resolveIngestFilePath } from './ingest-file-path.js';
import type { MultiWorktreePathResolver } from '../../../shared/multi-worktree-path-resolver.js';

type Args = Record<string, unknown>;

/** The optional dependencies of the file ingest. */
export interface IngestFileOptions {
  resolver?: ConvertToolResolver;
  dbAdapter?: DatabaseAdapter;
  embeddingAvailable?: boolean;
  pathResolver?: MultiWorktreePathResolver;
}

/** The record of the ingested file (the row + the derived values). */
interface IngestFileRecord {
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
  const path = resolveIngestFilePath(a, workspace, opts.pathResolver);
  if (path.error) return path.error;
  const content = await readFileContent(a, path.filePath, path.effectiveRoot, opts.resolver);
  if (!content.ok) return content.response;
  await deleteStaleIngestFileData(engine, scopeCtx, path.filePath);
  const record = await insertIngestFile(engine, scopeCtx, workspace, a, path.filePath, content.text);
  await enrichIngestFile(engine, record, opts);
  const chunkWarning = await finishIngestFile(engine, scopeCtx, a, path.filePath, record);
  const response: IngestFileResponse = { status: 'ingested', entries: 1, file: path.filePath };
  if (chunkWarning) {
    response.chunk_status = 'degraded';
    response.chunk_error = chunkWarning;
  }
  return JSON.stringify(response);
}

/** Insert the entry of the file (the full document, the first heading as summary). */
async function insertIngestFile(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, workspace: string,
  a: Args, filePath: string, text: string,
): Promise<IngestFileRecord> {
  const rawText = text.split('\x00').join('');
  const type = (a.type as string) ?? 'CONTEXT';
  const scope = ((a.scope as string) ?? 'PROJECT').toUpperCase() as KBScope;
  const userId = (a.user_id as string) ?? scopeCtx?.userId ?? null;
  const rawTags = Array.isArray(a.tags) ? (a.tags as string[]).join(',') : ((a.tags as string) ?? '');
  // SA4E-463: mask secrets/PII + mark injection BEFORE the file text is stored.
  const guarded = await protectIngestText(rawText, '', rawTags);
  const cleanText = guarded.content;
  const tags = guarded.tags;
  const sections = cleanText.split(/^#{1,3}\s+/m).filter(s => s.trim());
  const summary = (sections[0] ?? cleanText).split('\n')[0]?.trim().slice(0, 120) || filePath;
  const structuredMap = buildStructuredMap(workspace, filePath);
  const id = await engine.insert({
    content: cleanText, summary, type, tier: tierForType(type), scope,
    user_id: userId, project_id: scopeCtx?.projectId ?? null, source: filePath, tags,
  });
  return { id, cleanText, type, scope, tags, summary, source: filePath, sectionCount: sections.length, structuredMap, injectionCount: guarded.injectionPatterns.length };
}

/** The structured map of the file (the git metadata, when it is known). */
function buildStructuredMap(workspace: string, filePath: string): string | undefined {
  const fileMeta = loadFileMetadata(workspace);
  const meta = fileMeta[filePath.replace(/\\/g, '/')];
  if (!meta) return undefined;
  return JSON.stringify({ fileCreatedAt: meta.fileCreatedAt, fileAuthor: meta.fileAuthor, fileVersion: meta.fileVersion });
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
  filePath: string, record: IngestFileRecord,
): Promise<string | null> {
  await upsertGraphNode(record.id, record.summary, record.type, scopeCtx?.projectId ?? null);
  await auditIngestFile(engine, scopeCtx, a, record.scope, record.injectionCount);
  const chunks = await ingestProjectFileChunks(engine, scopeCtx, {
    id: record.id, text: record.cleanText, sourceFilePath: filePath,
    scope: record.scope, type: record.type, args: a,
  });
  // SA4E-471: edges AFTER the chunks so every edge can carry the chunk ids (AC-E.6).
  await extractFileIngestEdges(engine, record, filePath, scopeCtx?.projectId ?? null);
  if (record.sectionCount > 5) triggerBulkIngest(engine);
  return chunkDegradedMessage(chunks);
}

/** SA4E-250 — the edge extraction of the file (non-blocking). */
async function extractFileIngestEdges(
  engine: MemoryEngine, record: IngestFileRecord, filePath: string, projectId: string | null,
): Promise<void> {
  try {
    await extractAndInsertIngestEdges(engine.getAdapter(), {
      entryId: record.id, content: record.cleanText, source: filePath,
      tags: record.tags, type: record.type, projectId,
    });
  } catch (err) {
    logger.error({ err }, '[edge-on-ingest] Edge extraction failed for file ingest (ingest kept; run kb:docgraph:backfill to repair)');
  }
}

/** B-22 (TDD §7.3): the actor-attributed audit row of the INGEST_FILE operation. */
async function auditIngestFile(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args, scope: KBScope, injectionCount: number,
): Promise<void> {
  await writeGovernedAudit(engine.getAdapter(), {
    operation: 'INGEST_FILE',
    projectId: scopeCtx?.projectId ?? 'legacy',
    scope,
    actor: resolveAuditActor({ args: a, sessionUserId: scopeCtx?.userId }),
    sessionId: engine.getSessionId(),
    details: injectionCount > 0 ? { INJECTION_FLAGGED: true, INJECTION_PATTERNS: injectionCount } : undefined,
  });
}

/** The bulk-ingest epoch of a large file (fire and forget). */
function triggerBulkIngest(engine: MemoryEngine): void {
  const epochSvc = new EpochService(engine.getAdapter(), logger);
  const epochId = `epoch-ingest-${Date.now()}`;
  epochSvc.trigger('BULK_INGEST', epochId).catch((err) => logger.warn({ err, epochId }, '[ingest-file] BULK_INGEST epoch trigger failed'));
}
