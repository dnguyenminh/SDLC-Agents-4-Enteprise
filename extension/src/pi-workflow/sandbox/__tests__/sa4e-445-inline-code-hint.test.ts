/**
 * SA4E-445 — inline code passed as arg[0] gets an actionable refusal.
 *
 * Live (Antigravity session 01a2a817): 9× sandbox_exec {python|node, [code]}
 * → bare SHELL_METACHARS_FORBIDDEN → REPETITIVE_TOOL_FAILURE stopped the turn.
 */
import { describe, it, expect } from 'vitest';
import { validateSandboxArgs } from '../client-sandbox-validation.js';

/** The refusal text of one validation (throws when the call is accepted). */
function refusal(exe: string, args: string[]): string {
  try { validateSandboxArgs(exe, args); } catch (e) { return (e as Error).message; }
  throw new Error('expected a refusal');
}

describe('SA4E-445 inline code as arg[0]', () => {
  it('python + code as arg[0] → names the -c flag and the chat approval', () => {
    const msg = refusal('python', ["import pathlib; print(len(list(pathlib.Path('.').rglob('*.ts'))))"]);
    expect(msg).toMatch(/^SHELL_METACHARS_FORBIDDEN/);
    expect(msg).toContain('["-c", "<code>"]');
    expect(msg).toContain('allow it in the chat');
  });

  it('node + code as arg[0] → names the -e flag', () => {
    expect(refusal('node', ["const fs=require('fs');console.log(1)"])).toContain('["-e", "<code>"]');
  });

  it('node -e is routed to DANGEROUS_ARG_FORBIDDEN (the approvable rule)', () => {
    expect(refusal('node', ['-e', "console.log(1)"])).toMatch(/^DANGEROUS_ARG_FORBIDDEN/);
  });

  it('a metachar in a later argument of another tool gets no interpreter hint', () => {
    const msg = refusal('git', ['log', '--format=$(x)']);
    expect(msg).toMatch(/^SHELL_METACHARS_FORBIDDEN/);
    expect(msg).not.toContain('script FILE');
  });
});
