/**
 * SA4E-411 (12-Factor P0-2/F7) — the model-initiated `ask_human` tool.
 * The parked question must be folded into the ThreadState (durable) and the
 * notification must never break the tool.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildAskHumanTool } from '../ask-human-tool.js';
import {
  threadStateOf, recordHumanQuestionAnswered, clearAllThreadStates,
} from '../../session-host/thread-state-ledger.js';
import type { PeerBus } from '../bus.js';

function makeBus(): PeerBus {
  return { emit: vi.fn() } as unknown as PeerBus;
}

describe('ask_human (P0-2)', () => {
  beforeEach(() => clearAllThreadStates());

  it('binds a structured schema (question + context + urgency + choices)', () => {
    const tool = buildAskHumanTool('tab-1', makeBus());
    expect(tool.name).toBe('ask_human');
    expect(tool.label).toBeTruthy();
    expect(tool.description).toContain('STRUCTURED');
    expect(tool.parameters).toBeTruthy();
    expect(typeof tool.execute).toBe('function');
  });

  it('parks the turn with waiting_for_human + a question id', async () => {
    const out = (await buildAskHumanTool('tab-1', makeBus()).execute('c1', {
      question: 'Deploy to staging?', context: 'tests green', urgency: 'high', choices: ['yes', 'no'],
    })) as { details: Record<string, unknown> };
    expect(out.details.status).toBe('waiting_for_human');
    expect(out.details.question).toBe('Deploy to staging?');
    expect(out.details.urgency).toBe('high');
    expect(String(out.details.questionId)).toMatch(/^hq-/);
  });

  it('FOLDS the question into the thread state (survives a reload)', async () => {
    const out = (await buildAskHumanTool('tab-1', makeBus()).execute('c1', {
      question: 'Which fix do we ship?', urgency: 'medium',
    })) as { details: { questionId: string } };
    const pending = threadStateOf('tab-1')?.pendingHumanQuestions ?? [];
    expect(pending).toHaveLength(1);
    expect(pending[0].questionId).toBe(out.details.questionId);
    expect(pending[0].question).toBe('Which fix do we ship?');
    expect(pending[0].urgency).toBe('medium');
    // Answering removes it — the state can settle.
    recordHumanQuestionAnswered('tab-1', out.details.questionId);
    expect(threadStateOf('tab-1')?.pendingHumanQuestions).toEqual([]);
  });

  it('emits the peer:progress notification for the UI', async () => {
    const bus = makeBus();
    await buildAskHumanTool('tab-1', bus).execute('c1', { question: 'Continue?' });
    expect(bus.emit).toHaveBeenCalledWith('peer:progress', expect.objectContaining({
      tabId: 'tab-1', message: expect.stringContaining('[HUMAN INPUT REQUESTED]'),
    }));
  });

  it('rejects an empty question with the PEER_010 envelope (never throws)', async () => {
    const out = (await buildAskHumanTool('tab-1', makeBus()).execute('c1', { question: '   ' })) as {
      details: { error: { code: string } };
    };
    expect(out.details.error.code).toBe('PEER_010');
    expect(threadStateOf('tab-1')?.pendingHumanQuestions ?? []).toHaveLength(0);
  });

  it('coerces an invalid urgency to medium instead of storing garbage', async () => {
    const out = (await buildAskHumanTool('tab-1', makeBus()).execute('c1', {
      question: 'q', urgency: 'catastrophic',
    })) as { details: { urgency: string } };
    expect(out.details.urgency).toBe('medium');
  });

  it('never lets a broken notification sink fail the tool', async () => {
    const bus = { emit: () => { throw new Error('no listener'); } } as unknown as PeerBus;
    const out = (await buildAskHumanTool('tab-1', bus).execute('c1', { question: 'q' })) as {
      details: { status: string };
    };
    expect(out.details.status).toBe('waiting_for_human');
  });
});
