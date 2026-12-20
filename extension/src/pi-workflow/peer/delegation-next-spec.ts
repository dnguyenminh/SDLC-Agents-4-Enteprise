/**
 * SA4E-445 JJ27 — next spec selection for ONE round result.
 *
 * Extracted from delegation-round-policy.ts to keep each file ≤200 lines / function ≤20 lines.
 *
 * JJ27 rules:
 *   - Clean FINDINGS: 0 with ≥1 verified file read → NO "FAILED" label
 *   - Scope exhausted (coveredFiles ⊇ realFilesInScope) → NO retry
 *   - Files remain unread → neutral retry (`buildNeutralRetrySpec`)
 *   - True GAP (no verified reads, unstructured, 0 valid files) → `gapRetrySpec`
 */
import { stripLeadingIntentChatter } from './worker-intent-filter.js';
import { hasRealFindings } from './worker-findings-signal.js';
import { findingsSignal } from './worker-report-protocol.js';
import { getAgentRuns } from './agent-runs.js';
import { buildRetrySpec, buildVerifierSpec, buildNeutralRetrySpec } from './delegation-specs.js';
import { isQuoteMatchedScope, unwrapOutput } from './delegation-quote-matched.js';
import { quoteMatchedVerifierSpec } from './delegation-quote-matched-spec.js';
import { isVerifiableReply } from './delegation-verifiable-reply.js';
import { strictSpotCheckSpec } from './delegation-strict-spotcheck.js';
import { withRecallIfAlive } from './delegation-recall.js';
import type { RoundContext, WorkerSpec } from './delegation-types.js';
import type { ParallelWorkerResult } from './types.js';

/** Classify a worker result. */
export function classifyWorkerResult(res: ParallelWorkerResult | undefined): 'ok' | 'running' | 'dead' | 'skipped' {
  if (!res) return 'dead';
  if (res.status === 'fulfilled') return 'ok';
  if (res.status === 'running') return 'running';
  if (res.status === 'skipped') return 'skipped';
  return 'dead';
}

/** The narrowed retry for a reviewer that returned no findings (TRUE GAP — no verified reads). */
function gapRetrySpec(spec: WorkerSpec, ctx: RoundContext): WorkerSpec {
  const registry = getAgentRuns();
  return buildRetrySpec(
    spec,
    'worker returned no findings — the scope may be too broad; narrow it and re-check',
    { filesCovered: registry.filesForScope(spec.scope ?? spec.title) },
  );
}

/** SA4E-445 AA2 — the narrowed retry for an UNSTRUCTURED reply. */
function unstructuredRetrySpec(spec: WorkerSpec, ctx: RoundContext): WorkerSpec {
  const registry = getAgentRuns();
  return buildRetrySpec(
    spec,
    'worker returned an unstructured fallback report (no verifiable file:line citation) — narrow the scope and report ONLY cited lines',
    { filesCovered: registry.filesForScope(spec.scope ?? spec.title) },
  );
}

/** The scope context used for next-spec decision. */
interface ScopeDecisionCtx {
  scope: string;
  coveredFiles: Set<string>;
  realFiles: string[];
  signal: ReturnType<typeof findingsSignal>;
  hasVerifiedReads: boolean;
  scopeExhausted: boolean;
  body: string;
}

/**
 * True when EVERY real file of the scope was already covered.
 *
 * SA4E-445 MỤC 2b: a scope that IS ONE FILE has exactly ONE real file (the
 * pre-fetch cannot list a file — `computeRealFilesInScope` resolves it on
 * disk). When that file was read the scope IS exhausted ⇒ NO retry at ANY
 * round (the measured waste: Round 2 re-read 5 files Round 1 had read 100 %).
 */
function isScopeExhausted(realFiles: readonly string[], coveredFiles: ReadonlySet<string>): boolean {
  if (realFiles.length === 0) return false;
  return realFiles.every((f) => coveredFiles.has(f));
}

/** Build the scope decision context from spec + result + round context. */
function buildScopeCtx(
  spec: WorkerSpec,
  res: ParallelWorkerResult,
  round: number,
  ctx: RoundContext,
): ScopeDecisionCtx {
  const scope = spec.scope ?? spec.title;
  const registry = getAgentRuns();
  const coveredFiles = new Set(registry.filesForScope(scope));
  const realFiles = ctx.realFilesInScope?.get(scope) ?? [];
  const signal = findingsSignal(unwrapOutput(res.output ?? ''));
  const hasVerifiedReads = coveredFiles.size > 0;
  const scopeExhausted = isScopeExhausted(realFiles, coveredFiles);
  const body = stripLeadingIntentChatter(unwrapOutput(res.output ?? '').trim());
  return { scope, coveredFiles, realFiles, signal, hasVerifiedReads, scopeExhausted, body };
}

