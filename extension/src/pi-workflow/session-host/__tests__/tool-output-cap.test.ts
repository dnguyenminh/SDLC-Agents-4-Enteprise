/**
 * Regression (live 2026-12-23, session `19-17-04-973Z`): a 333 050-char
 * `sandbox_exec` result entered a 32K context raw, 12 times. Every tool
 * result is now capped to ~25% of the tier budget (head + tail kept).
 */
import { describe, it, expect, vi } from 'vitest';
vi.mock('vscode', () => ({}));
import { createToolFeedbackExtension } from '../tool-feedback-extension.js';
import { headTailTruncate, toolOutputCapChars } from '../tool-output-cap.js';

/** Install the feedback extension and return its `tool_result` handler. */
function resultHandler(safeThresholdTokens?: number) {
  const handlers = new Map<string, (e: unknown) => unknown>();
  const ext = createToolFeedbackExtension({ workspaceRoot: process.cwd(), safeThresholdTokens } as never) as { factory: (pi: unknown) => void };
  ext.factory({ on: (ev: string, h: (e: unknown) => unknown) => handlers.set(ev, h) });
  return handlers.get('tool_result')!;
}
/** A sandbox_exec result event carrying `text`. */
const sandboxEvent = (text: string) => ({
  toolName: 'sandbox_exec', toolCallId: 'c1', isError: false, input: {}, content: [{ type: 'text', text }],
});

describe('tool output cap', () => {
  it('caps a huge sandbox_exec result to 25% of the safe threshold, keeping head + tail', () => {
    const huge = 'HEAD-LINE\n' + 'x'.repeat(333_000) + '\nTAIL: 3 errors';
    const patch = resultHandler(18_000)(sandboxEvent(huge)) as { content: Array<{ text: string }> };
    const text = patch.content[0].text;
    expect(text.length).toBeLessThan(toolOutputCapChars(18_000) + 400);
    expect(text.startsWith('HEAD-LINE')).toBe(true);
    expect(text.endsWith('TAIL: 3 errors')).toBe(true);
    expect(text).toContain('[truncated:');
  });
  it('leaves a small result untouched', () => {
    expect(resultHandler(18_000)(sandboxEvent('exitCode=0\nok'))).toBeUndefined();
  });
  it('uses a 32K-safe default cap when the tier is unknown, never below the floor', () => {
    expect(toolOutputCapChars(undefined)).toBe(16_000);
    expect(toolOutputCapChars(100)).toBe(4_000);
    expect(toolOutputCapChars(18_000)).toBe(18_000);
  });
  it('a byte-identical repeat (different args, same output) is collapsed to a note', () => {
    const onResult = resultHandler(18_000);
    const out = 'files=4878\n' + 'row\n'.repeat(500);
    expect(onResult({ ...sandboxEvent(out), toolCallId: 'a', input: { args: ['x.py'] } })).toBeUndefined();
    const second = onResult({ ...sandboxEvent(out), toolCallId: 'b', input: { args: ['x.py', '--summary'] } }) as { content: Array<{ text: string }> };
    expect(second.content[0].text).toContain('[IDENTICAL RESULT]');
    expect(second.content[0].text.length).toBeLessThan(500);
  });
  it('read and polling tools are never collapsed', () => {
    const onResult = resultHandler(18_000);
    const out = 'state=running\n' + 'x'.repeat(600);
    const ev = { toolName: 'peer_wait', toolCallId: 'p', isError: false, input: {}, content: [{ type: 'text', text: out }] };
    onResult(ev);
    expect(onResult({ ...ev, toolCallId: 'q' })).toBeUndefined();
  });
  it('headTailTruncate keeps exactly the cap plus the note', () => {
    const out = headTailTruncate('a'.repeat(1000) + 'b'.repeat(1000), 1000);
    expect(out.startsWith('a'.repeat(600))).toBe(true);
    expect(out.endsWith('b'.repeat(400))).toBe(true);
  });
});
