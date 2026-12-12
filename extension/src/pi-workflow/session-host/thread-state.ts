/**
 * SA4E-411 — 12-Factor P0-1: thread execution state folded into the checkpoint.
 *
 * A single pure `ThreadState` value captures the in-flight execution context
 * (pending approvals, waiting workers, recall selections) plus a monotonic
 * `lastEventSeq`. `foldThreadState` applies one event and returns a NEW state
 * (never mutates the input) so it is safe to replay during checkpoint restore.
 */
import { z } from 'zod';

export const PendingApprovalEntrySchema = z.object({
  toolUseId: z.string().min(1),
  // The gate's state-change snapshot does not carry the tool name, so the
  // ledger records what it knows ('' when the producer had none).
  toolName: z.string(),
  question: z.string(),
  requestedAt: z.number().int().nonnegative(),
});
export type PendingApprovalEntry = z.infer<typeof PendingApprovalEntrySchema>;

export const WaitingWorkerEntrySchema = z.object({
  taskId: z.string().min(1),
  role: z.string().min(1),
  scope: z.string(),
  round: z.number().int().nonnegative(),
});
export type WaitingWorkerEntry = z.infer<typeof WaitingWorkerEntrySchema>;

/**
 * SA4E-411 (12-Factor P0-2/F7) — a model-initiated human question parked by
 * `ask_human`. Kept in the thread so a reload can still show "we are waiting
 * for the human to answer X" instead of silently dropping the question.
 */
export const PendingHumanQuestionSchema = z.object({
  questionId: z.string().min(1),
  question: z.string().min(1),
  urgency: z.enum(['low', 'medium', 'high']).default('medium'),
  askedAt: z.number().int().nonnegative(),
});
export type PendingHumanQuestion = z.infer<typeof PendingHumanQuestionSchema>;

export const ThreadStateSchema = z.object({
  // Every field defaults so a PARTIAL checkpoint (older schema, hand-written
  // fixture, truncated write) still parses instead of being dropped wholesale.
  pendingApprovals: z.array(PendingApprovalEntrySchema).default([]),
  waitingWorkers: z.array(WaitingWorkerEntrySchema).default([]),
  pendingHumanQuestions: z.array(PendingHumanQuestionSchema).default([]),
  recallSelections: z.record(z.string(), z.string()).default({}),
  lastEventSeq: z.number().int().nonnegative().default(0),
});
export type ThreadState = z.infer<typeof ThreadStateSchema>;

/** A single state-mutating event folded into the thread state. */
export type ThreadEvent =
  | { type: 'approval_requested'; entry: PendingApprovalEntry }
  | { type: 'approval_resolved'; toolUseId: string }
  | { type: 'worker_waiting'; entry: WaitingWorkerEntry }
  | { type: 'worker_resolved'; taskId: string }
  | { type: 'recall_selected'; key: string; value: string }
  | { type: 'human_question_asked'; entry: PendingHumanQuestion }
  | { type: 'human_question_answered'; questionId: string };

/** Empty thread state (used as the fold seed and the schema default). */
export function createEmptyThreadState(): ThreadState {
  return {
    pendingApprovals: [], waitingWorkers: [], pendingHumanQuestions: [],
    recallSelections: {}, lastEventSeq: 0,
  };
}

/** Parse untrusted data into a ThreadState, falling back to empty on failure. */
export function parseThreadState(raw: unknown): ThreadState {
  const parsed = ThreadStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : createEmptyThreadState();
}

function upsertById<T>(list: T[], entry: T, idOf: (item: T) => string): T[] {
  const id = idOf(entry);
  const rest = list.filter((item) => idOf(item) !== id);
  return [...rest, entry];
}

function applyEvent(state: ThreadState, event: ThreadEvent): ThreadState {
  switch (event.type) {
    case 'approval_requested':
      return { ...state, pendingApprovals: upsertById(state.pendingApprovals, event.entry, (e) => e.toolUseId) };
    case 'approval_resolved':
      return { ...state, pendingApprovals: state.pendingApprovals.filter((e) => e.toolUseId !== event.toolUseId) };
    case 'worker_waiting':
      return { ...state, waitingWorkers: upsertById(state.waitingWorkers, event.entry, (e) => e.taskId) };
    case 'worker_resolved':
      return { ...state, waitingWorkers: state.waitingWorkers.filter((e) => e.taskId !== event.taskId) };
    case 'recall_selected':
      return { ...state, recallSelections: { ...state.recallSelections, [event.key]: event.value } };
    case 'human_question_asked':
      return { ...state, pendingHumanQuestions: upsertById(state.pendingHumanQuestions, event.entry, (e) => e.questionId) };
    case 'human_question_answered':
      return { ...state, pendingHumanQuestions: state.pendingHumanQuestions.filter((e) => e.questionId !== event.questionId) };
  }
}

/**
 * Pure fold: apply one event to the previous state and return a NEW state.
 * `lastEventSeq` is bumped by one on every applied event.
 */
export function foldThreadState(prev: ThreadState, event: ThreadEvent): ThreadState {
  const base = prev ?? createEmptyThreadState();
  return { ...applyEvent(base, event), lastEventSeq: base.lastEventSeq + 1 };
}