/** SA4E-445 — the KB STORE call + row error flagging of one worker result.
 *
 * Split out of worker-findings-kb-ingest.ts (the 200-line / 20-line repo
 * standard): this file owns the raw `mem_ingest` transport (envelope unwrap,
 * id parse, transient retry) and the row error marker (undefined = clean).
 */
import { debugError } from '../../debug-logger.js';
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import type { WorkerFindingIndexEntry, WorkerFindingMeta } from '../session-host/worker-findings-types.js';
import { WORKER_FINDING_KB_TYPE, WORKER_FINDINGS_SOURCE, WORKER_VERDICTS_SOURCE } from '../session-host/worker-findings-types.js';
import type { IngestVerdict } from './worker-findings-ingest-verdict.js';
import { verifyFinding, type FindingVerification } from './finding-verify.js';
import { hasNegativeConclusion, hasStructuredFinding } from './worker-report-shape.js';
import { ingestToKb as storeIngest } from './worker-findings-kb-store.js';
import { slug, scopeHash, scopeNeedsHash, workerDiscriminator } from './worker-findings-local-copy.js';
import { synthesisTruncatedError, applyVerifyFields } from './worker-findings-kb-index-entry.js';

/** SA4E-445 fix #4b — the reply carried no reportable finding. */
export const GAP_NO_STRUCTURED_FINDING = 'GAP — worker reply contains no structured finding';

/** SA4E-445 JJ26 AC#1 — a declared citation failed the deterministic disk check. */
export const GAP_UNVERIFIED_CITATION = 'GAP — unverified citation failed disk check';

/** Extra facts the row error needs beyond the verdict + full text. */
export interface RowErrorContext {
  declared?: number | null;
  verifiedCount?: number;
  verifier?: boolean;
  verify?: FindingVerification | null;
}

/**
 * The suffix that makes the scope part of a KB source UNIQUE.
 *
 * SA4E-445 live `9b9af7b5` (P0): three batch scopes of the same module
 * (`…/expression#files=…`) shared ONE `slug` (the slug is cut at 60 chars) ⇒
 * one KB `source` ⇒ `mem_ingest` overwrote them into one entry (#653498) ⇒ a
 * lost report + a false `ROUND CONFLICT`.
 *
 * The suffix has TWO parts:
 *   - the hash of the FULL raw scope — different scopes ⇒ different hash;
 *   - the worker discriminator (the tab id) — different workers of the SAME
 *     scope ⇒ different suffix.
 *
 * A SHORT, non-batch scope without a worker tab id keeps the legacy format
 * (the existing source strings stay byte-identical).
 */
function scopeSuffix(rawScope: string, meta: WorkerFindingMeta, discriminator: string): string {
  const parts: string[] = [];
  if (scopeNeedsHash(rawScope)) parts.push(scopeHash(rawScope));
  if (meta.workerTabId && discriminator) parts.push(discriminator);
  return parts.length > 0 ? `-${parts.join('-')}` : '';
}

/** KB `source` for a worker result — prefix distinguishes findings from verdicts. */
export function workerFindingSource(meta: WorkerFindingMeta, text?: string): string {
  const base = meta.verifier ? WORKER_VERDICTS_SOURCE : WORKER_FINDINGS_SOURCE;
  const role = slug(meta.role);
  const rawScope = (meta.scope ?? '').trim();
  const scope = slug(rawScope);
  const informative = rawScope.length > 0 && scope !== role;
  const discriminator = workerDiscriminator(meta, text);
  const scopePart = informative
    ? `${scope}${scopeSuffix(rawScope, meta, discriminator)}`
    : `${role}${discriminator ? `-${discriminator}` : ''}`;
  return `${base}/${meta.sessionId}/r${meta.round}/${role}/${scopePart}`;
}

