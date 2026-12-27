/**
 * The R7 report builder — the shipped shape + the R7 counters.
 *
 * TDD §10.2 (the shipped `BacklogDrainReport` is the base) + §7.4.4 (the R7
 * plan / report schema). The builder is READ-ONLY: it only measures.
 *
 * The `failedByClass` is measured AFTER the pass (the APPLY) so the
 * `duplicate_live` class of the moved rows is visible — the evidence must not
 * contradict itself (the classifier reads the RAW `error` text).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { measureBacklog, type BacklogMeasurement } from './backlog-measure.js';
import {
  countGlobalLiveWithoutHash, countLiveWithoutHashByProject,
  countLiveWithoutHashByTaskType, countPendingTasks,
} from './backlog-hash-global.js';
import type { ScopeAnalysis } from './backlog-hash-analysis.js';
import type { BacklogHashPass, BacklogHashReport, ScopeSummary } from './backlog-hash-report.js';
import type { DedupeIndexProbe, ResolvedDuplicateGroup } from './backlog-hash-types.js';

/** The declared policy — R7 never touches the `context_overflow` rows. */
export const R7_CONTEXT_OVERFLOW_POLICY =
  'the context_overflow rows are NOT touched by R7: the batch does NOT re-queue, '
  + 'so the token-estimator knob (KB_BACKLOG_ALLOW_CONTEXT_OVERFLOW) is NOT relevant';

/** The declared hash policy — recipe A, computed in Node. */
export const R7_HASH_POLICY =
  'content_hash = sha256(stableStringify(JSON.parse(payload))) — recipe A, computed in Node '
  + '(computeContentHashFromStored); an unparsable payload keeps the empty hash and stays outside the index';

/** The inputs of the report builder. */
export interface ReportInput {
  mode: 'PLAN' | 'APPLY';
  limit: number;
  budget: number;
  groupsResolved: ResolvedDuplicateGroup[];
  hashedRows: number;
  unhashableRows: number;
  probe: DedupeIndexProbe;
}

