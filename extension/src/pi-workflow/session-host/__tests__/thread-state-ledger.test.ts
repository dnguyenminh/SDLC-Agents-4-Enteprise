/**
 * SA4E-411 (12-Factor P0-1) — thread-state ledger (the PRODUCER side).
 *
 * Verifies the fold semantics the checkpoint depends on: approvals requested/
 * resolved, workers waiting/resolved, recall selections, human questions,
 * bounded growth, seed/restore from a checkpoint, and the no-thread-id no-op.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearAllThreadStates, foldThreadEvent, threadStateOf, threadStateForCheckpoint,
  seedThreadState, recordApprovalRequested, recordApprovalResolved,
  recordWorkerWaiting, recordWorkerResolved, recordRecallSelected,
  recordHumanQuestionAsked, recordHumanQuestionAnswered,
  MAX_PENDING_ENTRIES, MAX_RECALL_ENTRIES,
} from '../thread-state-ledger.js';

const T = 'tab-1';

describe('SA4E-411 thread-state ledger (P0-1)', () => {
  beforeEach(() => clearAllThreadStates());

  it('folds an approval request then its resolution', () => {
    recordApprovalRequested(T, { toolUseId: 'tc-1', toolName: 'bash', question: '', requestedAt: 1 });
    expect(threadStateOf(T)?.pendingApprovals.map((p) => p.toolUseId)).toEqual(['tc-1']);
    recordApprovalResolved(T, 'tc-1');
    expect(threadStateOf(T)?.pendingApprovals).toEqual([]);
    expect(threadStateOf(T)?.lastEventSeq).toBe(2);
  });

  it('folds worker waiting/resolved and keeps the role', () => {
    recordWorkerWaiting(T, { taskId: 't-1', role: 'DEV', scope: 'backend/', round: 1 });
    expect(threadStateOf(T)?.waitingWorkers).toEqual([{ taskId: 't-1', role: 'DEV', scope: 'backend/', round: 1 }]);
    recordWorkerResolved(T, 't-1');
    expect(threadStateOf(T)?.waitingWorkers).toEqual([]);
  });

  it('folds recall selections into the map (replayable LLM decision)', () => {
    recordRecallSelected(T, '42', 'chunk-1');
    recordRecallSelected(T, '43', 'chunk-2');
    expect(threadStateOf(T)?.recallSelections).toEqual({ '42': 'chunk-1', '43': 'chunk-2' });
  });

  it('folds a parked human question and its answer (P0-2)', () => {
    recordHumanQuestionAsked(T, { questionId: 'hq-1', question: 'deploy?', urgency: 'high', askedAt: 5 });
    expect(threadStateOf(T)?.pendingHumanQuestions.map((q) => q.questionId)).toEqual(['hq-1']);
    recordHumanQuestionAnswered(T, 'hq-1');
    expect(threadStateOf(T)?.pendingHumanQuestions).toEqual([]);
  });

  it('upserts by id — a re-request replaces instead of duplicating', () => {
    recordApprovalRequested(T, { toolUseId: 'tc-1', toolName: 'bash', question: '', requestedAt: 1 });
    recordApprovalRequested(T, { toolUseId: 'tc-1', toolName: 'bash', question: '', requestedAt: 2 });
    expect(threadStateOf(T)?.pendingApprovals).toHaveLength(1);
    expect(threadStateOf(T)?.lastEventSeq).toBe(2);
  });

  it('is bounded — oldest entries are dropped, newest kept', () => {
    for (let i = 0; i < MAX_PENDING_ENTRIES + 5; i++) {
      recordApprovalRequested(T, { toolUseId: `tc-${i}`, toolName: 'bash', question: '', requestedAt: i });
    }
    const ids = threadStateOf(T)!.pendingApprovals.map((p) => p.toolUseId);
    expect(ids).toHaveLength(MAX_PENDING_ENTRIES);
    // The 5 OLDEST (tc-0..tc-4) are gone; everything from tc-5 onwards survives.
    expect(ids[0]).toBe('tc-5');
    expect(ids.at(-1)).toBe(`tc-${MAX_PENDING_ENTRIES + 4}`);
    expect(ids).not.toContain('tc-0');
  });

  it('bounds recall selections too', () => {
    for (let i = 0; i < MAX_RECALL_ENTRIES + 3; i++) recordRecallSelected(T, String(i), 'v');
    const sel = threadStateOf(T)!.recallSelections;
    expect(Object.keys(sel)).toHaveLength(MAX_RECALL_ENTRIES);
    expect(sel['0']).toBeUndefined();
    expect(sel[String(MAX_RECALL_ENTRIES + 2)]).toBe('v');
  });

  it('is a no-op without a thread id (fail-safe, never throws)', () => {
    expect(() => recordApprovalRequested(undefined, { toolUseId: 'x', toolName: '', question: '', requestedAt: 1 })).not.toThrow();
    expect(() => recordWorkerResolved(undefined, 't')).not.toThrow();
    expect(threadStateOf(undefined)).toBeUndefined();
  });

  it('checkpoint falls back to the parsed checkpoint value when the ledger is cold', () => {
    const checkpoint = { pendingApprovals: [{ toolUseId: 'tc-9', toolName: 'bash', question: '', requestedAt: 7 }] };
    const out = threadStateForCheckpoint('cold-tab', checkpoint);
    expect(out.pendingApprovals.map((p) => p.toolUseId)).toEqual(['tc-9']);
    expect(out.pendingHumanQuestions).toEqual([]); // zod default for old checkpoints
  });

  it('checkpoint prefers the live fold over the checkpoint value', () => {
    recordWorkerWaiting(T, { taskId: 't-live', role: 'DEV', scope: '', round: 0 });
    const stale = { pendingApprovals: [{ toolUseId: 'tc-stale', toolName: '', question: '', requestedAt: 0 }] };
    expect(threadStateForCheckpoint(T, stale).waitingWorkers.map((w) => w.taskId)).toEqual(['t-live']);
  });

  it('seeds from a checkpoint and keeps folding on top', () => {
    const checkpoint = {
      pendingApprovals: [{ toolUseId: 'tc-keep', toolName: 'bash', question: '', requestedAt: 1 }],
      lastEventSeq: 4,
    };
    seedThreadState(T, checkpoint);
    expect(threadStateOf(T)?.pendingApprovals.map((p) => p.toolUseId)).toEqual(['tc-keep']);
    recordApprovalResolved(T, 'tc-keep');
    expect(threadStateOf(T)?.pendingApprovals).toEqual([]);
    expect(threadStateOf(T)?.lastEventSeq).toBe(5);
  });

  it('never leaks across threads', () => {
    recordWorkerWaiting('tab-a', { taskId: 't-a', role: 'DEV', scope: '', round: 0 });
    recordWorkerWaiting('tab-b', { taskId: 't-b', role: 'QA', scope: '', round: 0 });
    expect(threadStateOf('tab-a')?.waitingWorkers.map((w) => w.taskId)).toEqual(['t-a']);
    expect(threadStateOf('tab-b')?.waitingWorkers.map((w) => w.taskId)).toEqual(['t-b']);
  });

  it('rejects garbage on seed (parse fallback → empty, never throws)', () => {
    seedThreadState(T, { pendingApprovals: 'not-an-array', lastEventSeq: -5 });
    expect(threadStateOf(T)).toEqual({
      pendingApprovals: [], waitingWorkers: [], pendingHumanQuestions: [],
      recallSelections: {}, lastEventSeq: 0,
    });
  });

  it('foldThreadEvent accepts the raw event form too', () => {
    foldThreadEvent(T, { type: 'recall_selected', key: 'k', value: 'v' });
    expect(threadStateOf(T)?.recallSelections).toEqual({ k: 'v' });
  });
});
