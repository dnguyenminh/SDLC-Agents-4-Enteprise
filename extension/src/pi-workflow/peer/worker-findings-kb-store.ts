/**
 * SA4E-445 — the KB STORE call of one worker result.
 *
 * Split out of worker-findings-kb-ingest.ts (the 200-line / 20-line repo
 * standard): that file owns the index-row semantics, this one the raw
 * `mem_ingest` transport (envelope unwrap, id parse, transient retry).
 */
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';
import { requireWorkerFindingsKb } from './worker-findings-kb-port.js';

/** Extract the new entry id from mem_ingest's "Knowledge entry created: id=N, …". */
export function parseIngestedId(result: string): number {
  // SA4E-445 v2.8: unwrap the MCP envelope first (McpBridge returns
  // `{"content":[{"type":"text","text":"…"}]}` as a JSON string) so the id
  // regex reads the clean text, not the JSON shell.
  const text = extractText(result);
  const match = /id=(\d+)/.exec(text ?? '');
  if (!match) throw new Error(`mem_ingest did not return an id: ${String(result).slice(0, 160)}`);
  return Number(match[1]);
}

/** SA4E-445 X3: retry a transient KB ingest failure (fetch failed / ECONNRESET). */
const INGEST_RETRY_DELAYS_MS = [500, 1500, 3000];

/** True when an ingest error is a transient network failure worth retrying. */
function isTransientIngestError(message: string): boolean {
  return /fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|network/i.test(message);
}

/**
 * Ingest one worker result into the KB with retry; returns its entry id.
 * @param meta - Producer metadata (source / tags / role)
 * @param text - The stored (capped) report text
 * @param args - The full mem_ingest arguments of the result
 */
export async function ingestToKb(
  meta: WorkerFindingMeta,
  text: string,
  args: Record<string, unknown>,
): Promise<number> {
  let lastErr: unknown;
  for (const delay of [0, ...INGEST_RETRY_DELAYS_MS]) {
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    try {
      return parseIngestedId(await requireWorkerFindingsKb().callTool('mem_ingest', args));
    } catch (err) {
      lastErr = err;
      const message = err instanceof Error ? err.message : String(err);
      if (!isTransientIngestError(message)) throw err;
    }
  }
  throw lastErr;
}