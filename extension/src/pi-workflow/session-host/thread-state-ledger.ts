/**
 * SA4E-411 (12-Factor P0-1) — the PRODUCER side of `ThreadState`.
 *
 * `thread-state.ts` defines the pure fold; this module owns the per-thread
 * accumulator the real producers write into:
 *
 *   - `ToolApprovalGate` onStateChange → approval_requested / approval_resolved
 *   - `peer_wait`                      → worker_waiting / worker_resolved
 *   - context + findings recall        → recall_selected
 *   - `ask_human`                      → human_question_asked / _answered
 *
 * The ledger is an in-process L1 mirror; the DURABLE source of truth is the
 * checkpoint (`PipelineState.threadState`) which `pi-workflow.ts` writes from
 * `threadStateOf()` on every turn and `resume()` seeds back from.
 *
 * Bounded by design: every collection is capped so a long-lived tab cannot
 * grow the fold without limit (oldest entries are dropped first).
 */
import {
  createEmptyThreadState,
  foldThreadState,
  parseThreadState,
  type PendingApprovalEntry,
  type PendingHumanQuestion,
  type ThreadEvent,
  type ThreadState,
  type WaitingWorkerEntry,
} from './thread-state.js';

/** Max entries kept per collection (oldest dropped first). */
export const MAX_PENDING_ENTRIES = 32;
/** Max recall selections kept (oldest dropped first). */
export const MAX_RECALL_ENTRIES = 128;

const ledgers = new Map<string, ThreadState>();

function capList<T>(list: readonly T[], max: number): T[] {
  return list.length > max ? list.slice(list.length - max) : [...list];
}

function capRecord(rec: Record<string, string>, max: number): Record<string, string> {
  const keys = Object.keys(rec);
  if (keys.length <= max) return rec;
  const keep = keys.slice(keys.length - max);
  const out: Record<string, string> = {};
  for (const k of keep) out[k] = rec[k];
  return out;
}

/** Apply ONE event to a thread's ledger state (no-op without a thread id). */
export function foldThreadEvent(threadId: string | undefined, event: ThreadEvent): void {
  if (!threadId) return;
  const prev = ledgers.get(threadId) ?? createEmptyThreadState();
  const next = foldThreadState(prev, event);
  ledgers.set(threadId, {
    ...next,
    pendingApprovals: capList(next.pendingApprovals, MAX_PENDING_ENTRIES),
    waitingWorkers: capList(next.waitingWorkers, MAX_WAITING_ENTRIES),
    pendingHumanQuestions: capList(next.pendingHumanQuestions, MAX_PENDING_ENTRIES),
    recallSelections: capRecord(next.recallSelections, MAX_RECALL_ENTRIES),
  });
}

const MAX_WAITING_ENTRIES = MAX_PENDING_ENTRIES;

/** The current in-memory state for a thread (undefined when nothing folded yet). */
export function threadStateOf(threadId: string | undefined): ThreadState | undefined {
  if (!threadId) return undefined;
  return ledgers.get(threadId);
}

/**
 * The state to persist: the live fold when one exists, else the value parsed
 * from the checkpoint (so a fresh process keeps the durable state until a new
 * event arrives).
 */
export function threadStateForCheckpoint(
  threadId: string | undefined,
  checkpointValue: unknown,
): ThreadState {
  const live = threadStateOf(threadId);
  if (live) return live;
  return parseThreadState(checkpointValue);
}

/** Seed a thread's ledger from a checkpoint (restore path). */
export function seedThreadState(threadId: string | undefined, raw: unknown): void {
  if (!threadId) return;
  ledgers.set(threadId, parseThreadState(raw));
}

/** Drop a thread's ledger (tab closed / new thread). */
export function clearThreadState(threadId: string | undefined): void {
  if (!threadId) return;
  ledgers.delete(threadId);
}

// ── Producer helpers (typed, so call sites stay readable) ───────────────────

export function recordApprovalRequested(
  threadId: string | undefined, entry: PendingApprovalEntry,
): void {
  foldThreadEvent(threadId, { type: 'approval_requested', entry });
}

export function recordApprovalResolved(threadId: string | undefined, toolUseId: string): void {
  foldThreadEvent(threadId, { type: 'approval_resolved', toolUseId });
}

export function recordWorkerWaiting(threadId: string | undefined, entry: WaitingWorkerEntry): void {
  foldThreadEvent(threadId, { type: 'worker_waiting', entry });
}

export function recordWorkerResolved(threadId: string | undefined, taskId: string): void {
  foldThreadEvent(threadId, { type: 'worker_resolved', taskId });
}

export function recordRecallSelected(threadId: string | undefined, key: string, value: string): void {
  foldThreadEvent(threadId, { type: 'recall_selected', key, value });
}

export function recordHumanQuestionAsked(
  threadId: string | undefined, entry: PendingHumanQuestion,
): void {
  foldThreadEvent(threadId, { type: 'human_question_asked', entry });
}

export function recordHumanQuestionAnswered(threadId: string | undefined, questionId: string): void {
  foldThreadEvent(threadId, { type: 'human_question_answered', questionId });
}

/** Test hook: drop every ledger entry. */
export function clearAllThreadStates(): void {
  ledgers.clear();
}
