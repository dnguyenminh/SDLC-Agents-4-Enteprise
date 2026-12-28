import { describe, it, expect, vi } from 'vitest';
import {
  createTruncationGuard,
  createRepetitiveToolCallGuard,
  MAX_CONSECUTIVE_TRUNCATIONS,
  MAX_TOTAL_TRUNCATIONS,
  REPETITIVE_TOOL_LOOP_MESSAGE,
  REPETITIVE_EMPTY_SEARCH_MESSAGE,
  MAX_TOTAL_TOOL_CALLS_PER_TURN,
  TOOL_BUDGET_REACHED_MESSAGE,
  type SessionTurnHooks,
} from '../session-host/turn-guards.js';
import { createSessionPromptTurn } from '../session-host/turn-executor.js';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';

/**
 * Chat-loop circuit breaker (turn-guards.ts).
 *
 * Reproduction baseline: the attached chat log — a model stuck in a
 * repetition spiral re-issued the same oversized `write` call 10 times;
 * pi-agent-core failed each with "was not executed: the response hit the
 * output token limit … Re-issue the tool call" and CONTINUED the loop, so
 * every ~11 minutes another full LLM request fired. The guard must abort
 * the session once the caps trip, and only then.
 */

const SDK_TRUNCATION_ERROR =
  'Tool call "write" was not executed: the response hit the output token limit, so its arguments may be truncated. Re-issue the tool call with complete arguments.';

function truncatedEnd(id: string): unknown {
  return {
    type: 'tool_execution_end',
    toolCallId: id,
    toolName: 'write',
    isError: true,
    result: { content: [{ type: 'text', text: SDK_TRUNCATION_ERROR }] },
  };
}

function okEnd(id: string): unknown {
  return { type: 'tool_execution_end', toolCallId: id, toolName: 'read', isError: false };
}

/** Pairing start event (the SDK emits it before the synthetic failure). */
function start(id: string): unknown {
  return { type: 'tool_execution_start', toolCallId: id, toolName: 'write', args: {} };
}

function makeSession(): { session: { abort: ReturnType<typeof vi.fn> }; hooks: SessionTurnHooks } {
  return { session: { abort: vi.fn(async () => undefined) }, hooks: { onToolEvent: vi.fn() } };
}

