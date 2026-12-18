/**
 * SA4E-454 dot 8.7.17 — the coordinator FOLLOWS a worker until it DELIVERS.
 *
 * User: "Coordinator phải follow với worker cho đến khi các worker cung cấp kết
 * quả … sau 14 lần coordinator tự tổng hợp báo cáo luôn, kết quả có chất lượng
 * không?" A transient death (rate limit / timeout / network) must NOT abandon a
 * scope after 2 tries — it gets the larger follow-until-delivered budget; only
 * a DETERMINISTIC death (circuit-breaker / overflow) abandons early.
 */
import { describe, it, expect } from 'vitest';
import { mayRecreate } from '../scope-ownership.js';
import {
  MAX_TRANSIENT_DEATHS_PER_SCOPE, MAX_CONSECUTIVE_DEATHS_PER_SCOPE, MAX_DELEGATION_ROUNDS,
} from '../constants.js';
import { nextRoundSpecs } from '../delegation-round-policy.js';
import type { AgentRunRegistry } from '../agent-runs.js';
import type { DelegationRound } from '../delegation-rounds.js';
import type { ParallelWorkerResult } from '../types.js';

const reg = (deaths: number): AgentRunRegistry => ({
  deathCount: () => deaths,
  filesForScope: () => [],
  liveRunForScope: () => undefined,
} as unknown as AgentRunRegistry);

const spec = { scope: 'src/x', title: 'dev-agent → src/x', role: 'dev-agent', attempt: 1 };
const dead = (error: string): ParallelWorkerResult => ({
  workerId: 'w1', role: 'dev-agent', title: spec.title, status: 'rejected',
  output: '', error, evidenceIds: [],
});
const round = (res: ParallelWorkerResult): DelegationRound => ({ round: 1, specs: [spec], results: [res] });

describe('dot 8.7.17 — follow-until-delivered death budgets', () => {
  it('the transient budget is larger than the deterministic one', () => {
    expect(MAX_TRANSIENT_DEATHS_PER_SCOPE).toBeGreaterThan(MAX_CONSECUTIVE_DEATHS_PER_SCOPE);
    expect(MAX_CONSECUTIVE_DEATHS_PER_SCOPE).toBe(2);
  });

  it('a transient death is followed up to 5 recreates, then abandoned', () => {
    expect(mayRecreate(reg(4), 'src/x', MAX_TRANSIENT_DEATHS_PER_SCOPE)).toBe(true);
    expect(mayRecreate(reg(5), 'src/x', MAX_TRANSIENT_DEATHS_PER_SCOPE)).toBe(false);
  });

  it('a deterministic death still abandons at 2', () => {
    expect(mayRecreate(reg(1), 'src/x', MAX_CONSECUTIVE_DEATHS_PER_SCOPE)).toBe(true);
    expect(mayRecreate(reg(2), 'src/x', MAX_CONSECUTIVE_DEATHS_PER_SCOPE)).toBe(false);
  });

  it('nextRoundSpecs recreates a transient-dead scope (budget 5) but not a deterministic one', () => {
    const transient = nextRoundSpecs(round(dead('HTTP 429 Too Many Requests')), { registry: reg(4) });
    expect(transient).toHaveLength(1); // recreated (4 < 5)
    const transientExhausted = nextRoundSpecs(round(dead('HTTP 429 Too Many Requests')), { registry: reg(6) });
    expect(transientExhausted).toHaveLength(0); // 6 >= 5 → abandoned
    const deterministic = nextRoundSpecs(round(dead('REPETITIVE_TOOL_LOOP: doom')), { registry: reg(2) });
    expect(deterministic).toHaveLength(0); // 2 >= 2 → abandoned
  });

  it('MAX_DELEGATION_ROUNDS leaves room to follow a transient scope (>= 6)', () => {
    expect(MAX_DELEGATION_ROUNDS).toBeGreaterThanOrEqual(6);
  });
});