/**
 * SA4E-445 — the PLANNING NUDGE ("PLAN FIRST, delegate narrow sub-tasks") is for
 * the coordinator only. A peer-delivered turn (worker task) must NOT receive it:
 * it contradicts the "EXECUTE NOW" framing and wastes ~100 tokens of a 16K window.
 */
import { describe, it, expect } from 'vitest';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { createSessionPromptTurn } from '../turn-executor.js';

const LARGE_TASK = 'review project and audit the whole backend, tìm lỗi';

function stubSession(calls: string[]) {
  return { subscribe: () => () => {}, prompt: async (t: string) => { calls.push(t); } };
}

describe('SA4E-445 nudge scope', () => {
  const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
  it('coordinator (user turn) still gets the nudge', async () => {
    const calls: string[] = [];
    const turn = createSessionPromptTurn(stubSession(calls), 'small', budget, () => undefined);
    await turn(LARGE_TASK);
    expect(calls[0]).toContain('PLANNING NUDGE');
  });
  it('peer worker turn (turnOrigin=peer) gets NO nudge and the task text is unchanged', async () => {
    const calls: string[] = [];
    const turn = createSessionPromptTurn(stubSession(calls), 'small', budget, () => undefined);
    await turn(LARGE_TASK, undefined, undefined, undefined, { turnOrigin: 'peer' });
    expect(calls[0]).not.toContain('PLANNING NUDGE');
    expect(calls[0]).not.toContain('peer_spawn');
    expect(calls[0]).toContain(LARGE_TASK);
  });
});
