/**
 * SA4E-445 (live session 01a2aea7) — the LLM Coordinator owns the workflow
 * decision. `buildTurnPlan()` must NOT auto-delegate before the LLM runs;
 * only an EXPLICIT `preservedAutoDelegation` (overflow retry) is honoured.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', () => ({
  workspace: { getConfiguration: vi.fn(() => ({ get: (_k: string, d: unknown) => d, update: vi.fn(async () => undefined) })) },
  window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) },
}));
vi.mock('../../../debug-logger', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import { buildTurnPlan } from '../adapter-session-turn-loop';

describe('buildTurnPlan — no pre-turn auto-delegation hijacking', () => {
  it('does NOT call ctx.maybeAutoDelegate before the LLM runs', async () => {
    const maybeAutoDelegate = vi.fn(async () => '[AUTO-DELEGATION] hijacked');
    const own = new AbortController().signal;
    const plan = await buildTurnPlan(
      { maybeAutoDelegate } as never,
      { chatInput: 'fix the golden bug', turnStreamId: 's1', abortSignal: own } as never,
      'tab-1',
    );
    expect(maybeAutoDelegate).not.toHaveBeenCalled();
    expect(plan.autoDelegation).toBeUndefined();
    expect(plan.effectivePrompt).toContain('fix the golden bug');
    expect(plan.effectivePrompt).not.toContain('[AUTO-DELEGATION]');
  });

  it('Vietnamese direct turns stay locked to Vietnamese via coordinatorLanguageLine', async () => {
    const maybeAutoDelegate = vi.fn(async () => undefined);
    const plan = await buildTurnPlan(
      { maybeAutoDelegate } as never,
      { chatInput: 'phối hợp team sửa lỗi này', turnStreamId: 's2', abortSignal: new AbortController().signal } as never,
      'tab-vn',
    );
    expect(maybeAutoDelegate).not.toHaveBeenCalled();
    expect(plan.effectivePrompt).toContain('[REPORT LANGUAGE] VIETNAMESE');
    expect(plan.effectivePrompt).toContain('phối hợp team sửa lỗi này');
  });

  it('preserves an EXPLICIT overflow-retry summary and does not add a language line', async () => {
    const maybeAutoDelegate = vi.fn(async () => 'never called');
    const summary = '[AUTO-DELEGATION] preserved retry summary';
    const plan = await buildTurnPlan(
      { maybeAutoDelegate } as never,
      {
        chatInput: 'audit this', turnStreamId: 's3', abortSignal: new AbortController().signal,
        preservedAutoDelegation: summary,
      } as never,
      'tab-retry',
    );
    expect(maybeAutoDelegate).not.toHaveBeenCalled();
    expect(plan.autoDelegation).toBe(summary);
    expect(plan.effectivePrompt).toContain(summary);
    expect(plan.effectivePrompt).not.toContain('[REPORT LANGUAGE]');
  });
});
