/**
 * SA4E-445: AwaitingChildren tracker (worker-as-coordinator). A worker must not
 * settle until its spawned children settle; the last child triggers a
 * continuation self-turn so the worker synthesizes its final report.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  registerChildren, hasPendingChildren, childSettled, pendingInfo, clearChildren,
  armAwaitingWatchdog, resetChildren, setGateApplier,
} from '../worker-children.js';

/** Minimal PeerTaskManager stub: get(id).state. */
function tasksOf(states: Record<string, string>) {
  return { get: (id: string) => (states[id] ? { state: states[id] } : undefined) } as never;
}

afterEach(() => { setGateApplier(undefined); resetChildren(); });

describe('worker-children', () => {
  it('registers children and reports pending while any is queued/running', () => {
    registerChildren('W', 'orig', ['c1', 'c2']);
    const tasks = tasksOf({ c1: 'running', c2: 'queued' });
    expect(hasPendingChildren('W', tasks)).toBe(true);
    expect(pendingInfo('W')?.originalTaskId).toBe('orig');
  });

  it('is not pending once all children are terminal', () => {
    registerChildren('W', 'orig', ['c1']);
    const tasks = tasksOf({ c1: 'completed' });
    expect(hasPendingChildren('W', tasks)).toBe(false);
  });

  it('childSettled returns true only for the LAST pending child', () => {
    registerChildren('W', 'orig', ['c1', 'c2']);
    expect(childSettled('W', 'c1')).toBe(false);
    expect(childSettled('W', 'c2')).toBe(true);
    expect(childSettled('W', 'c2')).toBe(false); // already empty
  });

  it('clearChildren drops the tracker', () => {
    registerChildren('W', 'orig', ['c1']);
    clearChildren('W');
    expect(pendingInfo('W')).toBeUndefined();
    expect(hasPendingChildren('W')).toBe(false);
  });

  it('arms and fires the awaiting watchdog (and clear cancels it)', async () => {
    const onTimeout = vi.fn();
    armAwaitingWatchdog('W', 10, onTimeout);
    await new Promise((r) => setTimeout(r, 30));
    expect(onTimeout).toHaveBeenCalledTimes(1);

    const onTimeout2 = vi.fn();
    armAwaitingWatchdog('X', 10, onTimeout2);
    clearChildren('X'); // clears the watchdog
    await new Promise((r) => setTimeout(r, 30));
    expect(onTimeout2).not.toHaveBeenCalled();
  });
});

describe('worker-children → coordinator gate applier', () => {
  it('closes the gate on register and opens it on clear', () => {
    const gate = vi.fn();
    setGateApplier(gate);
    registerChildren('W', 'orig', ['c1']);
    expect(gate).toHaveBeenCalledWith('W', true);
    clearChildren('W');
    expect(gate).toHaveBeenLastCalledWith('W', false);
  });

  it('resetChildren opens every tracked tab (teardown never leaves a closed gate)', () => {
    const gate = vi.fn();
    setGateApplier(gate);
    registerChildren('A', 'o1', ['c1']);
    registerChildren('B', 'o2', ['c2']);
    gate.mockClear();
    resetChildren();
    expect(gate).toHaveBeenCalledWith('A', false);
    expect(gate).toHaveBeenCalledWith('B', false);
  });

  it('a throwing applier never breaks spawn/settle (best-effort)', () => {
    setGateApplier(() => { throw new Error('boom'); });
    expect(() => registerChildren('W', 'orig', ['c1'])).not.toThrow();
    expect(() => clearChildren('W')).not.toThrow();
  });
});