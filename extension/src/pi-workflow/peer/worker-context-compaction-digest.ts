/**
 * SA4E-445 FIX (UAT 2026-11-30) + PHẦN 9 (CC4) — the COMPACTION DIGEST logic.
 *
 * The digest of the CURRENT trip (computed once, then cached).
 *
 * SA4E-445 PHẦN 11 (EE6): the prompt knows the files the worker read.
 * SA4E-445 Vòng 6.2 (HM2): the WHOLE thinking history is FOLDED, not cut,
 *   and every LLM call of the compaction is counted on the state.
 * SA4E-445 Vòng 6.2.2 (HM6): the failed tool calls AND the evidence gaps of
 *   the ledger are facts the next turn must not lose ⇒ the prompt carries them.
 *
 * SA4E-445 fix #8: injects ROLE BOUNDARIES (hard constraints from agent persona
 * digest) to preserve CANNOT do / MUST / NEVER across compaction cycles.
 */
import type { WorkerLoopState } from './worker-work-loop-types.js';
import { tripsOf, type CompactionContext } from './worker-context-compaction-context.js';
import { getAgentPersonaDigestSync } from './agent-persona-digest.js';
import { buildCountedDigest, cacheDigest, cachedDigest } from './worker-compaction-digest.js';
import { filesRead } from './worker-compaction-block-sections.js';
import { ledgerErrorLines, ledgerEvidenceGaps } from './worker-compaction-context-errors.js';
import { collectThinkingBlocks } from './worker-compaction-fold-text.js';

/** The shape returned by `digestFor` (the summary model). */
type CompactionSummaryResult = NonNullable<ReturnType<typeof cachedDigest>>;

/**
 * The digest of the CURRENT trip (computed once, then cached).
 *
 * SA4E-445 PHẦN 11 (EE6): the prompt knows the files the worker read.
 * SA4E-445 Vòng 6.2 (HM2): the WHOLE thinking history is FOLDED, not cut,
 *   and every LLM call of the compaction is counted on the state.
 * SA4E-445 Vòng 6.2.2 (HM6): the failed tool calls AND the evidence gaps of
 *   the ledger are facts the next turn must not lose ⇒ the prompt carries them.
 *
 * SA4E-445 fix #8: injects ROLE BOUNDARIES (hard constraints from agent persona
 * digest) to preserve CANNOT do / MUST / NEVER across compaction cycles.
 */
export async function digestFor(
  state: WorkerLoopState, ctx: CompactionContext, trip: number,
): Promise<CompactionSummaryResult> {
  const cached = cachedDigest(state, trip);
  if (cached) return cached;

  // SA4E-445 fix #8: fetch agent persona digest for the worker's role to get hardConstraints
  let roleBoundaries: readonly string[] = [];
  if (ctx.role && ctx.workspaceRoot) {
    const personaDigest = getAgentPersonaDigestSync(ctx.workspaceRoot, ctx.role);
    if (personaDigest?.hardConstraints?.length) {
      roleBoundaries = personaDigest.hardConstraints;
    }
  }

  const digest = await buildCountedDigest(ctx.llm, {
    thinking: state.lastThinking, task: ctx.task,
    files: filesRead(ctx.sessionId, ctx.workspaceRoot), toolCalls: state.totalTools,
    thinkingBlocks: collectThinkingBlocks(ctx.sessionId, ctx.workspaceRoot),
    nCtx: ctx.nCtx,
    toolErrors: ledgerErrorLines(ctx.sessionId, ctx.workspaceRoot),
    evidenceGaps: ledgerEvidenceGaps(ctx.sessionId, ctx.workspaceRoot),
    roleBoundaries,
  }, state);
  cacheDigest(state, trip, digest);
  return digest;
}

/** The compaction block of the CURRENT trip. */
import { buildWorkerCompactionBlock } from './worker-context-compaction-block.js';

export async function digestOf(
  state: WorkerLoopState, ctx: CompactionContext, isSynthesis?: boolean,
): Promise<string> {
  const trip = tripsOf(state);
  const summary = await digestFor(state, ctx, trip);
  return buildWorkerCompactionBlock({
    task: ctx.task, role: ctx.role, sessionId: ctx.sessionId, workspaceRoot: ctx.workspaceRoot,
    parentTabId: ctx.parentTabId, resultText: state.result.text ?? '',
    toolCalls: state.totalTools, thinking: state.lastThinking, isSynthesis,
    summary, contextTokens: state.usedTokens, contextWindow: ctx.nCtx,
  });
}

export { tripsOf } from './worker-context-compaction-context.js';