describe('TruncationGuard circuit breaker', () => {
  it('does not trip below the consecutive cap (model may recover after 1-2 truncated attempts)', () => {
    const { session, hooks } = makeSession();
    const guard = createTruncationGuard(session, hooks);
    for (let i = 0; i < MAX_CONSECUTIVE_TRUNCATIONS - 1; i++) {
      guard.observe(start(`t${i}`));
      guard.observe(truncatedEnd(`t${i}`));
    }
    expect(session.abort).not.toHaveBeenCalled();
    expect(hooks.onToolEvent).not.toHaveBeenCalled();
  });

  it('trips after MAX_CONSECUTIVE_TRUNCATIONS consecutive truncated calls: aborts session + notifies UI', () => {
    const { session, hooks } = makeSession();
    const guard = createTruncationGuard(session, hooks);
    for (let i = 0; i < MAX_CONSECUTIVE_TRUNCATIONS; i++) {
      guard.observe(start(`t${i}`));
      guard.observe(truncatedEnd(`t${i}`));
    }
    expect(session.abort).toHaveBeenCalledTimes(1);
    // UI notice renders as a start+end tool pair so the failed block always pairs.
    const events = (hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(events[0]).toMatchObject({ phase: 'start', name: 'circuit-breaker' });
    expect(events[1]).toMatchObject({ phase: 'end', isError: true });
    expect(events[1].result).toContain('oversized');
  });

  it('a successful tool result resets the consecutive counter', () => {
    const { session, hooks } = makeSession();
    const guard = createTruncationGuard(session, hooks);
    guard.observe(truncatedEnd('a'));
    guard.observe(truncatedEnd('b'));
    guard.observe(okEnd('c')); // model recovered — small payload succeeded
    guard.observe(truncatedEnd('d'));
    guard.observe(truncatedEnd('e'));
    expect(session.abort).not.toHaveBeenCalled();
  });

  it('total cap still bounds alternating fail/success spirals', () => {
    const { session } = makeSession();
    const guard = createTruncationGuard(session, { onToolEvent: vi.fn() });
    // Alternation keeps the CONSECUTIVE counter at 1 (each success resets it),
    // so only the total cap can bound this pathological pattern.
    for (let i = 0; i < MAX_TOTAL_TRUNCATIONS - 1; i++) {
      guard.observe(truncatedEnd(`f${i}`));
      guard.observe(okEnd(`s${i}`));
      expect(session.abort).not.toHaveBeenCalled();
    }
    guard.observe(truncatedEnd('final')); // total reaches the cap → trip
    expect(session.abort).toHaveBeenCalledTimes(1);
  });

  it('aborts exactly once — later events are ignored after the trip', () => {
    const { session, hooks } = makeSession();
    const guard = createTruncationGuard(session, hooks);
    for (let i = 0; i < MAX_CONSECUTIVE_TRUNCATIONS + 5; i++) {
      guard.observe(truncatedEnd(`t${i}`));
    }
    expect(session.abort).toHaveBeenCalledTimes(1);
  });

  it('ignores ordinary tool errors (no output-limit marker)', () => {
    const { session, hooks } = makeSession();
    const guard = createTruncationGuard(session, hooks);
    for (let i = 0; i < 10; i++) {
      guard.observe({
        type: 'tool_execution_end',
        toolCallId: `e${i}`,
        isError: true,
        result: { content: [{ type: 'text', text: 'PEER_003: task failed' }] },
      });
    }
    expect(session.abort).not.toHaveBeenCalled();
  });

  it('is robust to malformed events (never throws)', () => {
    const { session } = makeSession();
    const guard = createTruncationGuard(session, {});
    expect(() => {
      guard.observe(null);
      guard.observe(undefined);
      guard.observe({ type: 'tool_execution_end' });
      guard.observe({ type: 'other', isError: true, result: 'x' });
    }).not.toThrow();
    expect(session.abort).not.toHaveBeenCalled();
  });
});

describe('RepetitiveToolCallGuard circuit breaker', () => {
  it('trips when the same tool call with identical arguments fails 3 times consecutively', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    expect(guard.isTripped()).toBe(false);
    expect(guard.getTripMessage()).toBeUndefined();

    // 1st failure: model receives error
    guard.observe({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { path: 'index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', isError: true });

    expect(session.abort).not.toHaveBeenCalled();
    expect(hooks.onToolEvent).not.toHaveBeenCalled();
    expect(guard.isTripped()).toBe(false);

    // 2nd failure: model gets chance to self-correct
    guard.observe({ type: 'tool_execution_start', toolCallId: 't2', toolName: 'read', args: { path: 'index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'read', isError: true });

    expect(session.abort).not.toHaveBeenCalled();
    expect(guard.isTripped()).toBe(false);

    // 3rd failure: trips circuit breaker
    guard.observe({ type: 'tool_execution_start', toolCallId: 't3', toolName: 'read', args: { path: 'index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'read', isError: true });

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain("Model repeated failing tool call 'read' with identical arguments");

    const events = (hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(events[0]).toMatchObject({ phase: 'start', name: 'circuit-breaker', args: { toolName: 'read' } });
    expect(events[1]).toMatchObject({
      phase: 'end',
      name: 'circuit-breaker',
      isError: true,
      result: "Turn aborted by Circuit Breaker: Model repeated failing tool call 'read' with identical arguments. Aborting turn to prevent doom loop.",
    });
  });

  it('trips when an identical failing call repeats after intervening non-mutating calls', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    // 1st failure
    guard.observe({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { path: 'index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', isError: true });

    // Non-mutating tool completes
    guard.observe({ type: 'tool_execution_start', toolCallId: 't2', toolName: 'find', args: { pattern: 'index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'find', isError: false });
    expect(session.abort).not.toHaveBeenCalled();

    // 2nd failure
    guard.observe({ type: 'tool_execution_start', toolCallId: 't3', toolName: 'read', args: { path: 'index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'read', isError: true });
    expect(session.abort).not.toHaveBeenCalled();

    // Non-mutating tool completes
    guard.observe({ type: 'tool_execution_start', toolCallId: 't4', toolName: 'ls', args: { path: 'src' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't4', toolName: 'ls', isError: false, result: 'index.js' });
    expect(session.abort).not.toHaveBeenCalled();

    // 3rd failure -> trips
    guard.observe({ type: 'tool_execution_start', toolCallId: 't5', toolName: 'read', args: { path: 'index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't5', toolName: 'read', isError: true });

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isTripped()).toBe(true);
  });

  it('does not trip when different arguments fail', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { path: 'a.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', isError: true });

    guard.observe({ type: 'tool_execution_start', toolCallId: 't2', toolName: 'read', args: { path: 'b.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'read', isError: true });

    expect(session.abort).not.toHaveBeenCalled();
  });

  it('does not trip when repeated tool calls succeed', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { path: 'a.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', isError: false });

    guard.observe({ type: 'tool_execution_start', toolCallId: 't2', toolName: 'read', args: { path: 'a.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'read', isError: false });

    expect(session.abort).not.toHaveBeenCalled();
  });

  it('clears failure history when a mutating tool (write/edit) succeeds', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { path: 'a.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', isError: true });

    // Mutating write succeeds
    guard.observe({ type: 'tool_execution_start', toolCallId: 't2', toolName: 'write', args: { path: 'a.ts', content: 'x' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'write', isError: false });

    // Reading again fails once: should not trip yet because state was modified
    guard.observe({ type: 'tool_execution_start', toolCallId: 't3', toolName: 'read', args: { path: 'a.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'read', isError: true });
    expect(session.abort).not.toHaveBeenCalled();

    // Reading again fails twice: still below 3
    guard.observe({ type: 'tool_execution_start', toolCallId: 't4', toolName: 'read', args: { path: 'a.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't4', toolName: 'read', isError: true });
    expect(session.abort).not.toHaveBeenCalled();

    // Reading again fails 3 times consecutively: now it trips
    guard.observe({ type: 'tool_execution_start', toolCallId: 't5', toolName: 'read', args: { path: 'a.ts' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't5', toolName: 'read', isError: true });

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isTripped()).toBe(true);
  });

  it('normalizes slashes when comparing path arguments across Windows and POSIX', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({ type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { path: 'src\\index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', isError: true });

    guard.observe({ type: 'tool_execution_start', toolCallId: 't2', toolName: 'read', args: { path: 'src/index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'read', isError: true });

    guard.observe({ type: 'tool_execution_start', toolCallId: 't3', toolName: 'read', args: { path: 'src/index.js' } });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'read', isError: true });

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isTripped()).toBe(true);
  });

  it('supports direct args on tool_execution_end without start event', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', args: { path: 'foo.ts' }, isError: true });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'read', args: { path: 'foo.ts' }, isError: true });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'read', args: { path: 'foo.ts' }, isError: true });

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isTripped()).toBe(true);
  });

  it('aborts only once and ignores subsequent events after trip', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', args: { path: 'foo.ts' }, isError: true });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'read', args: { path: 'foo.ts' }, isError: true });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'read', args: { path: 'foo.ts' }, isError: true });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't4', toolName: 'read', args: { path: 'foo.ts' }, isError: true });

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isTripped()).toBe(true);
  });

  it('is robust against null/undefined/malformed events', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    expect(() => {
      guard.observe(null);
      guard.observe(undefined);
      guard.observe({});
      guard.observe({ type: 'unknown' });
      guard.observe({ type: 'tool_execution_start' });
      guard.observe({ type: 'tool_execution_end' });
    }).not.toThrow();

    expect(session.abort).not.toHaveBeenCalled();
  });

  it('trips on Ping-Pong cycle A-B-A-B without progress', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    // Call A: find QUALITY-GATE.json
    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'find', args: { path: 'documents', pattern: 'QUALITY-GATE.json' }, isError: false, result: 'QUALITY-GATE.json' });
    // Call B: find design-gate-*.json
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'find', args: { path: 'documents', pattern: 'design-gate-*.json' }, isError: false, result: 'design-gate-1.json' });
    expect(session.abort).not.toHaveBeenCalled();

    // Call A again
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'find', args: { path: 'documents', pattern: 'QUALITY-GATE.json' }, isError: false, result: 'QUALITY-GATE.json' });
    expect(session.abort).not.toHaveBeenCalled();

    // Call B again -> completes A-B-A-B cycle
    guard.observe({ type: 'tool_execution_end', toolCallId: 't4', toolName: 'find', args: { path: 'documents', pattern: 'design-gate-*.json' }, isError: false, result: 'design-gate-1.json' });
    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(guard.isDoomLoop?.()).toBe(true);
    expect(guard.isBatchBudgetReached?.()).toBe(false);

    const events = (hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(events[1]).toMatchObject({
      phase: 'end',
      name: 'circuit-breaker',
      isError: true,
      result: REPETITIVE_TOOL_LOOP_MESSAGE,
    });
  });

  it('trips on 3-way cycle A-B-C-A-B-C without progress', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({ type: 'tool_execution_end', toolCallId: 't1', toolName: 'find', args: { path: 'src', pattern: 'a.ts' }, isError: false, result: 'src/a.ts' });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't2', toolName: 'find', args: { path: 'src', pattern: 'b.ts' }, isError: false, result: 'src/b.ts' });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't3', toolName: 'find', args: { path: 'src', pattern: 'c.ts' }, isError: false, result: 'src/c.ts' });
    expect(session.abort).not.toHaveBeenCalled();

    guard.observe({ type: 'tool_execution_end', toolCallId: 't4', toolName: 'find', args: { path: 'src', pattern: 'a.ts' }, isError: false, result: 'src/a.ts' });
    guard.observe({ type: 'tool_execution_end', toolCallId: 't5', toolName: 'find', args: { path: 'src', pattern: 'b.ts' }, isError: false, result: 'src/b.ts' });
    expect(session.abort).not.toHaveBeenCalled();

    guard.observe({ type: 'tool_execution_end', toolCallId: 't6', toolName: 'find', args: { path: 'src', pattern: 'c.ts' }, isError: false, result: 'src/c.ts' });

    expect(session.abort).toHaveBeenCalledTimes(1);
    const events = (hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(events[1]).toMatchObject({
      phase: 'end',
      name: 'circuit-breaker',
      isError: true,
      result: REPETITIVE_TOOL_LOOP_MESSAGE,
    });
  });

  it('trips when search tools return empty 3 consecutive times in the same folder', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 't1',
      toolName: 'find',
      args: { path: 'documents', pattern: 'file1.json' },
      isError: false,
      result: 'No files found matching pattern',
    });
    expect(session.abort).not.toHaveBeenCalled();

    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 't2',
      toolName: 'grep',
      args: { path: 'documents', pattern: 'file2.json' },
      isError: false,
      result: 'No matches found',
    });
    expect(session.abort).not.toHaveBeenCalled();

    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 't3',
      toolName: 'ls',
      args: { path: 'documents' },
      isError: false,
      result: 'empty directory',
    });
    expect(session.abort).toHaveBeenCalledTimes(1);

    const events = (hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(events[1]).toMatchObject({
      phase: 'end',
      name: 'circuit-breaker',
      isError: true,
      result: REPETITIVE_EMPTY_SEARCH_MESSAGE,
    });
  });

  it('resets empty search counter when a search tool returns results', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 't1',
      toolName: 'find',
      args: { path: 'documents', pattern: 'file1.json' },
      isError: false,
      result: 'No files found',
    });
    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 't2',
      toolName: 'find',
      args: { path: 'documents', pattern: 'file2.json' },
      isError: false,
      result: 'No files found',
    });

    // Succeeded search resets consecutive empty search counter
    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 't3',
      toolName: 'find',
      args: { path: 'documents', pattern: 'file3.json' },
      isError: false,
      result: 'documents/file3.json',
    });
    expect(session.abort).not.toHaveBeenCalled();

    // Now another empty search happens -> counter is 1, not 3
    guard.observe({
      type: 'tool_execution_end',
      toolCallId: 't4',
      toolName: 'find',
      args: { path: 'documents', pattern: 'file4.json' },
      isError: false,
      result: 'No files found',
    });
    expect(session.abort).not.toHaveBeenCalled();
  });

  it('does NOT trip circuit-breaker[toolName=read] when 4+ successful reads happen between old ENOENT misses and a post-eviction re-check', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    // 2 misses on PrintActiveEditor.ts early in turn
    guard.observe({ type: 'tool_execution_end', toolCallId: 'm1', toolName: 'read', args: { path: 'e2e/src/screenplay/tasks/PrintActiveEditor.ts' }, isError: true });
    guard.observe({ type: 'tool_execution_end', toolCallId: 'm2', toolName: 'read', args: { path: 'e2e/src/screenplay/tasks/PrintActiveEditor.ts' }, isError: true });

    // 5 successful reads of real files in between (proving forward progress)
    for (let i = 1; i <= 5; i++) {
      guard.observe({ type: 'tool_execution_end', toolCallId: `ok-${i}`, toolName: 'read', args: { path: `e2e/src/screenplay/tasks/Task${i}.ts` }, isError: false, result: 'export const t = 1;' });
    }

    // 1 re-attempt after eviction does NOT trip the circuit breaker
    guard.observe({ type: 'tool_execution_end', toolCallId: 'm3', toolName: 'read', args: { path: 'e2e/src/screenplay/tasks/PrintActiveEditor.ts' }, isError: true });
    expect(session.abort).not.toHaveBeenCalled();
    expect(guard.isTripped()).toBe(false);
  });

  it('does NOT falsely trip REPETITIVE_EMPTY_SEARCH when grep returns multi-line code matches containing phrases like "no matches found" or "empty directory"', () => {
    const { session, hooks } = makeSession();
    const guard = createRepetitiveToolCallGuard(session, hooks);

    const grepResults = [
      'backend/src/index.ts:124: const toolRouter = factory.createToolRouter();\nbackend/src/search.ts:45: return "No matches found";',
      'backend/src/di/Container.ts:2: // constructor injection\nbackend/src/rag/search.ts:88: logger.info("no matching items");',
      'backend/src/index.ts:35: Starting Backend MCP Server\nbackend/src/bootstrap/tool-prune.ts:31: empty directory or nothing found',
    ];
    grepResults.forEach((result, i) => {
      guard.observe({
        type: 'tool_execution_end',
        toolCallId: `grep-${i}`,
        toolName: 'grep',
        args: { path: 'backend/src', pattern: `pat-${i}` },
        isError: false,
        result,
      });
    });

    expect(session.abort).not.toHaveBeenCalled();
    expect(guard.isTripped()).toBe(false);
  });

  describe('MAX_TOTAL_TOOL_CALLS_PER_TURN budget limit', () => { // v2.7: brakes are opt-in (enforceTurnBudgets)
    it('does not trip below MAX_TOTAL_TOOL_CALLS_PER_TURN (24 tool calls)', () => {
      const { session, hooks } = makeSession();
      const guard = createRepetitiveToolCallGuard(session, hooks, {
        enforceTurnBudgets: true,
        maxToolCalls: MAX_TOTAL_TOOL_CALLS_PER_TURN,
      });

      for (let i = 1; i <= MAX_TOTAL_TOOL_CALLS_PER_TURN - 1; i++) {
        guard.observe({
          type: 'tool_execution_start',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
        });
        guard.observe({
          type: 'tool_execution_end',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
          isError: false,
          result: `content of file ${i}`,
        });
      }

      expect(session.abort).not.toHaveBeenCalled();
      expect(guard.isTripped()).toBe(false);
      expect(guard.getTotalToolCalls?.()).toBe(MAX_TOTAL_TOOL_CALLS_PER_TURN - 1);
    });

    it('trips when tool calls reach MAX_TOTAL_TOOL_CALLS_PER_TURN (25 tool calls)', () => {
      const { session, hooks } = makeSession();
      const guard = createRepetitiveToolCallGuard(session, hooks, {
        enforceTurnBudgets: true,
        maxToolCalls: MAX_TOTAL_TOOL_CALLS_PER_TURN,
      });

      for (let i = 1; i <= MAX_TOTAL_TOOL_CALLS_PER_TURN; i++) {
        guard.observe({
          type: 'tool_execution_start',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
        });
        guard.observe({
          type: 'tool_execution_end',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
          isError: false,
          result: `content of file ${i}`,
        });
      }

      expect(session.abort).toHaveBeenCalledTimes(1);
      expect(guard.isTripped()).toBe(true);
      expect(guard.getTripMessage()).toContain('TOOL_BUDGET_REACHED');
      expect(guard.getTotalToolCalls?.()).toBe(MAX_TOTAL_TOOL_CALLS_PER_TURN);
      expect(guard.isBatchBudgetReached?.()).toBe(true);
      expect(guard.isDoomLoop?.()).toBe(false);

      // SA4E-445 FIX (UAT 2026-11-30): a BUDGET trip is a CHECKPOINT, not a
      // failure — the UI block is NEUTRAL (✓), never the red `circuit-breaker`.
      // The MODEL-facing message (the trip message) is unchanged.
      const events = (hooks.onToolEvent as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
      expect(events[events.length - 2]).toMatchObject({ phase: 'start', name: 'context-checkpoint' });
      expect(events[events.length - 1]).toMatchObject({
        phase: 'end',
        name: 'context-checkpoint',
        isError: false,
      });
      expect(events[events.length - 1].result).toContain('not an error');
      expect(events.some((e: { name?: string }) => e.name === 'circuit-breaker')).toBe(false);
    });

    it('does not reset totalToolCallsInTurn when mutating tool (write/edit) succeeds', () => {
      const { session, hooks } = makeSession();
      const guard = createRepetitiveToolCallGuard(session, hooks, {
        enforceTurnBudgets: true,
        maxToolCalls: MAX_TOTAL_TOOL_CALLS_PER_TURN,
      });

      // 10 non-mutating calls
      for (let i = 1; i <= 10; i++) {
        guard.observe({
          type: 'tool_execution_start',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
        });
        guard.observe({
          type: 'tool_execution_end',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
          isError: false,
        });
      }

      // Mutating call (write)
      guard.observe({
        type: 'tool_execution_start',
        toolCallId: 'call-write',
        toolName: 'write',
        args: { path: 'src/out.ts', content: 'test' },
      });
      guard.observe({
        type: 'tool_execution_end',
        toolCallId: 'call-write',
        toolName: 'write',
        args: { path: 'src/out.ts', content: 'test' },
        isError: false,
      });

      // 14 more calls to reach 25
      for (let i = 12; i <= 25; i++) {
        guard.observe({
          type: 'tool_execution_start',
          toolCallId: `call-${i}`,
          toolName: 'grep',
          args: { pattern: `pattern-${i}` },
        });
        guard.observe({
          type: 'tool_execution_end',
          toolCallId: `call-${i}`,
          toolName: 'grep',
          args: { pattern: `pattern-${i}` },
          isError: false,
          result: 'found',
        });
      }

      // Total must be 25 and tripped
      expect(session.abort).toHaveBeenCalledTimes(1);
      expect(guard.isTripped()).toBe(true);
      expect(guard.getTripMessage()).toContain('TOOL_BUDGET_REACHED');
    });

    it('ignores subsequent events once tripped by tool budget', () => {
      const { session, hooks } = makeSession();
      const guard = createRepetitiveToolCallGuard(session, hooks, { enforceTurnBudgets: true });

      for (let i = 1; i <= MAX_TOTAL_TOOL_CALLS_PER_TURN + 5; i++) {
        guard.observe({
          type: 'tool_execution_start',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
        });
        guard.observe({
          type: 'tool_execution_end',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
          isError: false,
        });
      }

      expect(session.abort).toHaveBeenCalledTimes(1);
    });

    it('respects options.maxToolCalls override and options.budget dynamic resolution', () => {
      const { session, hooks } = makeSession();
      const guard = createRepetitiveToolCallGuard(session, hooks, { maxToolCalls: 5, enforceTurnBudgets: true });

      for (let i = 1; i <= 5; i++) {
        guard.observe({ type: 'tool_execution_start', toolCallId: `call-${i}`, toolName: 'read' });
        guard.observe({ type: 'tool_execution_end', toolCallId: `call-${i}`, toolName: 'read', result: 'ok' });
      }

      expect(session.abort).toHaveBeenCalledTimes(1);
      expect(guard.isTripped()).toBe(true);
      expect(guard.isBatchBudgetReached?.()).toBe(true);
      expect(guard.getTotalToolCalls?.()).toBe(5);
    });

    it('trips on token headroom (70% of usable tokens) before tool budget limit is hit', () => {
      const { session, hooks } = makeSession();
      const guard = createRepetitiveToolCallGuard(session, hooks, { enforceTurnBudgets: true,
        usableTokens: 4000,
        tokenHeadroomRatio: 0.70, // 2800 tokens
      });

      // 1 tool call returning 12,000 chars ≈ 3,000 tokens > 2,800
      guard.observe({ type: 'tool_execution_start', toolCallId: 'call-1', toolName: 'compile' });
      guard.observe({ type: 'tool_execution_end', toolCallId: 'call-1', toolName: 'compile', result: 'c'.repeat(12000) });

      expect(guard.isTripped()).toBe(true);
      expect(guard.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');
      expect(guard.isBatchBudgetReached?.()).toBe(true);
      expect(guard.getTotalToolCalls?.()).toBe(1);
    });
  });
});

