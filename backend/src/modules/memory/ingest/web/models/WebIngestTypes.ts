/**
 * SA4E-478 — models of the KB web ingest: the typed outcomes (explicit status codes), the fetch
 * settings and the provenance contract of a web entry (AC1.8.3).
 */
import { z } from 'zod';

/** Machine-readable outcome of one web ingest (nothing is ingested unless INGESTED). */
export type WebIngestStatus =
  | 'INGESTED' | 'UNCHANGED' | 'DISABLED' | 'INVALID_URL' | 'DOMAIN_NOT_ALLOWED' | 'SSRF_BLOCKED'
  | 'FETCH_FAILED' | 'TIMEOUT' | 'TOO_LARGE' | 'CONTENT_TYPE_NOT_ALLOWED' | 'REDIRECT_LIMIT'
  | 'EMPTY_CONTENT' | 'MASS_INSERT_DETECTED' | 'INGEST_FAILED';

/** The fetch limits (from the kbRag settings). */
export interface WebFetchSettings {
  allowlist: readonly string[];
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
  retries: number;
}

/** A fetched page (text only). */
export interface FetchedPage {
  finalUrl: string;
  contentType: string;
  text: string;
  bytes: number;
}

/** A refusal of the fetcher: explicit status + reason, never a partial page. */
export class WebFetchError extends Error {
  constructor(readonly status: WebIngestStatus, message: string) {
    super(message);
    this.name = 'WebFetchError';
  }
}

/** The provenance contract of a web entry (all non-null). */
export const WebProvenanceSchema = z.object({
  source: z.literal('web'),
  url: z.string().url(),
  /** The URL after redirects (informational; url is the idempotency key). */
  finalUrl: z.string().url().optional(),
  fetchedAt: z.string().min(1),
  contentHash: z.string().length(64),
  trustTier: z.literal('web'),
  actor: z.string().min(1),
  actorSource: z.string().min(1),
  mediaType: z.string().min(1),
  extractionMethod: z.literal('html-to-markdown'),
});
export type WebProvenance = z.infer<typeof WebProvenanceSchema>;

/** The result of `ingestUrl` (also the JSON of the MCP tool / admin route). */
export interface WebIngestResult {
  status: WebIngestStatus;
  url: string;
  entries: number;
  reason?: string;
  entryId?: number;
  contentHash?: string;
  held?: boolean;
}

/** Network-facing seams, injectable so tests never touch the real internet / DNS. */
export interface WebFetchPolicy {
  /** Resolve a hostname to all of its addresses. */
  resolve(host: string): Promise<string[]>;
  /** Is this literal IP address forbidden as a fetch target? */
  isBlockedAddress(ip: string): boolean;
  /** Allowed target ports (80/443 in production). */
  allowedPorts: readonly number[];
  /** Backoff sleep (tests inject an instant one). */
  sleep(ms: number): Promise<void>;
}
