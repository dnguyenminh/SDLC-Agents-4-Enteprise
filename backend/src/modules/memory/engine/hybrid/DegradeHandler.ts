/**
 * DegradeHandler — IC-55 (AC2.10, TDD §5.1.12, FSD §6.5).
 *
 * The vector leg is OPTIONAL: its failure degrades the search to the
 * remaining legs — but NEVER silently. Every degrade event logs the
 * structured entry `HYBRID_SEARCH_VECTOR_DEGRADE` (operation, reason,
 * timestamp, actor, project_id) at warn level, EVERY time (unlike the
 * engine pattern `symbol-search.ts:56-71` which dedupes by reason — the
 * hybrid contract "a log entry exists" must be assertable per event, TC-16).
 *
 * Non-vector leg errors (BM25/graph) are surfaced as `leg_errors`
 * (logger.error `HYBRID_LEG_ERROR`) — fusion runs on the remaining legs.
 * All three legs failing is a structured error, never an empty silence.
 */
import pino from 'pino';
import type { ScopeContext } from '../../models.js';
import { HybridSearchError, type LegError, type LegResult } from './types.js';

const logger = pino({ name: 'hybrid-degrade' });

/** The resolved leg set after degradation handling. */
export interface ResolvedLegs {
  /** The legs that SUCCEEDED — fusion input. */
  readonly legs: readonly LegResult[];
  /** The non-vector leg errors — surfaced metadata (AC2.9). */
  readonly legErrors: readonly LegError[];
  /** True when the vector leg failed (degraded: true in the response). */
  readonly degraded: boolean;
  readonly degradeReason: string | null;
}

/**
 * Resolve `Promise.allSettled` leg outcomes into the fusion input.
 * @throws HybridSearchError HYBRID_ALL_LEGS_FAILED when every leg failed.
 */
export function resolveLegResults(
  settled: ReadonlyArray<PromiseSettledResult<LegResult>>,
  scopeCtx: ScopeContext,
): ResolvedLegs {
  const legs: LegResult[] = [];
  const legErrors: LegError[] = [];
  let degradeReason: string | null = null;
  settled.forEach((outcome, index) => {
    if (outcome.status === 'fulfilled') {
      legs.push(outcome.value);
      return;
    }
    const failure = recordLegFailure(legNameAt(index), outcome.reason, scopeCtx);
    if (failure.leg === 'vector') degradeReason = failure.reason;
    else legErrors.push(failure);
  });
  const degraded = degradeReason !== null;
  if (legs.length === 0) {
    throw new HybridSearchError('HYBRID_ALL_LEGS_FAILED',
      `all retrieval legs failed: ${legErrors.map((e) => `${e.leg}: ${e.reason}`).join('; ')}`);
  }
  return { legs, legErrors, degraded, degradeReason };
}

/** Log one failed leg (vector = degrade warn, others = HYBRID_LEG_ERROR) and describe it. */
function recordLegFailure(
  leg: 'vector' | 'bm25' | 'graph', rejection: unknown, scopeCtx: ScopeContext,
): LegError {
  const reason = errorMessage(rejection);
  if (leg === 'vector') {
    logVectorDegrade(reason, scopeCtx);
  } else {
    logger.error({ leg, reason, project_id: scopeCtx.projectId ?? null }, 'HYBRID_LEG_ERROR');
  }
  return { leg, reason };
}
/** IC-55: mandatory structured log — EVERY degrade event, no dedupe. */
function logVectorDegrade(reason: string, scopeCtx: ScopeContext): void {
  logger.warn(
    {
      operation: 'HYBRID_SEARCH_VECTOR_DEGRADE', reason,
      timestamp: new Date().toISOString(),
      actor: scopeCtx.userId ?? 'anonymous', project_id: scopeCtx.projectId ?? null,
    },
    'vector leg failed — degrading to the remaining legs',
  );
}
/** The leg order of the allSettled call — kept in ONE place (types.ts). */
function legNameAt(index: number): 'vector' | 'bm25' | 'graph' {
  return (['vector', 'bm25', 'graph'] as const)[index];
}

/** The message of an unknown rejection reason (fail-LOUD, never empty). */
function errorMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  return String(reason ?? 'unknown error');
}
