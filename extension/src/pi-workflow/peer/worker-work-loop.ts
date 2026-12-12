/**
 * SA4E-445 — worker work loop (PUBLIC FACADE).
 *
 * An auto-spawned sub-agent must behave like a NORMAL agent: keep using tools
 * until the task is actually done, THEN report back to the parent — not stop
 * after a single tool call. The loop continues with a targeted prompt per stop
 * reason (intent-only / batch checkpoint / premature final report) and ends
 * with a synthesis turn whenever the worker stopped without a report.
 *
 * SA4E-445 fix #9 (gaps d/e): the worker budgets (time / files / findings)
 * are enforced by the HOST, not by a prompt instruction:
 *   - the time budget and the file budget stop the continuation loop and run
 *     the synthesis turn (the worker reports what it verified);
 *   - the finding budget condenses an over-long report (exactly ONE turn,
 *     with a fail-safe that keeps the original report when a condensation
 *     would drop a finding or a verdict).
 *
 * The implementation lives in the cohesive modules next to this file
 * (worker-work-loop-run.ts, -merge.ts, -budget.ts, -synthesis.ts, -types.ts)
 * so every file stays inside the repo standard (≤200 lines/file,
 * ≤20 lines/function). The public API is UNCHANGED — every caller keeps
 * importing from 'worker-work-loop.js'.
 */
export {
  MIN_WORKER_TOOL_CALLS,
  MAX_IDLE_CONTINUATIONS,
  MAX_CHECKPOINT_CONTINUES,
  shouldContinueWork,
  continuationPromptFor,
} from './worker-work-loop-policy.js';

export { runWorkerWorkLoop } from './worker-work-loop-run.js';

export { isIntentOnly, recoverPeerSendReport, stripLeadingIntentChatter } from './worker-intent-filter.js';

/** The worker prompt constants live in worker-prompts.ts (SA4E-445 fix #6). */
export {
  WORKER_BATCH_CONTINUE_PROMPT, WORKER_CONTINUATION_PROMPT, WORKER_HEADROOM_CONTINUE_PROMPT,
  WORKER_MORE_EVIDENCE_PROMPT, WORKER_SYNTHESIS_PROMPT, WORKER_VERIFY_FINDINGS_PROMPT,
} from './worker-prompts.js';

/** The ONE condensation turn of the finding budget (SA4E-445 fix #9, gap e). */
export { WORKER_CONDENSE_FINDINGS_PROMPT } from './worker-work-loop-synthesis.js';

export type {
  WorkerLoopSessionContext,
  WorkerTurnResult,
  WorkerFinalResult,
  WorkerPromptTurn,
} from './worker-work-loop-types.js';
