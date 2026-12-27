/**
 * mem_ingest_url handler (SA4E-478) — validates the protocol payload with zod, then runs the web ingest.
 */
import { z } from 'zod';
import type { DispatchContext } from './dispatcher.js';
import { ingestUrl } from '../ingest/web/WebIngestService.js';

/** The arguments of mem_ingest_url. */
export const IngestUrlArgsSchema = z.object({ url: z.string().min(1).max(2048) }).passthrough();

/** @returns the JSON of the WebIngestResult, or a validation error JSON (never throws for bad input) */
export async function handleIngestUrl(ctx: DispatchContext, a: Record<string, unknown>): Promise<string> {
  const parsed = IngestUrlArgsSchema.safeParse(a);
  if (!parsed.success) return JSON.stringify({ status: 'INVALID_URL', entries: 0, reason: 'url (string) is required' });
  const res = await ingestUrl(parsed.data.url, {
    engine: ctx.engine, scopeCtx: ctx.scopeCtx, workspace: ctx.workspace, args: a,
    fetcher: ctx.webFetcher,
    opts: { resolver: ctx.convertResolver, dbAdapter: ctx.dbAdapter, embeddingAvailable: ctx.embeddingAvailable },
  });
  return JSON.stringify(res);
}
