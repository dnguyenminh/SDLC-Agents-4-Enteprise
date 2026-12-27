/**
 * The worker decides WHEN to stop from rules (no hard-coded wall clock):
 * every task carries the STOP RULES, every continuation carries the
 * [BUDGET STATUS] line, and the default time budget is disabled.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('vscode', () => ({}));
import { STOP_RULES_MARKER, budgetStatusLine, stopRulesFor } from '../worker-stop-rules.js';
import { wrapPeerTaskPrompt } from '../envelope.js';
import { workerBudgetLimits, verifierBudgetLimits } from '../worker-budget.js';
import { budgetStop } from '../worker-work-loop-budget.js';

const header = { fromTabId: 'coord', fromAgentName: 'sm', fromRole: 'sm-agent', taskId: 't-1', sentAt: 'now' } as never;
/** A loop state with `n` distinct files read and `used` tokens. */
function state(n: number, used?: number) {
  const toolCalls = Array.from({ length: n }, (_, i) => ({ arguments: { file_path: `backend/src/f${i}.ts` } }));
  return { result: { toolCalls, usedTokens: used }, usedTokens: used, totalTools: n } as never;
}

describe('worker STOP RULES', () => {
  afterEach(() => { delete process.env.SDLC_WORKER_TIME_BUDGET_MIN; });

  it('a manual peer_spawn_tab task (no budget text) gets the rules from the envelope', () => {
    const wrapped = wrapPeerTaskPrompt(header, 'Produce a refactor plan for backend/src.');
    expect(wrapped).toContain(STOP_RULES_MARKER);
    expect(wrapped).toContain('NO PROGRESS');
  });

  it('the rules are not duplicated when the task already carries them', () => {
    expect(stopRulesFor(`do X\n${STOP_RULES_MARKER} — …`)).toEqual([]);
  });

  it('the status line says "continue" below the wrap-up threshold, "STOP" at it', () => {
    expect(budgetStatusLine(state(3, 4000), { nCtx: 32768 } as never)).toMatch(/files read: 3\/\d+.*continue only if/);
    expect(budgetStatusLine(state(16, 4000), { nCtx: 32768 } as never)).toContain('STOP exploring now');
    expect(budgetStatusLine(state(2, 22000), { nCtx: 32768 } as never)).toContain('STOP exploring now');
  });

  it('the default time budget is disabled: no time stop after hours of work', () => {
    expect(workerBudgetLimits().timeMs).toBe(0);
    expect(verifierBudgetLimits().timeMs).toBe(0);
    const startedAt = Date.now() - 3 * 60 * 60_000;
    expect(budgetStop(startedAt, { toolCalls: [] } as never, { nCtx: 32768 } as never)).toBeUndefined();
  });

  it('the env override still re-enables a time budget (ops opt-in)', () => {
    process.env.SDLC_WORKER_TIME_BUDGET_MIN = '30';
    expect(workerBudgetLimits().timeMs).toBe(30 * 60_000);
  });
});
