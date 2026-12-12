/**
 * SA4E-445 fix #9 (c) — hard cap on `worker_findings_recall` calls per session.
 *
 * UAT 2026-11-27: the coordinator issued 20 recalls in ONE session without
 * gaining anything — the cap is enforced HOST-side (recall-budget.ts), after
 * the arguments are validated and BEFORE the KB is read.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildWorkerFindingsRecallTool } from '../worker-findings-tool.js';
import { setWorkerFindingsKb } from '../worker-findings-kb-port.js';
import { appendWorkerFindingsIndex } from '../../session-host/worker-findings-index.js';
import { consumeRecallCall, recallCallCount, recallCallLimit, resetRecallBudget } from '../recall-budget.js';
import { WORKER_MAX_RECALL_CALLS } from '../worker-budget.js';
import type { PeerBus } from '../bus.js';

const ENV_KEY = 'SDLC_RECALL_MAX_CALLS';
const busFor = (workspaceRoot: string) =>
  ({ deps: { registry: { getEntry: () => ({ workspaceRoot }) } } }) as unknown as PeerBus;
const decode = (res: unknown) => (res as { details: any }).details;

/** One index row of a session (the recall target). */
const ROW = { kbId: 5, role: 'dev-agent', scope: 's', round: 1, verifier: false, chars: 3, createdAt: 'x' };

describe('SA4E-445 fix #9 (c) — worker_findings_recall budget', () => {
  let savedEnv: string | undefined;
  let ws: string;

  beforeEach(() => {
    savedEnv = process.env[ENV_KEY];
    delete process.env[ENV_KEY];
    resetRecallBudget();
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-budget-'));
  });

  afterEach(() => {
    if (savedEnv === undefined) delete process.env[ENV_KEY];
    else process.env[ENV_KEY] = savedEnv;
    resetRecallBudget();
    setWorkerFindingsKb(undefined);
    fs.rmSync(ws, { recursive: true, force: true });
  });

  it('defaults to WORKER_MAX_RECALL_CALLS calls per session', () => {
    expect(recallCallLimit()).toBe(WORKER_MAX_RECALL_CALLS);
  });

  it('allows the first N calls and refuses the (N+1)-th with used + limit', () => {
    const limit = recallCallLimit();
    for (let i = 0; i < limit; i++) {
      const state = consumeRecallCall('tab-budget');
      expect(state.allowed).toBe(true);
      expect(state.used).toBe(i + 1);
    }
    const refused = consumeRecallCall('tab-budget');
    expect(refused.allowed).toBe(false);
    expect(refused.used).toBe(limit);
    expect(refused.limit).toBe(limit);
  });

  it('refuses the exhausted call without touching the KB', async () => {
    const callTool = vi.fn(async () => 'body of #5');
    setWorkerFindingsKb({ callTool });
    const tool = buildWorkerFindingsRecallTool('tab-budget', busFor(ws));
    for (let i = 0; i < recallCallLimit(); i++) await tool.execute('c1', { query: 'bugs' });
    appendWorkerFindingsIndex('tab-budget', ws, ROW);
    const out = decode(await tool.execute('c2', { query: 'bugs' }));
    expect(out.error.code).toBe('RECALL_BUDGET_EXHAUSTED');
    expect(out.details).toEqual({
      used: WORKER_MAX_RECALL_CALLS,
      limit: WORKER_MAX_RECALL_CALLS,
      hint: expect.stringContaining('STOP CALLING ANY TOOLS'),
    });
    expect(callTool).not.toHaveBeenCalled();
  });

  it('treats SDLC_RECALL_MAX_CALLS=0 as unlimited', () => {
    process.env[ENV_KEY] = '0';
    expect(recallCallLimit()).toBe(0);
    for (let i = 0; i < 50; i++) expect(consumeRecallCall('tab-unlimited').allowed).toBe(true);
    expect(recallCallCount('tab-unlimited')).toBe(50);
  });

  it('honours SDLC_RECALL_MAX_CALLS=3 (the 4th call is refused)', () => {
    process.env[ENV_KEY] = '3';
    expect(recallCallLimit()).toBe(3);
    for (let i = 0; i < 3; i++) expect(consumeRecallCall('tab-env').allowed).toBe(true);
    const refused = consumeRecallCall('tab-env');
    expect(refused.allowed).toBe(false);
    expect(refused.used).toBe(3);
    expect(refused.limit).toBe(3);
  });

  it('counts every session separately', () => {
    process.env[ENV_KEY] = '1';
    expect(consumeRecallCall('tab-a').allowed).toBe(true);
    expect(consumeRecallCall('tab-a').allowed).toBe(false);
    expect(consumeRecallCall('tab-b').allowed).toBe(true);
    expect(recallCallCount('tab-a')).toBe(1);
    expect(recallCallCount('tab-b')).toBe(1);
    expect(recallCallCount('tab-c')).toBe(0);
  });

  it('does not consume the budget for invalid arguments', async () => {
    process.env[ENV_KEY] = '1';
    const tool = buildWorkerFindingsRecallTool('tab-invalid', busFor(ws));
    const invalid = decode(await tool.execute('c1', { query: '   ' }));
    expect(invalid.error.code).toBe('PEER_010');
    expect(recallCallCount('tab-invalid')).toBe(0);
    const valid = decode(await tool.execute('c2', { query: 'bugs' }));
    expect(valid.error).toBeUndefined();
    expect(recallCallCount('tab-invalid')).toBe(1);
  });
});
