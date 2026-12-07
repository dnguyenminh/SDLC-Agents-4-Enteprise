/**
 * SA4E-411 (12-Factor P2-2) — GOLDEN PROMPT TESTS.
 *
 * The worker continuation prompts and the router (strategy-decider) system
 * prompt are CONTRACTS: small changes to the wording silently change worker
 * behaviour (the SA4E-445 lesson — a footer said "use ls" while the round
 * spec said "use code_search", and the worker followed the footer).
 *
 * These snapshots freeze the EXACT text. When a prompt is intentionally
 * changed, the author MUST re-run with `-u` and review the diff — an
 * accidental edit fails the build instead of shipping a silent regression.
 */
import { describe, it, expect } from 'vitest';
import { WORKER_PROMPTS } from '../worker-prompts.js';
import { buildStrategyMessages } from '../strategy-decider-prompt.js';

describe('worker prompt golden (P2-2)', () => {
  it('continuation prompt is frozen', () => {
    expect(WORKER_PROMPTS.continuation).toMatchSnapshot();
  });

  it('verify-findings prompt is frozen', () => {
    expect(WORKER_PROMPTS.verifyFindings).toMatchSnapshot();
  });

  it('more-evidence prompt is frozen', () => {
    expect(WORKER_PROMPTS.moreEvidence).toMatchSnapshot();
  });

  it('batch-continue prompt is frozen', () => {
    expect(WORKER_PROMPTS.batchContinue).toMatchSnapshot();
  });

  it('headroom-continue prompt is frozen', () => {
    expect(WORKER_PROMPTS.headroomContinue).toMatchSnapshot();
  });

  it('synthesis prompt is frozen', () => {
    expect(WORKER_PROMPTS.synthesis).toMatchSnapshot();
  });

  it('every worker prompt ends with the FINDINGS protocol sentinel', () => {
    for (const text of Object.values(WORKER_PROMPTS)) {
      expect(text).toContain('FINDINGS: <number>');
    }
  });
});

describe('router prompt golden (P2-2)', () => {
  it('strategy-decider system prompt is frozen', () => {
    const [system] = buildStrategyMessages('fix the build', 'backend/\nextension/');
    expect(system?.role).toBe('system');
    expect(system?.content).toMatchSnapshot();
  });

  it('strategy-decider user prompt is frozen for a fixed input', () => {
    const [, user] = buildStrategyMessages('fix the build', 'backend/\nextension/');
    expect(user?.role).toBe('user');
    expect(user?.content).toMatchSnapshot();
  });
});