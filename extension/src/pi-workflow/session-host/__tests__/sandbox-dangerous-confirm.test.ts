/**
 * DANGEROUS_ARG_FORBIDDEN in-chat approval (live session `01a2a455`: 10× the
 * rule, 42× sandbox_exec, 23 compactions; live 2026-12-24 04:08: "Allow" ran
 * nothing because inline code always trips the argument metachar check).
 * Fail-closed by default; once / session / workspace / global run the call;
 * "deny" is remembered for the session; the allowlist, the executable name
 * and path containment are never bypassed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import { buildSandboxExecTool } from '../sandbox-exec-tool.js';
import { DENIED_FOR_SESSION_TEXT } from '../sandbox-dangerous-confirm.js';
import { sandboxApprovalDetail } from '../sandbox-approval-preview.js';

type Result = { isError?: boolean; content: Array<{ text: string }> };
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sbx-confirm-')));
/** Run the tool once with `params`. */
function run(opts: Record<string, unknown>, params: Record<string, unknown>): Promise<Result> {
  const tool = buildSandboxExecTool({ workspaceRoot: ws, getEnginePin: () => undefined, ...opts } as never);
  return tool.execute('c1', params as never, undefined as never, undefined as never, undefined as never) as Promise<Result>;
}
/** The live shape: inline code full of `( ) ; '` (shell:false ⇒ opaque data). */
const inlineCode = { executable: 'node', args: ['-e', "const fs=require('fs');console.log(6*7)"] };

describe('sandbox_exec DANGEROUS_ARG_FORBIDDEN in-chat approval', () => {
  let confirm: ReturnType<typeof vi.fn>;
  beforeEach(() => { confirm = vi.fn(); });

  it('no confirm callback ⇒ fail-closed isError (headless / unit tests)', async () => {
    const r = await run({}, inlineCode);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('DANGEROUS_ARG_FORBIDDEN');
  });

  it('"Allow once" REALLY runs inline code with ( ) ; \' (the live 04:08 bug)', async () => {
    confirm.mockResolvedValue('once');
    const r = await run({ confirmDangerousArg: confirm, deniedRules: new Set(), allowedKeys: new Set() }, inlineCode);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ executable: 'node', rule: 'DANGEROUS_ARG_FORBIDDEN', detail: 'node -e', cwd: ws }), undefined);
    expect(r.isError).toBeUndefined();
    expect(r.content[0].text).toMatch(/\n42\s*$/m);
  });

  it('"Allow in this chat session" asks once, then runs every later call of the same key', async () => {
    confirm.mockResolvedValue('session');
    const o = { confirmDangerousArg: confirm, deniedRules: new Set(), allowedKeys: new Set<string>() };
    expect((await run(o, inlineCode)).isError).toBeUndefined();
    expect((await run(o, inlineCode)).isError).toBeUndefined();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(o.allowedKeys.has('node -e')).toBe(true);
  });

  it('"Deny" refuses and the next call is refused WITHOUT a second card', async () => {
    confirm.mockResolvedValue('deny');
    const o = { confirmDangerousArg: confirm, deniedRules: new Set<string>(), allowedKeys: new Set() };
    expect((await run(o, inlineCode)).isError).toBe(true);
    const second = await run(o, inlineCode);
    expect(second.isError).toBe(true);
    expect(second.content[0].text).toBe(DENIED_FOR_SESSION_TEXT);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('a throwing approval request counts as Deny (fail-closed)', async () => {
    confirm.mockRejectedValue(new Error('no panel'));
    expect((await run({ confirmDangerousArg: confirm, deniedRules: new Set() }, inlineCode)).isError).toBe(true);
  });

  it('never bypasses EXECUTABLE_NOT_ALLOWED / executable-name metachars / path containment', async () => {
    confirm.mockResolvedValue('global');
    const o = { confirmDangerousArg: confirm, deniedRules: new Set(), allowedKeys: new Set() };
    expect((await run(o, { executable: 'bash', args: ['-c', 'ls'] })).content[0].text).toContain('EXECUTABLE_NOT_ALLOWED');
    expect((await run(o, { executable: 'node;rm', args: ['-e', '1'] })).content[0].text).toContain('SHELL_METACHARS_FORBIDDEN');
    expect((await run(o, { executable: 'node', args: ['x.js;rm'] })).content[0].text).toContain('SHELL_METACHARS_FORBIDDEN');
    expect((await run(o, { ...inlineCode, cwd: '../..' })).isError).toBe(true);
    expect(confirm).not.toHaveBeenCalled(); // none of them ever reached the card
  });

  it('the card detail shows executable, cwd and a capped, escaped args preview', () => {
    const d = sandboxApprovalDetail({ executable: 'python', args: ['-c', 'a\n'.repeat(200)], rule: 'DANGEROUS_ARG_FORBIDDEN', detail: 'python -c', cwd: ws });
    expect(d.executable).toBe('python');
    expect(d.cwd).toBe(ws);
    expect(d.args).toContain('\\n');
    expect(d.args).toContain('(400 chars)');
    expect(d.title).toContain('python -c');
  });
});
