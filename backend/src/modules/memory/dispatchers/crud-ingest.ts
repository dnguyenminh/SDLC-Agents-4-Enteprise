/** mem_ingest handler — KB entry insert + task creation + edge extraction (BR-18). */
import type { MemoryEngine } from '../engine/core.js';
import type { KBScope, ScopeContext } from '../models.js';
import type { TagAnalyzerService } from '../llm/analyzer.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { tierForType } from './helpers.js';
import { createSupersessionChain } from './supersession.js';
import { PendingTaskRepository } from '../task-queue/PendingTaskRepository.js';
import { TaskType } from '../task-queue/models.js';
import { upsertGraphNode } from './crud-shared.js';
import { validateRuleCard } from '../rule-card.js';
import { resolveAuditActor, writeGovernedAudit } from '../security/governed-audit.js';
import type { Actor } from '../security/ActorResolver.js';
import { ingestInlineChunks, chunkDegradedMessage } from './chunk-ingest-wiring.js';
import { protectIngestText } from './ingest-protect.js';
import {
  buildIngestFields, createMaskedVectorTask, extractIngestEdges, insertEntryRow,
  markEnrichmentPending, scheduleTagAnalysis, type IngestArgs, type IngestFields,
} from './ingest-entry-support.js';

type Args = IngestArgs;

/**
 * SA4E-44: handleIngest accepts optional DatabaseAdapter for transactional task creation.
 * Falls back to fire-and-forget when adapter is not provided (backward compat).
 */
export async function handleIngest(
  engine: MemoryEngine,
  scopeCtx: ScopeContext | undefined,
  tagAnalyzer: TagAnalyzerService | undefined,
  a: Args,
  dbAdapter?: DatabaseAdapter,
  embeddingAvailable?: boolean,
): Promise<string> {
  const raw = buildIngestFields(a, scopeCtx);
  if (raw.error) return `Error: ${raw.error}`;
  if (!raw.content) return 'Error: content required';
  // SA4E-463: mask secrets/PII + mark injection BEFORE the text is stored.
  const protectedText = await protectIngestText(raw.content, raw.summary, raw.tags);
  const fields: IngestFields = { ...raw, content: protectedText.content, summary: protectedText.summary, tags: protectedText.tags };
  // SA4E-445 v2.11: rule-card metadata validation (fail-open — warn, never block).
  const warning = validateRuleCard(fields.type, fields.tags);
  const id = await insertEntry(engine, dbAdapter, tagAnalyzer, fields, embeddingAvailable);
  const chunkWarning = await afterInsert(engine, scopeCtx, a, fields, id, protectedText.injectionPatterns.length);
  const failure = await applySupersession(engine, a, id);
  if (failure) return failure;
  return ingestResponse(fields, id, [warning, chunkWarning].filter(Boolean).join(' ') || null);
}

/** The insert of the entry — inside the task transaction, or without it. */
async function insertEntry(
  engine: MemoryEngine, dbAdapter: DatabaseAdapter | undefined,
  tagAnalyzer: TagAnalyzerService | undefined, fields: IngestFields,
  embeddingAvailable?: boolean,
): Promise<number> {
  if (dbAdapter) return insertWithTasks(engine, dbAdapter, fields, embeddingAvailable);
  return insertWithoutTasks(engine, tagAnalyzer, fields);
}

/** SA4E-107: insert + task creation WITHOUT transaction wrapper (pool-poisoning root cause). */
async function insertWithTasks(
  engine: MemoryEngine, dbAdapter: DatabaseAdapter, f: IngestFields, embeddingAvailable?: boolean,
): Promise<number> {
  const id = await insertEntryRow(engine, f);
  const taskRepo = new PendingTaskRepository(dbAdapter);
  // SA4E-337 F1: payload MUST carry `source` — TaskWorker.fallbackTagExtraction
  // derives path tags (sa4e/ticket/doc-type) from payload.source when LLM is down.
  await taskRepo.create({ task_type: TaskType.TAG_ENRICHMENT, entry_id: id, payload: { entry_id: id, content: f.content, existing_tags: f.tags, source: f.source ?? null, options: { threshold: 0.6, autoApply: true } } });
  if (embeddingAvailable) await createMaskedVectorTask(taskRepo, id, `${f.summary} ${f.content}`, '[ingest] The masking gate failed — the vector task is refused (fail closed)');
  await markEnrichmentPending(dbAdapter, id, '[ingest] Failed to set enrichment_status (non-fatal)');
  return id;
}

/** No-adapter path: best-effort enrichment_status + fire-and-forget LLM tag analysis (TA-11). */
async function insertWithoutTasks(
  engine: MemoryEngine, tagAnalyzer: TagAnalyzerService | undefined, f: IngestFields,
): Promise<number> {
  const id = await insertEntryRow(engine, f);
  if (!tagAnalyzer) {
    await markEnrichmentPending(engine.getAdapter(), id, '[ingest] Failed to set enrichment_status (non-fatal — graceful degradation)');
  } else {
    scheduleTagAnalysis(engine, tagAnalyzer, f, id);
  }
  return id;
}

/** The post-insert steps: the audit, the graph node, the edges and the chunks. */
async function afterInsert(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args,
  fields: IngestFields, id: number, injectionCount: number,
): Promise<string | null> {
  const actor = resolveAuditActor({ args: a, sessionUserId: scopeCtx?.userId });
  await auditIngest(engine, scopeCtx, actor, id, fields.scope, injectionCount);
  await upsertGraphNode(id, fields.summary, fields.type, scopeCtx?.projectId ?? null);
  // SA4E-460 — an INLINE source has no verifiable provenance ⇒ the trust tier
  // holds the entry before the chunking.
  const chunks = await ingestInlineChunks(engine, scopeCtx, { id, text: fields.content, sourceFilePath: fields.source ?? 'inline', scope: fields.scope, type: fields.type, args: a });
  // SA4E-471: edges AFTER the chunks so every edge can carry the chunk ids (AC-E.6).
  await extractIngestEdges(engine, id, fields.content, fields.source, fields.tags, fields.type, scopeCtx?.projectId ?? null);
  return chunkDegradedMessage(chunks);
}

/** B-22 (TDD §7.3): the actor-attributed audit row of the INGEST operation. */
async function auditIngest(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, actor: Actor, id: number, scope: KBScope,
  injectionCount: number,
): Promise<void> {
  await writeGovernedAudit(engine.getAdapter(), {
    operation: 'INGEST',
    projectId: scopeCtx?.projectId ?? 'legacy',
    scope,
    entryId: id,
    actor,
    sessionId: engine.getSessionId(),
    details: injectionCount > 0 ? { INJECTION_FLAGGED: true, INJECTION_PATTERNS: injectionCount } : undefined,
  });
}

/** The supersession chain — a failure is reported, the entry stays created. */
async function applySupersession(engine: MemoryEngine, a: Args, id: number): Promise<string | null> {
  const supersedesId = a.supersedes_id as number | undefined;
  if (!supersedesId) return null;
  const chainResult = await createSupersessionChain(engine, id, supersedesId);
  if (chainResult.ok) return null;
  return `Knowledge entry created: id=${id} — supersession failed: ${chainResult.reason}`;
}

/** The response of a created entry. */
function ingestResponse(f: IngestFields, id: number, warning?: string | null): string {
  const warn = warning ? ` ${warning}` : '';
  return `Knowledge entry created: id=${id}, type=${f.type}, scope=${f.scope}, tier=${tierForType(f.type)} - "${f.summary}"${warn}`;
}

export { upsertGraphNode };
