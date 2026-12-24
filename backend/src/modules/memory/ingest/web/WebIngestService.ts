/**
 * SA4E-478 — WebIngestService: allowlisted web page → markdown → governed KB entry with provenance.
 * Order (fail closed): enabled? → URL + allowlist (BEFORE any request, audited) → mass-insert check →
 * SSRF-safe fetch → markdown → idempotency by content_hash → the shared governed ingest (masking,
 * injection scan, trust tier `web`, quarantine, actor audit, chunks). Nothing is stored on any refusal.
 */
import { getKbRag } from '../../../../config/kb-rag/kb-rag-store.js';
import { sha256Hex } from '../../chunking/ChunkMetadata.js';
import { resolveAuditActor, writeGovernedAudit } from '../../security/governed-audit.js';
import { ingestResolvedContent, type IngestFileOptions } from '../../dispatchers/ingest-file-pipeline.js';
import { readEntryProvenance } from '../../dispatchers/ingest-provenance.js';
import { logger } from '../../dispatchers/crud-shared.js';
import type { MemoryEngine } from '../../engine/core.js';
import type { ScopeContext } from '../../models.js';
import { WebFetcher } from './WebFetcher.js';
import { htmlToMarkdown } from './HtmlToMarkdown.js';
import { getMassInsertDetector, type MassInsertDetector } from './MassInsertDetector.js';
import { WebFetchError, WebProvenanceSchema, type WebFetchSettings, type WebIngestResult, type WebIngestStatus } from './models/WebIngestTypes.js';

/** The collaborators of one web ingest (all injectable for tests). */
export interface WebIngestDeps {
  engine: MemoryEngine;
  scopeCtx: ScopeContext | undefined;
  workspace: string;
  args: Record<string, unknown>;
  opts: IngestFileOptions;
  fetcher?: WebFetcher;
  detector?: MassInsertDetector;
}

/** The fetch limits + allowlist from the kbRag settings (read at call time: hot-applied). */
export function webSettings(): WebFetchSettings {
  const cfg = getKbRag();
  return {
    allowlist: cfg.webIngestAllowlist.split(',').map((d) => d.trim()).filter(Boolean),
    maxBytes: cfg.webIngestMaxBytes, timeoutMs: cfg.webIngestTimeoutMs,
    maxRedirects: cfg.webIngestMaxRedirects, retries: cfg.webIngestRetries,
  };
}

/** Ingest one URL. Never throws for a policy/network refusal: the status says what happened. */
export async function ingestUrl(rawUrl: string, deps: WebIngestDeps): Promise<WebIngestResult> {
  if (!getKbRag().webIngestEnabled) return refuse(deps, rawUrl, 'DISABLED', 'web ingest is disabled (admin config: webIngestEnabled)');
  const fetcher = deps.fetcher ?? new WebFetcher();
  const settings = webSettings();
  let host: string;
  try { host = fetcher.validate(rawUrl, settings).hostname; } catch (err) { return fromError(deps, rawUrl, err); }
  if (!(deps.detector ?? getMassInsertDetector(getKbRag().webIngestMassInsertMax)).allow(host, getKbRag().webIngestMassInsertMax)) {
    return refuse(deps, rawUrl, 'MASS_INSERT_DETECTED', 'too many pages from one host in the detection window');
  }
  return fetchAndIngest(rawUrl, host, fetcher, settings, deps);
}

/** Fetch → markdown → idempotency → governed ingest. */
async function fetchAndIngest(rawUrl: string, host: string, fetcher: WebFetcher, settings: WebFetchSettings, deps: WebIngestDeps): Promise<WebIngestResult> {
  try {
    const page = await fetcher.fetch(rawUrl, settings);
    const markdown = htmlToMarkdown(page.text, page.contentType);
    if (markdown.trim().length === 0) return refuse(deps, rawUrl, 'EMPTY_CONTENT', 'the page has no readable text');
    return await storePage(rawUrl, page.finalUrl, page.contentType, markdown, deps);
  } catch (err) {
    return fromError(deps, rawUrl, err, host);
  }
}

/** Idempotent store: same URL + same content_hash ⇒ nothing new; changed ⇒ the entry is replaced. */
async function storePage(url: string, finalUrl: string, mediaType: string, markdown: string, deps: WebIngestDeps): Promise<WebIngestResult> {
  const contentHash = sha256Hex(markdown);
  const existing = await findExisting(deps, url);
  if (existing && (await readEntryProvenance(deps.engine.getAdapter(), existing))?.contentHash === contentHash) {
    return { status: 'UNCHANGED', url, entries: 0, entryId: existing, contentHash };
  }
  const actor = resolveAuditActor({ args: deps.args, sessionUserId: deps.scopeCtx?.userId });
  const provenance = WebProvenanceSchema.parse({
    source: 'web', url, finalUrl, fetchedAt: new Date().toISOString(), contentHash, trustTier: 'web',
    actor: actor.actor, actorSource: actor.actorSource, mediaType, extractionMethod: 'html-to-markdown',
  });
  const done = await ingestResolvedContent(deps.engine, deps.scopeCtx, deps.workspace, deps.args,
    { source: url, text: markdown, provenance: provenance as Record<string, string>, web: true, auditOperation: 'INGEST_URL' }, deps.opts);
  return { status: 'INGESTED', url, entries: 1, entryId: done.record.id, contentHash, held: done.chunks?.held ?? false };
}

/** The id of the entry already stored for this URL in the caller's project (null = none). */
async function findExisting(deps: WebIngestDeps, url: string): Promise<number | null> {
  const projectId = deps.scopeCtx?.projectId ?? null;
  const row = projectId
    ? await deps.engine.getAdapter().getAsync<{ id: number }>('SELECT id FROM knowledge_entries WHERE source = ? AND project_id = ? ORDER BY id DESC LIMIT 1', [url, projectId])
    : await deps.engine.getAdapter().getAsync<{ id: number }>('SELECT id FROM knowledge_entries WHERE source = ? AND project_id IS NULL ORDER BY id DESC LIMIT 1', [url]);
  return row ? Number(row.id) : null;
}

/** A WebFetchError becomes its status; anything else is INGEST_FAILED (logged, surfaced, never swallowed). */
async function fromError(deps: WebIngestDeps, url: string, err: unknown, host?: string): Promise<WebIngestResult> {
  if (err instanceof WebFetchError) return refuse(deps, url, err.status, err.message, host);
  logger.error({ err, component: 'WebIngestService' }, '[web-ingest] the governed ingest failed — nothing was stored for the page');
  return refuse(deps, url, 'INGEST_FAILED', err instanceof Error ? err.message : String(err), host);
}

/** The explicit refusal: logged with an attributable reason, audited by CODE only (never the URL/content), 0 entries. */
async function refuse(deps: WebIngestDeps, url: string, status: WebIngestStatus, reason: string, host?: string): Promise<WebIngestResult> {
  const actor = resolveAuditActor({ args: deps.args, sessionUserId: deps.scopeCtx?.userId });
  logger.warn({ status, host, actor: actor.actor }, `[web-ingest] refused: ${reason}`);
  await writeGovernedAudit(deps.engine.getAdapter(), {
    operation: 'BLOCK', projectId: deps.scopeCtx?.projectId ?? 'legacy', scope: 'PROJECT', actor,
    sessionId: deps.engine.getSessionId(), details: { reason_code: status, source_kind: 'WEB' },
  });
  return { status, url, entries: 0, reason };
}