describe('turn-executor circuit-breaker abort graceful handling', () => {
  it('catches AbortError from session.prompt() when circuit-breaker trips and returns gracefully without throwing', async () => {
    let subscriber: ((e: unknown) => void) | undefined;
    let abortCalled = false;
    const session = {
      subscribe: (fn: (e: unknown) => void) => {
        subscriber = fn;
        return () => { subscriber = undefined; };
      },
      prompt: vi.fn(async () => {
        // Emit 3 failing read calls to trip the repetitive tool call guard
        for (let i = 1; i <= 3; i++) {
          subscriber?.({
            type: 'tool_execution_start',
            toolCallId: `call-${i}`,
            toolName: 'read',
            args: { path: 'c:/projects/missing.ts' },
          });
          subscriber?.({
            type: 'tool_execution_end',
            toolCallId: `call-${i}`,
            toolName: 'read',
            args: { path: 'c:/projects/missing.ts' },
            isError: true,
            result: 'ENOENT: no such file or directory',
          });
        }
        // When session.abort() was called by the guard, real session.prompt throws AbortError
        if (abortCalled) {
          const err = new Error('This operation was aborted');
          err.name = 'AbortError';
          throw err;
        }
      }),
      abort: vi.fn(async () => {
        abortCalled = true;
      }),
    };

    const budget = resolveContextBudget({ modelId: 'test-model', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget, () => undefined);

    // Running promptTurn must NOT throw AbortError
    const res = await promptTurn('Find the file');

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(res.stopReason).toBe('circuit-breaker');
    expect(res.text).toContain('⚠️ Turn aborted by Circuit Breaker: Model repeated failing tool call \'read\' with identical arguments');
  });
});
