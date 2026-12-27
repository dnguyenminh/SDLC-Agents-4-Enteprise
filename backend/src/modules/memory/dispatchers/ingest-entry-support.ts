/**
 * The shared steps of the KB ingest dispatchers (SA4E-460).
 *
 * The dispatchers stay thin: the field building, the entry insert, the
 * enrichment-status update, the masked vector task, the tag analysis and the
 * edge extraction live here so every handler stays inside the function-size
 * gate (≤ 20 logical SLOC per function).
 */
import type { MemoryEngine } from '../engine/core.js';
import type { KBScope, ScopeContext } from '../models.js';
import type { TagAnalyzerService } from '../llm/analyzer.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { PendingTaskRepository } from '../task-queue/PendingTaskRepository.js';
import { TaskType } from '../task-queue/models.js';
import { extractAndInsertIngestEdges } from '../engine/edge-on-ingest.js';
import { logger } from './crud-shared.js';
import { tierForType, inferOwner } from './helpers.js';
import { safeMaskForEmbedding } from '../security/GovernedMasker.js';
import { KB_CHUNK_MAX_CHARS } from '../chunking/KbChunkingService.js';
import { normalizeRefName } from '../../../shared/git-ref-normalizer.js';
import { isDirectSharedScope, REF_ERROR_CODES, resolveIngestScope } from '../refs/ref-models.js';

/** The raw arguments of a `mem_ingest` call. */
export type IngestArgs = Record<string, unknown>;

/** The fields of one KB entry insert. */
export interface IngestFields {
  content: string; summary: string; type: string; scope: KBScope;
  userId: string | null; projectId: string | null; refName: string | null;
  source: string | undefined; tags: string; agentName: string | undefined;
  error?: string;
}

/** Build the insert fields of the entry (null bytes stripped, SHARED rejected, ref_name normalized). */
export function buildIngestFields(a: IngestArgs, scopeCtx: ScopeContext | undefined): IngestFields {
  const content = ((a.content as string) ?? '').split('\x00').join('');
  const type = (a.type as string) ?? 'CONTEXT';
  const source = a.source as string | undefined;
  const tags = Array.isArray(a.tags) ? (a.tags as string[]).join(',') : ((a.tags as string) ?? '');
  const summary = (a.summary as string) ?? (a.title as string) ?? content.slice(0, 120);
  const agentName = a.agent_name as string | undefined;
  if (isDirectSharedScope(a.scope)) {
    return { content, summary, type, scope: 'WORKSPACE', userId: null, projectId: null, refName: null, source, tags, agentName, error: `${REF_ERROR_CODES.DIRECT_SHARED_FORBIDDEN}: Direct SHARED ingest is forbidden` };
  }
  let refName: string | null = null;
  try {
    refName = normalizeRefName((a.ref_name as string | undefined) ?? scopeCtx?.refName ?? null);
  } catch (err) {
    return { content, summary, type, scope: 'WORKSPACE', userId: null, projectId: null, refName: null, source, tags, agentName, error: err instanceof Error ? err.message : String(err) };
  }
  const scope = resolveIngestScope(a.scope, refName);
  const userId = (a.user_id as string) ?? scopeCtx?.userId ?? null;
  return { content, summary, type, scope, userId, projectId: scopeCtx?.projectId ?? null, refName, source, tags, agentName };
}

/** Insert the entry row (the owner is inferred from the source). */
export async function insertEntryRow(engine: MemoryEngine, f: IngestFields): Promise<number> {
  return engine.insert({
    content: f.content, summary: f.summary, type: f.type,
    tier: tierForType(f.type), scope: f.scope, user_id: f.userId,
    project_id: f.projectId, ref_name: f.refName, source: f.source, tags: f.tags, agent_name: f.agentName,
    owner: inferOwner(f.source),
  });
}

/** Mark the entry as pending (non-fatal when the column does not exist yet). */
export async function markEnrichmentPending(adapter: DatabaseAdapter, entryId: number, message: string): Promise<void> {
  try {
    await adapter.runAsync(
      `UPDATE knowledge_entries SET enrichment_status = 'pending' WHERE id = ?`,
      [entryId],
    );
  } catch (err) { logger.debug({ err }, message); }
}

/**
 * SA4E-460 — the LEGACY entry-level vector (one vector per entry, table
 * knowledge_vectors, read by the entry-level ANN path of SA4E-467) is the
 * embedding of the first KB_CHUNK_MAX_CHARS characters. The chunk vectors
 * (knowledge_chunk_vector, hybrid VectorLeg) cover the WHOLE text, so the two
 * never disagree on content: the legacy vector is a bounded summary of the head.
 */
export const LEGACY_VECTOR_MAX_CHARS = KB_CHUNK_MAX_CHARS;

/**
 * B-19 (TDD §7.2): the vector payload is the MASKED text.
 *
 * The order is `detect → mask → embed` — the raw body never reaches the
 * embedding payload. A failed gate refuses the task (fail closed, ZERO vector).
 */
export async function createMaskedVectorTask(
  taskRepo: PendingTaskRepository, entryId: number, rawText: string, logMessage: string,
): Promise<void> {
  const masked = await safeMaskForEmbedding(rawText);
  if (masked === null) {
    logger.error({ entryId, component: 'GovernedMasker' }, logMessage);
    return;
  }
  await taskRepo.create({
    task_type: TaskType.VECTOR_EMBEDDING, entry_id: entryId,
    payload: { entry_id: entryId, text: masked.slice(0, LEGACY_VECTOR_MAX_CHARS) },
  });
}

/** The fire-and-forget LLM tag analysis (the applied tags are merged). */
export function scheduleTagAnalysis(
  engine: MemoryEngine, tagAnalyzer: TagAnalyzerService, f: IngestFields, id: number,
): void {
  tagAnalyzer.analyzeTags(f.content).then(async result => {
    if (result.appliedTags.length === 0) return;
    const existing = f.tags ? f.tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [];
    const merged = [...new Set([...existing, ...result.appliedTags])];
    await engine.updateTags(id, merged.join(','));
  }).catch((err) => { logger.error({ err }, '[TagAnalyzer] LLM analysis failed:'); });
}

/** SA4E-250: Edge extraction runs after the node upsert (non-blocking). */
export async function extractIngestEdges(
  engine: MemoryEngine, id: number, content: string, source: string | undefined,
  tags: string, type: string, projectId: string | null,
): Promise<void> {
  try {
    await extractAndInsertIngestEdges(engine.getAdapter(), {
      entryId: id, content, source: source ?? null, tags, type, projectId,
    });
  } catch (err) {
    logger.error({ err }, '[edge-on-ingest] Edge extraction failed (ingest kept; run kb:docgraph:backfill to repair)');
  }
}
