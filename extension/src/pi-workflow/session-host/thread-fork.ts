/**
 * SA4E-445 (12-Factor F12) — THREAD FORK.
 *
 * A thread is a fold of events; forking copies a PREFIX of the thread into a
 * NEW thread id so an agent can branch from a point without mutating the
 * original. The fork is a pure function over the persisted state.
 */
import { v4 as uuidv4 } from 'uuid';
import type { PipelineState } from '../types/pi-workflow-state.js';

/** The outcome of one fork. */
export interface ForkResult {
  newThreadId: string;
  prefix: PipelineState;
}

/** Fork `source` at `uptoSeq` messages into a new thread (pure). */
export function forkThread(source: PipelineState, uptoSeq: number): ForkResult {
  const newThreadId = `fork-${uuidv4()}`;
  const total = source.chatHistory?.length ?? 0;
  const n = Math.max(0, Math.min(Math.floor(uptoSeq), total));
  const prefix: PipelineState = {
    ...source,
    threadId: newThreadId,
    chatHistory: (source.chatHistory ?? []).slice(0, n),
  };
  // SA4E-411 P2-A: in-flight execution state belongs to the SOURCE thread.
  // Copying it would duplicate pending approvals / waiting workers / parked
  // human questions into two threads that can never both settle them, and
  // `lastEventSeq` is an EVENT counter (not a message index) — it must not be
  // rewritten from `n`. The fork therefore carries the conversation history
  // only; the ledger for the new thread starts empty.
  if (source.threadState) {
    prefix.threadState = {
      ...source.threadState,
      pendingApprovals: [],
      waitingWorkers: [],
      pendingHumanQuestions: [],
      recallSelections: {},
    };
  }
  return { newThreadId, prefix };
}