/** Build the report — READ-ONLY, it only measures. */
export async function buildReport(
  db: DatabaseAdapter,
  analysis: ScopeAnalysis,
  globalAnalysis: ScopeAnalysis,
  input: ReportInput,
): Promise<BacklogHashReport> {
  const measured = await measureBacklog(db, analysis.scope.projectScope, analysis.scope.taskTypes);
  const remaining = Math.max(0, analysis.duplicates.length - input.budget);
  const budgetExhausted = analysis.duplicates.length > input.budget;
  const ctx: BuildContext = { analysis, input, remaining, budgetExhausted };
  return {
    ...drainFields(ctx, measured),
    ...analysisFields(ctx),
    ...(await globalFields(db, globalAnalysis)),
    contextOverflowPolicy: R7_CONTEXT_OVERFLOW_POLICY,
    hashPolicy: R7_HASH_POLICY,
    probe: input.probe,
  };
}
/** The inputs shared by the report sections. */
interface BuildContext {
  analysis: ScopeAnalysis;
  input: ReportInput;
  remaining: number;
  budgetExhausted: boolean;
}
/** The `BacklogDrainReport` part: the measurement plus the single dead-letter pass of the run. */
function drainFields(ctx: BuildContext, measured: BacklogMeasurement) {
  const { analysis, input, remaining, budgetExhausted } = ctx;
  return {
    mode: input.mode,
    projectScope: analysis.scope.projectScope,
    taskTypes: analysis.scope.taskTypes,
    passes: [buildPass(analysis, input, remaining, budgetExhausted)],
    requeued: 0, deadLettered: input.budget, skippedTerminal: 0,
    skippedContextOverflow: 0, skippedDuplicateLive: 0, skippedUnhashable: input.unhashableRows,
    ...measured,
    duplicateLiveTasks: input.mode === 'APPLY' ? remaining : analysis.duplicates.length,
    candidates: {
      scanned: analysis.rows.length,
      actionable: analysis.duplicates.length,
      skippedContextOverflow: 0,
      scanTruncated: budgetExhausted,
      byClass: { duplicate_live: analysis.duplicates.length },
    },
    allowContextOverflow: false,
  };
}
/** The hash-report part computed from the scope analysis. */
function analysisFields(ctx: BuildContext) {
  const { analysis, input, remaining, budgetExhausted } = ctx;
  return {
    scanned: analysis.rows.length,
    ...groupCounts(analysis),
    duplicateEntryGroups: analysis.duplicateEntryGroups,
    multiRowEntryGroups: analysis.multiRowEntryGroups,
    unclassifiedMultiRowGroups: Math.max(
      0, analysis.multiRowEntryGroups - analysis.duplicateEntryGroups - analysis.selfResolvingPairs.length,
    ),
    ...resolutionFields(input, remaining),
    selfResolvingPairs: analysis.selfResolvingPairs.length,
    selfResolvingPairDetails: analysis.selfResolvingPairs,
    budgetExhausted,
    nextAttemptRequired: remaining > 0 || budgetExhausted,
    groupsResolved: input.groupsResolved,
    hardStopGroups: analysis.hardStops,
  };
}
/** What the run resolved/hashed and what is left. */
function resolutionFields(input: ReportInput, remaining: number) {
  return {
    resolvedDuplicates: input.budget,
    remainingDuplicateGroups: remaining,
    hashedRows: input.hashedRows,
    hashed: input.hashedRows,
    unhashable: input.unhashableRows,
  };
}
/** The live-row / duplicate-group counters of one analysis. */
function groupCounts(analysis: ScopeAnalysis) {
  return {
    liveRows: analysis.rows.length,
    canonicalGroups: analysis.groups.length,
    duplicateGroups: analysis.duplicates.length,
    duplicateRows: analysis.duplicates.reduce((sum, group) => sum + group.rows.length, 0),
  };
}
/** The database-wide part: the global scope summary and the live-without-hash counts. */
async function globalFields(db: DatabaseAdapter, globalAnalysis: ScopeAnalysis) {
  return {
    globalScope: summarize(globalAnalysis),
    globalLiveRowsWithoutHash: await countGlobalLiveWithoutHash(db),
    globalLiveRowsWithoutHashByProject: await countLiveWithoutHashByProject(db),
    globalLiveRowsWithoutHashByTaskType: await countLiveWithoutHashByTaskType(db),
    pendingTasksRowCount: await countPendingTasks(db),
  };
}
/** The summary of one view of the live rows. */
function summarize(analysis: ScopeAnalysis): ScopeSummary {
  return {
    liveRows: analysis.rows.length,
    canonicalGroups: analysis.groups.length,
    duplicateGroups: analysis.duplicates.length,
    duplicateRows: analysis.duplicates.reduce((sum, group) => sum + group.rows.length, 0),
    multiRowEntryGroups: analysis.multiRowEntryGroups,
    selfResolvingPairs: analysis.selfResolvingPairs.length,
    hardStopGroupCount: analysis.hardStops.length,
    hardStopGroups: analysis.hardStops,
  };
}

/** The projection of the single pass of the run. */
function buildPass(
  analysis: ScopeAnalysis, input: ReportInput, remaining: number, budgetExhausted: boolean,
): BacklogHashPass {
  return {
    pass: 1,
    scanned: analysis.rows.length,
    resolvedDuplicates: input.budget,
    hashedRows: input.hashedRows,
    skippedUnhashable: input.unhashableRows,
    remainingDuplicateGroups: remaining,
    budgetExhausted,
    requeued: 0,
    deadLettered: input.budget,
    skippedTerminal: 0,
    skippedContextOverflow: 0,
    skippedDuplicateLive: 0,
    byClass: { duplicate_live: input.budget },
  };
}
