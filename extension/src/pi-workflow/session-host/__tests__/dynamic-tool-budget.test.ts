/**
 * Unit tests for Dynamic Tool Budget & Dual-Trigger Checkpoints.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  resolveDynamicToolBudget,
  extractUsableTokens,
  DEFAULT_TOOL_CALL_BUDGET,
  TOOL_BUDGET_REACHED_MESSAGE,
  TOKEN_HEADROOM_REACHED_MESSAGE,
} from '../dynamic-tool-budget.js';
import { createRepetitiveToolCallGuard } from '../repetitive-tool-call-guard.js';
import type { ContextBudget } from '../../../pi-agent/models/ContextBudget.js';

describe('resolveDynamicToolBudget', () => {
  it('returns default 25 calls when budget is undefined or empty', () => {
    expect(resolveDynamicToolBudget()).toBe(DEFAULT_TOOL_CALL_BUDGET);
    expect(resolveDynamicToolBudget({})).toBe(DEFAULT_TOOL_CALL_BUDGET);
  });

  it('Model 16K: budget derives from parametric usable SSOT', () => {
    expect(resolveDynamicToolBudget({ nCtx: 16384 })).toBe(37);
    expect(resolveDynamicToolBudget({ usableTokens: 8750 })).toBe(25);
    expect(resolveDynamicToolBudget({ usableTokens: 8000 })).toBe(22);
  });

  it('Model 32K: budget derives from parametric usable SSOT (no 16K hardcode cliff)', () => {
    expect(resolveDynamicToolBudget({ nCtx: 32768 })).toBe(80);
    expect(resolveDynamicToolBudget({ usableTokens: 16000 })).toBe(45);
  });

  it('Model 64K: budget derives from parametric usable SSOT (clamped at 150)', () => {
    expect(resolveDynamicToolBudget({ nCtx: 65536 })).toBe(150);
    expect(resolveDynamicToolBudget({ usableTokens: 28000 })).toBe(80);
  });

  it('Model 128K+: budget resolves to ~150 calls (clamped ceiling)', () => {
    expect(resolveDynamicToolBudget({ nCtx: 128000 })).toBe(150);
    expect(resolveDynamicToolBudget({ nCtx: 200000 })).toBe(150);
    expect(resolveDynamicToolBudget({ usableTokens: 60000 })).toBe(150);
    expect(resolveDynamicToolBudget({ usableTokens: 100000 })).toBe(150);
  });

  it('clamps tiny models at lower bound 20 calls', () => {
    expect(resolveDynamicToolBudget({ usableTokens: 500 })).toBe(20);
    expect(resolveDynamicToolBudget({ usableTokens: 1000 })).toBe(20);
  });

  it('supports full ContextBudget objects', () => {
    const budget: ContextBudget = {
      nCtx: 32768,
      reserveOutput: 2000,
      safetyMargin: 2622,
      staticBudget: 19702,
      historyBudget: 8444,
    };
    const resolved = resolveDynamicToolBudget(budget);
    expect(resolved).toBe(80);
  });
});

describe('Token Headroom Threshold (70%)', () => {
  function makeSession() {
    return {
      session: { abort: vi.fn().mockResolvedValue(undefined) },
      hooks: { onToken: vi.fn(), onToolEvent: vi.fn(), onThinking: vi.fn() },
    };
  }

  it('trips checkpoint immediately when single tool returns payload exceeding 70% usable budget', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks, {
      enforceTurnBudgets: true, // v2.7: brakes are opt-in
      usableTokens: 10000,
      maxToolCalls: 50,
    });

    guard.observe({
      type: 'tool_execution_start',
      toolCallId: 'c-1',
      toolName: 'read',
      args: { path: 'huge-file.ts' },
    });
    expect(guard.isTripped()).toBe(false);

    // 30,000 chars ≈ 7,500 tokens -> 75% of 10,000 usable tokens >= 70% threshold
    const hugePayload = 'x'.repeat(30000);
    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 'c-1',
      toolName: 'read',
      args: { path: 'huge-file.ts' },
      isError: false,
      result: hugePayload,
    });

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toBe(TOKEN_HEADROOM_REACHED_MESSAGE);
    expect(guard.isBatchBudgetReached?.()).toBe(true);
    expect(guard.isDoomLoop?.()).toBe(false);
    expect(guard.getTotalToolCalls?.()).toBe(1); // tripped on first call, did not wait for 50!
  });

  it('trips when accumulated tokens across multiple tool calls cross 70%', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks, {
      enforceTurnBudgets: true, // v2.7: brakes are opt-in
      usableTokens: 5000,
      tokenHeadroomRatio: 0.70, // 3500 tokens threshold
    });

    // 2 calls each returning 8,000 chars ≈ 2,000 tokens
    guard.observe({ type: 'tool_execution_start', toolCallId: 'c-1', toolName: 'read' });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'c-1', toolName: 'read', result: 'a'.repeat(8000) });
    expect(guard.isTripped()).toBe(false);

    guard.observe({ type: 'tool_execution_start', toolCallId: 'c-2', toolName: 'read' });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'c-2', toolName: 'read', result: 'b'.repeat(8000) });

    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toBe(TOKEN_HEADROOM_REACHED_MESSAGE);
    expect(guard.isBatchBudgetReached?.()).toBe(true);
  });
});

describe('Dual-Trigger Checkpoint Architecture', () => {
  function makeSession() {
    return {
      session: { abort: vi.fn().mockResolvedValue(undefined) },
      hooks: { onToken: vi.fn(), onToolEvent: vi.fn(), onThinking: vi.fn() },
    };
  }

  it('Dual-Trigger 1: trips on totalToolCallsInTurn >= dynamicToolBudget', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks, {
      enforceTurnBudgets: true, // v2.7: brakes are opt-in
      usableTokens: 100000, // huge context, headroom will not trigger
      maxToolCalls: 3,
    });

    for (let i = 1; i <= 3; i++) {
      guard.observe({ type: 'tool_execution_start', toolCallId: `call-${i}`, toolName: 'check' });
      guard.observe({ type: 'tool_execution_end', toolCallId: `call-${i}`, toolName: 'check', result: 'ok' });
    }

    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('TOOL_BUDGET_REACHED');
    expect(guard.isBatchBudgetReached?.()).toBe(true);
    expect(guard.isDoomLoop?.()).toBe(false);
  });

  it('Dual-Trigger 2: trips on contextUsageRatio >= 0.70 before tool budget is reached', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks, {
      enforceTurnBudgets: true, // v2.7: brakes are opt-in
      usableTokens: 2000,
      maxToolCalls: 45,
    });

    guard.observe({ type: 'tool_execution_start', toolCallId: 'c-1', toolName: 'trace' });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'c-1', toolName: 'trace', result: 'e'.repeat(6000) });

    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toBe(TOKEN_HEADROOM_REACHED_MESSAGE);
    expect(guard.isBatchBudgetReached?.()).toBe(true);
    expect(guard.getTotalToolCalls?.()).toBe(1);
    expect(guard.getTotalToolCalls?.()).toBeLessThan(45);
  });
});