/**
 * Handle clean FINDINGS: 0 with verified reads → neutral retry or NO retry.
 *
 * The exhaustion check comes FIRST ⇒ an exhausted scope (e.g. a ONE-FILE
 * scope whose file was read) is NEVER retried, at ANY round (MỤC 2b).
 */
function handleCleanZero(
  sctx: ScopeDecisionCtx,
  spec: WorkerSpec,
  round: number,
  res: ParallelWorkerResult,
  ctx: RoundContext,
): WorkerSpec | undefined {
  if (sctx.signal !== 'zero' || !sctx.hasVerifiedReads) return undefined;
  if (sctx.scopeExhausted) return undefined;
  return round === 1
    ? withRecallIfAlive(buildNeutralRetrySpec(spec, { filesCovered: Array.from(sctx.coveredFiles) }), res, ctx)
    : undefined;
}

/** Handle true GAP: no findings → gapRetrySpec. Skip clean FINDINGS: 0 with verified reads. */
function handleTrueGap(
  sctx: ScopeDecisionCtx,
  spec: WorkerSpec,
  round: number,
  res: ParallelWorkerResult,
  ctx: RoundContext,
): WorkerSpec | undefined {
  if (sctx.signal === 'zero' && sctx.hasVerifiedReads) return undefined;
  if (hasRealFindings(sctx.body)) return undefined;
  return round === 1 ? withRecallIfAlive(gapRetrySpec(spec, { registry: getAgentRuns() } as RoundContext), res, ctx) : undefined;
}

/** Handle unstructured reply → unstructuredRetrySpec. Skip clean FINDINGS: 0 with verified reads. */
function handleUnstructured(
  sctx: ScopeDecisionCtx,
  spec: WorkerSpec,
  round: number,
  res: ParallelWorkerResult,
  ctx: RoundContext,
): WorkerSpec | undefined {
  if (sctx.signal === 'zero' && sctx.hasVerifiedReads) return undefined;
  if (isVerifiableReply(sctx.body)) return undefined;
  return round === 1 ? withRecallIfAlive(unstructuredRetrySpec(spec, { registry: getAgentRuns() } as RoundContext), res, ctx) : undefined;
}

/** Handle findings → verifier. Skip clean FINDINGS: 0 (handled by handleCleanZero/handleTrueGap). */
function handleFindings(
  sctx: ScopeDecisionCtx,
  spec: WorkerSpec,
): WorkerSpec | undefined {
  if (sctx.signal === 'zero') return undefined;
  if (!isVerifiableReply(sctx.body)) return undefined;
  return spec.verifier ? undefined : buildVerifierSpec(spec, sctx.body);
}

/**
 * SA4E-454 M2: in `strict` mode only, a SENSITIVE scope with VERIFIED reads
 * that came back clean (`FINDINGS: 0`) may get ONE independent Checker
 * (max 2 per session). It never fires at round 1 (the neutral retry keeps
 * its old behaviour) and never for balanced/fast (the builder reads the
 * mode and returns undefined).
 */
function strictSpotCheckFor(sctx: ScopeDecisionCtx, spec: WorkerSpec, round: number, ctx: RoundContext): WorkerSpec | undefined {
  if (sctx.signal !== 'zero' || !sctx.hasVerifiedReads) return undefined;
  return strictSpotCheckSpec(sctx.scope, spec, round, ctx);
}

/**
 * The spec for ONE result of the current round (undefined = nothing to do).
 *
 * JJ27 + JJ32:
 *   - quote-matched scope → verifier, never gap-retry
 *   - clean FINDINGS: 0 with verified reads → neutral retry or NO retry (if scope exhausted)
 *   - true GAP → gapRetrySpec with "PREVIOUS ATTEMPT FAILED"
 *   - unstructured reply → unstructuredRetrySpec
 *   - findings → verifier
 */
export function nextSpecFor(
  spec: WorkerSpec,
  res: ParallelWorkerResult,
  round: number,
  ctx: RoundContext,
): WorkerSpec | undefined {
  // JJ32: quote-matched scope → verifier, never gap-retry
  const quoteMatched = quoteMatchedVerifierSpec(spec, res, ctx);
  if (quoteMatched) return quoteMatched;
  if (isQuoteMatchedScope(spec, ctx)) return undefined;

  const sctx = buildScopeCtx(spec, res, round, ctx);

  const cleanZero = handleCleanZero(sctx, spec, round, res, ctx);
  if (cleanZero) return cleanZero;

  const spotCheck = strictSpotCheckFor(sctx, spec, round, ctx);
  if (spotCheck) return spotCheck;

  const trueGap = handleTrueGap(sctx, spec, round, res, ctx);
  if (trueGap) return trueGap;

  const unstructured = handleUnstructured(sctx, spec, round, res, ctx);
  if (unstructured) return unstructured;

  return handleFindings(sctx, spec);
}