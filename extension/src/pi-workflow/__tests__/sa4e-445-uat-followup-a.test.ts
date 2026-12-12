/**
 * SA4E-445 — UAT FOLLOW-UP FIX BLUEPRINT (part a): U1, U2.
 */
import { describe, it, expect } from 'vitest';
import { TAB_A, TAB_B, TEST_WORKSPACE_ROOT } from '../../__tests__/peer/helpers.js';
import { settleRunningWorker } from '../peer/delegation-settle.js';
import { archivedStatusOf } from '../peer/peer-task-id.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import { peerError } from '../peer/errors.js';
import type { SendResult } from '../peer/types.js';
import { promptOf } from '../session-host/turn-executor-run.js';
import type { TurnState } from '../session-host/turn-executor-state.js';
import { useFollowupFixtures, openRun, armedHarness, runningResult, settleParallel } from './helpers/sa4e-445-followup-fixtures.js';

useFollowupFixtures();

const nudgeState = (over: Partial<TurnState> = {}): TurnState =>
  ({ tier: 'small', historyTokens: 0, tabId: undefined, ...over } as unknown as TurnState);
const LARGE = 'Hãy review toàn bộ project và tìm lỗi';

// ── U1 ───────────────────────────────────────────────────────────────────────
describe('U1 — a settled worker closes its run and stays readable', () => {
  it('closes the run FINISHED when the worker delivers (scope free again)', async () => {
    const h = armedHarness();
    openRun('run-u1-ok');
    h.tasks.setCompleted('t-late', '`e2e/src/cast.test.ts:10` — assertion cannot fail\nFINDINGS: 1');

    const out = await settleRunningWorker(runningResult({ runId: 'run-u1-ok' }), {
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: TEST_WORKSPACE_ROOT, round: 1, startedAt: Date.now(),
    });

    expect(out.status).toBe('fulfilled');
    expect(getAgentRuns().get('run-u1-ok')?.state).toBe('finished');
    expect(getAgentRuns().liveRunForScope('e2e/src')).toBeUndefined();
  });

  it('marks the run DEAD when the worker failed (scope free again)', async () => {
    const h = armedHarness();
    openRun('run-u1-dead');
    h.tasks.setFailed('t-late', peerError('PEER_003', 'worker crashed'));

    const out = await settleRunningWorker(runningResult({ runId: 'run-u1-dead' }), {
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: TEST_WORKSPACE_ROOT, round: 1, startedAt: Date.now(),
    });

    expect(out.status).toBe('rejected');
    expect(getAgentRuns().get('run-u1-dead')?.state).toBe('dead');
    expect(getAgentRuns().liveRunForScope('e2e/src')).toBeUndefined();
  });

  it('awaits the still-running workers in PARALLEL (no task expires mid-loop)', async () => {
    const h = armedHarness('t-1');
    h.tasks.create({
      taskId: 't-2', fromTabId: TAB_A, toTabId: TAB_B, message: 'review',
      mode: 'blocking', state: 'queued', createdAt: new Date().toISOString(),
    });
    h.tasks.setCompleted('t-1', 'e2e/src/a.test.ts:10 — ok\nFINDINGS: 1');
    h.tasks.setCompleted('t-2', 'e2e/src/b.test.ts:10 — ok\nFINDINGS: 1');

    const results = [
      runningResult({ taskId: 't-1', scope: 'e2e/src/a' }),
      runningResult({ taskId: 't-2', scope: 'e2e/src/b' }),
    ];
    const { results: out, maxActive } = await settleParallel(results, h);

    expect(out.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(maxActive).toBe(2);
  });

  it('answers peer_wait / peer_status from the registry after the task was dropped', () => {
    openRun('run-u1-gone', { taskId: 't-gone', state: 'finished' });

    const archived = archivedStatusOf('t-gone', TAB_A);
    expect(archived).toMatchObject({ state: 'completed', toTabId: TAB_B });

    // Owner check: a non-owner still gets PEER_008 (no existence oracle).
    expect(archivedStatusOf('t-gone', 'tab-other')).toBeUndefined();
    // A LIVE run is not archived — the bounded store still answers it.
    openRun('run-u1-live', { taskId: 't-live', state: 'running' });
    expect(archivedStatusOf('t-live', TAB_A)).toBeUndefined();
  });
});

// ── U2 ───────────────────────────────────────────────────────────────────────
describe('U2 — the delegation nudge is a FIRST-TURN decision', () => {
  it('still nudges the FIRST user turn of a large task', () => {
    expect(promptOf(nudgeState(), LARGE, 'user')).toContain('[PLANNING NUDGE');
  });

  it('does NOT nudge a continuation (historyTokens > 0)', () => {
    expect(promptOf(nudgeState({ historyTokens: 4_000 }), LARGE, 'user')).toBe(LARGE);
  });

  it('does NOT nudge a tab that already delegated', () => {
    openRun('run-u2', { parentTabId: 'tab-nudge', state: 'finished' });
    expect(promptOf(nudgeState({ tabId: 'tab-nudge' }), LARGE, 'user')).toBe(LARGE);
  });

  it('never nudges a peer turn', () => {
    expect(promptOf(nudgeState(), LARGE, 'peer')).toBe(LARGE);
  });
});
