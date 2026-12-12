/**
 * SA4E-445 Bug #3 — failure category classification and safe summaries.
 * The coordinator must see WHY a worker failed (circuit-breaker vs context
 * overflow vs unknown) so it can change strategy before retrying, instead of
 * guessing from a generic "session turn failed" message.
 */
import { describe, it, expect, vi } from 'vitest';
import { makeHarness, metaFor, TAB_A, TAB_B, flushTurn } from '../../../__tests__/peer/helpers.js';
import type { PeerTurnSettledEvent, SendResult } from '../types.js';
import {
  classifyFailure,
  categorySummary,
  isCircuitBreaker,
  REPETITIVE_TOOL_LOOP_MESSAGE,
  REPETITIVE_EMPTY_SEARCH_MESSAGE,
  REPETITIVE_TOOL_FAILURE_MESSAGE,
} from '../failure-category.js';

describe('classifyFailure', () => {
  it('maps REPETITIVE_TOOL_LOOP to CIRCUIT_BREAKER_REPETITIVE_LOOP', () => {
    expect(classifyFailure(REPETITIVE_TOOL_LOOP_MESSAGE)).toBe('CIRCUIT_BREAKER_REPETITIVE_LOOP');
  });

  it('maps REPETITIVE_EMPTY_SEARCH to CIRCUIT_BREAKER_EMPTY_SEARCH', () => {
    expect(classifyFailure(REPETITIVE_EMPTY_SEARCH_MESSAGE)).toBe('CIRCUIT_BREAKER_EMPTY_SEARCH');
  });

  it('maps REPETITIVE_TOOL_FAILURE to CIRCUIT_BREAKER_TOOL_FAILURE', () => {
    expect(classifyFailure(REPETITIVE_TOOL_FAILURE_MESSAGE)).toBe('CIRCUIT_BREAKER_TOOL_FAILURE');
  });

  it('maps truncation guard messages to CIRCUIT_BREAKER_TRUNCATION', () => {
    expect(classifyFailure('Turn aborted: 3 consecutive oversized tool calls')).toBe('CIRCUIT_BREAKER_TRUNCATION');
  });

  it('maps exceed_context_size_error to CONTEXT_OVERFLOW', () => {
    expect(classifyFailure('exceed_context_size_error: 18515 > 16384')).toBe('CONTEXT_OVERFLOW');
  });

  it('maps PI_ governance messages to GOVERNANCE_BUDGET', () => {
    expect(classifyFailure('PI_BUDGET_EXCEEDED tokens 200000 > 150000')).toBe('GOVERNANCE_BUDGET');
  });

  it('maps governance keywords to GOVERNANCE_BUDGET', () => {
    expect(classifyFailure('rejected by context governance')).toBe('GOVERNANCE_BUDGET');
    expect(classifyFailure('budget exceeded')).toBe('GOVERNANCE_BUDGET');
  });

  it('returns UNKNOWN for unclassified errors', () => {
    expect(classifyFailure('some random error')).toBe('UNKNOWN');
    expect(classifyFailure('')).toBe('UNKNOWN');
  });

  it('classifies circuit-breaker messages even when mixed with paths', () => {
    const raw = `REPETITIVE_TOOL_LOOP: cycling at c:\\projects\\src\\file.ts`;
    expect(classifyFailure(raw)).toBe('CIRCUIT_BREAKER_REPETITIVE_LOOP');
  });
});

describe('categorySummary', () => {
  it('returns a non-empty safe summary for every category', () => {
    const categories = [
      'CIRCUIT_BREAKER_REPETITIVE_LOOP',
      'CIRCUIT_BREAKER_EMPTY_SEARCH',
      'CIRCUIT_BREAKER_TOOL_FAILURE',
      'CIRCUIT_BREAKER_TRUNCATION',
      'CONTEXT_OVERFLOW',
      'GOVERNANCE_BUDGET',
      'UNKNOWN',
    ] as const;
    for (const c of categories) {
      const s = categorySummary(c);
      expect(s.length).toBeGreaterThan(10);
      expect(s).not.toContain('\\');
      expect(s).not.toContain('/');
      expect(s).not.toMatch(/c:\\/i);
    }
  });

  it('never contains raw paths or credentials', () => {
    const s = categorySummary('CIRCUIT_BREAKER_REPETITIVE_LOOP');
    expect(s).not.toContain('sk-');
    expect(s).not.toContain('token');
    expect(s).not.toContain('password');
  });
});

describe('isCircuitBreaker', () => {
  it('returns true only for circuit-breaker categories', () => {
    expect(isCircuitBreaker('CIRCUIT_BREAKER_REPETITIVE_LOOP')).toBe(true);
    expect(isCircuitBreaker('CIRCUIT_BREAKER_EMPTY_SEARCH')).toBe(true);
    expect(isCircuitBreaker('CONTEXT_OVERFLOW')).toBe(false);
    expect(isCircuitBreaker('GOVERNANCE_BUDGET')).toBe(false);
    expect(isCircuitBreaker('UNKNOWN')).toBe(false);
  });
});

// Bug #3 integration: the category must SURVIVE failTask and reach the
// blocking sender in PeerError.details, so the coordinator can decide
// whether a retry makes sense (change strategy) instead of guessing.
describe('failTask — failureCategory reaches the sender', () => {
  it('circuit-breaker trip → PEER_007 with details.failureCategory + category-prefixed message', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => { throw new Error(`REPETITIVE_TOOL_LOOP: ${'x'.repeat(200)}`); }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    const settled: PeerTurnSettledEvent[] = [];
    h.bus.on('peer:turn-settled', (e: PeerTurnSettledEvent) => settled.push(e));

    const res: SendResult = await h.bus.send(TAB_A, TAB_B, 'review the module', 'blocking', 'agent');
    await flushTurn();

    expect(res.state).toBe('failed');
    expect(res.error?.code).toBe('PEER_007');
    expect(res.error?.details?.failureCategory).toBe('CIRCUIT_BREAKER_REPETITIVE_LOOP');
    // Category first, safe summary — never the raw internals.
    expect(res.error?.message).toContain('CIRCUIT_BREAKER_REPETITIVE_LOOP');
    expect(res.error?.message).not.toContain('x'.repeat(50));
    // The receiving-tab transcript row carries the same curated copy.
    expect(settled).toHaveLength(1);
    expect(settled[0].error?.code).toBe('PEER_007');
  });

  it('unknown internal error → PEER_003 with details.failureCategory = UNKNOWN (no raw path)', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => { throw new Error('boom /internal/secret/path.ts'); }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));

    const res: SendResult = await h.bus.send(TAB_A, TAB_B, 'review the module', 'blocking', 'agent');
    await flushTurn();

    expect(res.state).toBe('failed');
    expect(res.error?.code).toBe('PEER_003');
    expect(res.error?.details?.failureCategory).toBe('UNKNOWN');
    expect(res.error?.message).not.toContain('/internal/secret/path.ts');
    expect(res.error?.message).toContain('UNKNOWN');
  });

  it('context overflow → PEER_007 with details.failureCategory = CONTEXT_OVERFLOW', async () => {
    const h = makeHarness({
      promptTurn: vi.fn(async () => { throw new Error('exceed_context_size_error: 18515 > 16384'); }),
    });
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));

    const res: SendResult = await h.bus.send(TAB_A, TAB_B, 'review the module', 'blocking', 'agent');
    await flushTurn();

    expect(res.state).toBe('failed');
    expect(res.error?.code).toBe('PEER_007');
    expect(res.error?.details?.failureCategory).toBe('CONTEXT_OVERFLOW');
  });
});