/** SA4E-445 JJ26: the deterministic disk check ran and REJECTED a declared citation. */
function jj26Error(ctx: RowErrorContext): string | undefined {
  if (ctx.verifier) return undefined;
  if ((ctx.declared ?? 0) <= 0 || (ctx.verifiedCount ?? 0) > 0) return undefined;
  if (ctx.verify && !ctx.verify.verified) return GAP_UNVERIFIED_CITATION;
  return undefined;
}

/**
 * The `error` marker of one stored result (undefined = the row is clean).
 * Priority: K1 AC#2 INCOMPLETE SYNTHESIS (primary reason, wins over JJ26/Q3)
 * → trip banner → no structured finding → JJ26 unverified citation.
 */
export function rowError(
  verdict: IngestVerdict,
  fullText: string,
  ctx: RowErrorContext = {},
): string | undefined {
  const synthesis = synthesisTruncatedError(fullText);
  if (synthesis) return synthesis;
  if (verdict.banner) return verdict.error;
  if (!hasStructuredFinding(fullText) && !hasNegativeConclusion(fullText)) {
    return GAP_NO_STRUCTURED_FINDING;
  }
  return jj26Error(ctx);
}

/** Merge a row error with one already set on the index row (deduped). */
function mergeRowError(existing: string | undefined, next: string | undefined): string | undefined {
  if (!next) return existing;
  if (!existing || existing === next) return next;
  return `${existing} | ${next}`;
}

/** Ingest one worker result into the KB (transport + retry live here). */
async function ingestToKb(meta: WorkerFindingMeta, text: string): Promise<number> {
  const INGEST_RETRY_DELAYS_MS = [500, 1500, 3000];
  let lastErr: unknown;
  for (const delay of [0, ...INGEST_RETRY_DELAYS_MS]) {
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    try {
      return await storeIngest(meta, text, ingestArgs(meta, text));
    } catch (err) {
      lastErr = err;
      const message = err instanceof Error ? err.message : String(err);
      if (!/fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|network/i.test(message)) throw err;
    }
  }
  throw lastErr;
}

/** The mem_ingest arguments of one worker result. */
function ingestArgs(meta: WorkerFindingMeta, text: string): Record<string, unknown> {
  return {
    content: text,
    summary: `${meta.verifier ? 'Verifier verdicts' : 'Worker findings'} — ${meta.scope} (round ${meta.round})`,
    type: WORKER_FINDING_KB_TYPE, scope: 'PROJECT',
    source: workerFindingSource(meta, text), tags: ['worker-findings', meta.role, `round-${meta.round}`, meta.verifier ? 'verifier' : 'reviewer'].join(','), agent_name: meta.role,
  };
}

/** Store the result in the KB and flag the row (a KB failure stays visible). */
export async function storeEntry(
  entry: WorkerFindingIndexEntry,
  meta: WorkerFindingMeta,
  text: string,
  fullText: string,
  verdict: IngestVerdict,
  verify: ReturnType<typeof verifyFinding> | null,
  rowCtx: RowErrorContext = {},
): Promise<void> {
  try {
    entry.kbId = await ingestToKb(meta, text);
    // SA4E-445 KK4: the canonical JJ26 fields — `applyVerifyFields` is the ONE
    // source of the marker (it calls `formatCheck(verify)`). The old hard-coded
    // generic UNVERIFIED marker contradicted the stored `.md` (a clean
    // `FINDINGS: 0` report was filed as UNVERIFIED while its report said
    // NO-FINDINGS) — the marker is now derived, never re-typed here.
    applyVerifyFields(entry, verify);
    const ctx: RowErrorContext = {
      verifiedCount: meta.verifiedCount,
      verifier: meta.verifier,
      verify,
      ...rowCtx,
    };
    entry.error = mergeRowError(entry.error, rowError(verdict, fullText, ctx));
  } catch (err) {
    entry.error = err instanceof Error ? err.message : String(err);
    debugError('[WorkerFindingsKb] KB ingest failed — gap recorded in index',
      err instanceof Error ? err : new Error(String(err)));
  }
}
