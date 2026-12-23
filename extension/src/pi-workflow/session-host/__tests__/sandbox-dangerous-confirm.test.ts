/**
 * DANGEROUS_ARG_FORBIDDEN confirm dialog (live session `01a2a455`: 10× the
 * rule, 42× sandbox_exec, 23 compactions). Fail-closed by default; "Allow once"
 * runs the call; "Deny" is remembered for the session; no other rule is ever
 * bypassed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import { buildSandboxExecTool } from '../sandbox-exec-tool.js';
import { DENIED_FOR_SESSION_TEXT } from '../sandbox-dangerous-confirm.js';
import { dangerousArgMessage } from '../sandbox-confirm-dialog.js';

type Result = { isError?: boolean; content: Array<{ text: string }> };
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sbx-confirm-')));
/** Run the tool once with `params`. */
function run(opts: Record<string, unknown>, params: Record<string, unknown>): Promise<Result> {
  const tool = buildSandboxExecTool({ workspaceRoot: ws, getEnginePin: () => undefined, ...opts } as never);
  return tool.execute('c1', params as never, undefined as never, undefined as never, undefined as never) as Promise<Result>;
}
// node -p prints the expression; '6*7' carries NO shell metachar (only the -p flag is dangerous).
const pyDashC = { executable: 'node', args: ['-p', '6*7'] };

describe('sandbox_exec DANGEROUS_ARG_FORBIDDEN confirm', () => {
  let confirm: ReturnType<typeof vi.fn>;
  beforeEach(() => { confirm = vi.fn(); });

  it('no confirm callback ⇒ fail-closed isError (headless / unit tests)', async () => {
    const r = await run({}, pyDashC);
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('DANGEROUS_ARG_FORBIDDEN');
  });

  it('"Allow once" runs the real command once', async () => {
    confirm.mockResolvedValue(true);
    const r = await run({ confirmDangerousArg: confirm, deniedRules: new Set() }, pyDashC);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ executable: 'node', rule: 'DANGEROUS_ARG_FORBIDDEN', cwd: ws }));
    expect(r.isError).toBeUndefined();
    expect(r.content[0].text).toContain('exitCode=0');
    expect(r.content[0].text).toMatch(/\n42\s*$/m);
  });

  it('"Deny" refuses and the next call is refused WITHOUT a second dialog', async () => {
    confirm.mockResolvedValue(false);
    const denied = new Set<string>();
    const first = await run({ confirmDangerousArg: confirm, deniedRules: denied }, pyDashC);
    const second = await run({ confirmDangerousArg: confirm, deniedRules: denied }, pyDashC);
    expect(first.isError).toBe(true);
    expect(second.isError).toBe(true);
    expect(second.content[0].text).toBe(DENIED_FOR_SESSION_TEXT);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('a throwing dialog counts as Deny (fail-closed)', async () => {
    confirm.mockRejectedValue(new Error('no window'));
    const r = await run({ confirmDangerousArg: confirm, deniedRules: new Set() }, pyDashC);
    expect(r.isError).toBe(true);
  });

  it('never bypasses EXECUTABLE_NOT_ALLOWED / SHELL_METACHARS_FORBIDDEN / path containment', async () => {
    confirm.mockResolvedValue(true);
    const o = { confirmDangerousArg: confirm, deniedRules: new Set() };
    expect((await run(o, { executable: 'bash', args: ['-c', 'ls'] })).content[0].text).toContain('EXECUTABLE_NOT_ALLOWED');
    expect((await run(o, { executable: 'node', args: ['x.js;rm'] })).content[0].text).toContain('SHELL_METACHARS_FORBIDDEN');
    // Allowed once, but the inline code carries metachars ⇒ still refused after the dialog.
    const meta = await run(o, { executable: 'node', args: ['-e', 'process.exit(0)'] });
    expect(meta.isError).toBe(true);
    expect(meta.content[0].text).toContain('SHELL_METACHARS_FORBIDDEN');
    const escaped = await run(o, { executable: 'node', args: ['-p', '1'], cwd: '../..' });
    expect(escaped.isError).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1); // only the metachar case reached the dialog
  });

  it('the dialog text shows executable, cwd and a capped, escaped args preview', () => {
    const msg = dangerousArgMessage({ executable: 'python', args: ['-c', 'a\n'.repeat(200)], rule: 'DANGEROUS_ARG_FORBIDDEN', detail: 'python -c', cwd: ws });
    expect(msg).toContain('Executable: python');
    expect(msg).toContain(`Working dir: ${ws}`);
    expect(msg).toContain('\\n');
    expect(msg).toContain('(400 chars)');
  });
});
