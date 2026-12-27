import { describe, it, expect } from 'vitest';
import { SandboxSyntaxGuard } from '../sandbox-syntax-guard.js';
import type { FeedbackResultEvent } from '../models/tool-feedback.js';

function makeResult(executable: string, text: string, toolName = 'sandbox_exec'): FeedbackResultEvent {
  return {
    toolName,
    toolCallId: 'tc-1',
    input: { executable },
    content: [{ type: 'text', text }],
    isError: false,
  };
}

describe('SandboxSyntaxGuard', () => {
  it('stays silent on the first syntax error and advises from the second onward', () => {
    const g = new SandboxSyntaxGuard();
    expect(g.handle(makeResult('python', 'SyntaxError: invalid syntax'))).toBeUndefined();
    const second = g.handle(makeResult('python', 'SyntaxError: unterminated string'));
    expect(second?.content[0]?.text).toContain('[SANDBOX_NOTE] python hit a syntax error 2 times this turn.');
    const third = g.handle(makeResult('python', 'IndentationError: expected an indented block'));
    expect(third?.content[0]?.text).toContain('3 times this turn.');
  });

  it('tracks executables independently and resets on reset()', () => {
    const g = new SandboxSyntaxGuard();
    expect(g.handle(makeResult('python', 'SyntaxError: a'))).toBeUndefined();
    expect(g.handle(makeResult('node', 'SyntaxError: Unexpected token'))).toBeUndefined();
    g.reset();
    expect(g.handle(makeResult('python', 'SyntaxError: b'))).toBeUndefined();
  });

  it('ignores non-syntax errors and non-sandbox tools', () => {
    const g = new SandboxSyntaxGuard();
    expect(g.handle(makeResult('python', 'exitCode=0 ok'))).toBeUndefined();
    expect(g.handle(makeResult('python', 'SyntaxError: x', 'read'))).toBeUndefined();
    expect(g.handle(makeResult('python', 'SyntaxError: y', 'read'))).toBeUndefined();
  });
});
