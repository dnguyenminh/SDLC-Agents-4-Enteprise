/**
 * SA4E-445 fix #7 — the `peer_agents` tool: every agent can query the state
 * of every other agent run (the user's explicit requirement).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildAgentStateTool, toAgentStateRow } from '../agent-state-tool.js';
import { getAgentRuns, resetAgentRuns, type AgentRun } from '../agent-runs.js';

const parse = (res: unknown): any => JSON.parse((res as { content: Array<{ text: string }> }).content[0].text);

/** Build a run for the registry. */
function makeRun(over: Partial<AgentRun> = {}): AgentRun {
  return {
    runId: 'run-1',
    tabId: 'tab-1',
    parentTabId: 'tab-parent',
    role: 'qa-agent',
    scope: 'e2e/src',
    title: 'qa-agent → e2e/src',
    round: 1,
    attempt: 1,
    state: 'running',
    startedAt: new Date().toISOString(),
    filesCovered: ['a.ts'],
    ...over,
  };
}

describe('peer_agents — the queryable agent state', () => {
  beforeEach(() => resetAgentRuns());
  afterEach(() => resetAgentRuns());

  it('lists the runs of the calling coordinator', async () => {
    getAgentRuns().open(makeRun());
    getAgentRuns().open(makeRun({ runId: 'run-2', parentTabId: 'other-parent', scope: 'backend/src' }));
    const res = await buildAgentStateTool('tab-parent').execute('c1', {});
    const body = parse(res);
    expect(body.count).toBe(1);
    expect(body.agents[0].scope).toBe('e2e/src');
  });

  it('includes other coordinators with all=true', async () => {
    getAgentRuns().open(makeRun());
    getAgentRuns().open(makeRun({ runId: 'run-2', parentTabId: 'other-parent', scope: 'backend/src' }));
    const res = await buildAgentStateTool('tab-parent').execute('c1', { all: true });
    expect(parse(res).count).toBe(2);
  });

  it('filters by scope', async () => {
    getAgentRuns().open(makeRun());
    getAgentRuns().open(makeRun({ runId: 'run-2', scope: 'backend/src' }));
    const res = await buildAgentStateTool('tab-parent').execute('c1', { all: true, scope: 'backend/src' });
    const body = parse(res);
    expect(body.count).toBe(1);
    expect(body.agents[0].scope).toBe('backend/src');
  });

  it('exposes the state, the attempt and the live flag', async () => {
    getAgentRuns().open(makeRun({ attempt: 2, state: 'dead' }));
    const res = await buildAgentStateTool('tab-parent').execute('c1', {});
    const row = parse(res).agents[0];
    expect(row.state).toBe('dead');
    expect(row.alive).toBe(false);
    expect(row.attempt).toBe(2);
    expect(row.filesCovered).toBe(1);
  });

  it('tells the model NOT to spawn a second worker for a live scope', async () => {
    getAgentRuns().open(makeRun());
    const res = await buildAgentStateTool('tab-parent').execute('c1', {});
    const body = parse(res);
    expect(body.alive).toBe(1);
    expect(body.hint).toContain('NO live owner');
  });

  it('flattens a run into a safe row (no raw paths)', () => {
    const row = toAgentStateRow(makeRun({ error: 'x'.repeat(500) }));
    expect(row.error!.length).toBeLessThanOrEqual(200);
    expect(row.durationSec).toBeGreaterThanOrEqual(0);
  });
});
