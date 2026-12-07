/** A3: guard integration — read ENOENT storm with different paths trips the breaker. */
import { describe, it, expect, vi } from 'vitest';
import { createRepetitiveToolCallGuard } from '../repetitive-tool-call-guard.js';

function drive(results: Array<{ tool: string; path: string; err: boolean; text?: string }>) {
  const hooks = { onToolEvent: vi.fn() } as never;
  const guard = createRepetitiveToolCallGuard({ abort: vi.fn(async () => {}) }, hooks);
  results.forEach((r, i) => {
    guard.observe({ type: 'tool_execution_start', toolCallId: `c${i}`, toolName: r.tool, args: { path: r.path } });
    guard.observe({
      type: 'tool_execution_end', toolCallId: `c${i}`, toolName: r.tool, isError: r.err,
      result: { content: [{ type: 'text', text: r.text ?? `ENOENT: no such file or directory, access '${r.path}'` }] },
    });
  });
  return guard;
}
const miss = (n: number) => ({ tool: 'read', path: `/w/dir${n}/f${n}.ts`, err: true });

describe('repetitive guard — same failure class, different args', () => {
  it('5 read ENOENT with different paths trips with the class message', () => {
    const g = drive([1, 2, 3, 4, 5].map(miss));
    expect(g.isTripped()).toBe(true);
    expect(g.getTripMessage()).toContain('REPETITIVE_TOOL_FAILURE_CLASS');
  });
  it('4 misses then a success does not trip', () => {
    const g = drive([...[1, 2, 3, 4].map(miss), { tool: 'read', path: '/w/ok.ts', err: false, text: 'content' }]);
    expect(g.isTripped()).toBe(false);
  });
  it('an interleaved successful read resets the streak', () => {
    const g = drive([...[1, 2, 3, 4].map(miss), { tool: 'read', path: '/w/ok.ts', err: false, text: 'c' }, miss(6), miss(7)]);
    expect(g.isTripped()).toBe(false);
  });
});
