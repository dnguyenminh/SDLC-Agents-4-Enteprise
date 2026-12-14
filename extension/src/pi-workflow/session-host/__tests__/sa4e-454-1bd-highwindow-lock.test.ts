/**
 * SA4E-454 Đợt 2 — 1B-D: at nCtx > 16384 the tool array stays IMMUTABLE —
 * the lock/gate only flip a shared state and the registered `tool_call`
 * hook blocks the locked calls. At nCtx ≤ 16384 / undefined the SDK
 * `setActiveToolsByName` path is byte-exact.
 *
 * Hard Guardrail #1: >2 consecutive blocked calls in ONE synthesis turn ⇒
 * `terminate: true` (the tool loop stops, the turn settles with final text).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createCoordinatorGate, createToolLock, createToolLockExtension, createToolLockState, toolLockCallOutcome,
} from '../session-tool-lock.js';
import {
  coordinatorGateToolCallOutcome, createCoordinatorGateExtension, createCoordinatorGateState, isHighWindowContext,
} from '../coordinator-tool-gate.js';

const ALLOWLIST = ['read', 'grep', 'submit_finding', 'mem_search', 'peer_send'];

function fakeSession() {
  return { setActiveToolsByName: vi.fn() };
}

describe('SA4E-454 1B-D — isHighWindowContext tiers', () => {
  it('≤16384 / undefined ⇒ false; >16384 ⇒ true', () => {
    expect(isHighWindowContext(undefined)).toBe(false);
    expect(isHighWindowContext(16384)).toBe(false);
    expect(isHighWindowContext(16385)).toBe(true);
    expect(isHighWindowContext(128000)).toBe(true);
  });
});

describe('SA4E-454 1B-D — tool lock at nCtx ≤ 16384 keeps setActiveToolsByName (byte-exact)', () => {
  it('lock(true) shrinks to the kept tools, lock(false) restores the allowlist, state untouched', () => {
    const session = fakeSession();
    const state = createToolLockState(ALLOWLIST);
    const lock = createToolLock(session, ALLOWLIST, 16384, state);
    lock(true);
    expect(session.setActiveToolsByName).toHaveBeenLastCalledWith(['submit_finding']);
    lock(true, true);
    expect(session.setActiveToolsByName).toHaveBeenLastCalledWith([]);
    lock(false);
    expect(session.setActiveToolsByName).toHaveBeenLastCalledWith(ALLOWLIST);
    expect(state.locked).toBe(false); // high-window state NOT touched at ≤16K
  });
});

describe('SA4E-454 1B-D — tool lock at nCtx > 16384 blocks at the tool_call hook', () => {
  it('lock(true) does NOT call setActiveToolsByName; the hook blocks non-kept tools', () => {
    const session = fakeSession();
    const state = createToolLockState(ALLOWLIST);
    const lock = createToolLock(session, ALLOWLIST, 32768, state);
    lock(true);
    expect(session.setActiveToolsByName).not.toHaveBeenCalled(); // tool array immutable
    expect(state.locked).toBe(true);
    expect(toolLockCallOutcome(state, 'submit_finding')).toBeUndefined(); // kept tool allowed
    const blocked = toolLockCallOutcome(state, 'read');
    expect(blocked?.block).toBe(true);
    expect(blocked?.terminate).toBe(false);
    lock(false);
    expect(state.locked).toBe(false);
    expect(toolLockCallOutcome(state, 'read')).toBeUndefined();
  });

  it('Hard Guardrail #1: the 3rd consecutive blocked call in one turn terminates the loop', () => {
    const state = createToolLockState(ALLOWLIST);
    state.locked = true;
    expect(toolLockCallOutcome(state, 'read')?.terminate).toBe(false); // 1
    expect(toolLockCallOutcome(state, 'grep')?.terminate).toBe(false); // 2
    expect(toolLockCallOutcome(state, 'read')?.terminate).toBe(true); // 3 > 2 ⇒ stop
    expect(state.consecutiveBlocks).toBe(3);
  });

  it('lockAllTools blocks even the kept tool; the extension resets the counter on turn_start', () => {
    const state = createToolLockState(ALLOWLIST);
    const handlers: Record<string, (event?: unknown) => unknown> = {};
    const pi = { on: vi.fn((event: string, h: (event?: unknown) => unknown) => { handlers[event] = h; }) };
    createToolLockExtension(state).factory(pi as never);
    expect(pi.on).toHaveBeenCalledWith('turn_start', expect.any(Function));
    expect(pi.on).toHaveBeenCalledWith('tool_call', expect.any(Function));

    state.locked = true;
    state.lockAllTools = true;
    expect((handlers['tool_call']!({ toolName: 'submit_finding' }) as { block: boolean }).block).toBe(true);
    handlers['tool_call']!({ toolName: 'read' });
    expect((handlers['tool_call']!({ toolName: 'grep' }) as { terminate: boolean }).terminate).toBe(true);
    handlers['turn_start']!(); // new turn ⇒ counter reset
    expect((handlers['tool_call']!({ toolName: 'read' }) as { terminate: boolean }).terminate).toBe(false);
  });
});

describe('SA4E-454 1B-D — coordinator gate at nCtx > 16384 blocks at the tool_call hook', () => {
  it('closed gate flips state only; hook allows COORDINATOR_ALLOW_TOOLS, blocks evidence tools', () => {
    const session = fakeSession();
    const state = createCoordinatorGateState(ALLOWLIST);
    const gate = createCoordinatorGate(session, ALLOWLIST, 65536, state);
    gate(true);
    expect(session.setActiveToolsByName).not.toHaveBeenCalled();
    expect(state.closed).toBe(true);
    expect(coordinatorGateToolCallOutcome(state, 'mem_search')).toBeUndefined(); // allowlisted
    expect(coordinatorGateToolCallOutcome(state, 'read')?.block).toBe(true); // evidence-heavy
    gate(false);
    expect(coordinatorGateToolCallOutcome(state, 'read')).toBeUndefined();
  });

  it('at nCtx ≤ 16384 the gate keeps using setActiveToolsByName', () => {
    const session = fakeSession();
    const state = createCoordinatorGateState(ALLOWLIST);
    const gate = createCoordinatorGate(session, ALLOWLIST, 16384, state);
    gate(true);
    expect(session.setActiveToolsByName).toHaveBeenCalledTimes(1);
    expect(session.setActiveToolsByName.mock.calls[0][0]).not.toContain('read');
    expect(session.setActiveToolsByName.mock.calls[0][0]).toContain('mem_search');
    expect(state.closed).toBe(false);
  });

  it('the gate extension wires the tool_call handler', () => {
    const state = createCoordinatorGateState(ALLOWLIST);
    const handlers: Record<string, (event?: unknown) => unknown> = {};
    const pi = { on: vi.fn((event: string, h: (event?: unknown) => unknown) => { handlers[event] = h; }) };
    createCoordinatorGateExtension(state).factory(pi as never);
    state.closed = true;
    expect((handlers['tool_call']!({ toolName: 'grep' }) as { block: boolean }).block).toBe(true);
    expect(handlers['tool_call']!({ toolName: 'peer_send' })).toBeUndefined();
  });
});
