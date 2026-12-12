/**
 * SA4E-445 lane D — Q6 (P0: `ls` must not escape scope past ONE ancestor and
 * must share the SAME scope decision as grep/read) + Q7 (P1: `ls` output and
 * `[REAL LISTING]` must carry full workspace-relative paths, never bare names).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';
import { formatListing, listNearestExistingDir } from '../parent-dir-listing.js';

type H = (e: any) => any;
let root: string;
let h: Record<string, H>;
let n = 0;

const SCOPE = 'extension/src/pi-workflow/peer/__tests__';

function setup(assignedScope?: string): void {
  h = {};
  const ext = createToolFeedbackExtension({ workspaceRoot: root, assignedScope });
  ext.factory({ on: (ev: string, fn: H) => { h[ev] = fn; return () => {}; } } as never);
  h.agent_start({});
}
const call = (toolName: string, input: Record<string, unknown>) =>
  h.tool_call({ toolName, toolCallId: `c${++n}`, input });
const result = (tool: string, input: Record<string, unknown>, text: string, isError = false) => ({
  type: 'tool_result', toolName: tool, toolCallId: `c${++n}`, input, isError, content: [{ type: 'text', text }],
});
const textOf = (r: any): string => r.content.map((c: any) => c.text ?? '').join('');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'd-ls-'));
  fs.mkdirSync(path.join(root, SCOPE), { recursive: true });
  fs.mkdirSync(path.join(root, 'backend/src/modules/pega/harness-schema/generator'), { recursive: true });
  fs.writeFileSync(path.join(root, 'backend/src/modules/pega/harness-schema/HarnessSchemaGenerator.ts'), 'x');
  fs.writeFileSync(path.join(root, SCOPE, 'a.test.ts'), 'x');
  setup(SCOPE);
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('Q6 — ls scope escape limited to 1 ancestor, unified with other tools', () => {
  it('ls "." (workspace root) is BLOCKED for a deep scope', () => {
    // STC: Q6 AC1 — scope .../__tests__/ ⇒ ls "." bị chặn
    const blocked = call('ls', { path: '.' });
    expect(blocked?.block).toBe(true);
    expect(blocked?.reason).toContain('OUT_OF_SCOPE');
  });
  it('ls on the single parent of the scope is ALLOWED (1 level), 2 levels up is blocked', () => {
    // STC: Q6 AC1 — ls "extension/src/pi-workflow/peer" được phép (1 cấp)
    expect(call('ls', { path: 'extension/src/pi-workflow/peer' })).toBeUndefined();
    const twoUp = call('ls', { path: 'extension/src' });
    expect(twoUp?.block).toBe(true);
  });
  it('ls and grep reach the SAME conclusion for the same path', () => {
    // STC: Q6 AC2 — ls "." và grep {path:"."} cùng bị chặn
    expect(call('ls', { path: '.' })?.block).toBe(true);
    expect(call('grep', { path: '.' })?.block).toBe(true);
    expect(call('ls', { path: 'extension/src/pi-workflow/peer/__tests__' })).toBeUndefined();
    expect(call('grep', { path: 'extension/src/pi-workflow/peer/__tests__' })).toBeUndefined();
  });
  it('without assignedScope nothing is blocked (coordinator/main tab)', () => {
    setup(undefined);
    expect(call('ls', { path: '.' })).toBeUndefined();
  });
});

describe('Q7 — ls output carries full workspace-relative paths', () => {
  it('onToolResult rewrites bare ls entries to workspace-relative paths', () => {
    // STC: Q7 AC1 — mỗi mục là đường dẫn đầy đủ tương đối workspace
    const dir = 'backend/src/modules/pega/harness-schema';
    const r = h.tool_result(result('ls', { path: dir }, 'generator/\nHarnessSchemaGenerator.ts'));
    expect(textOf(r)).toContain(`${dir}/generator/`);
    expect(textOf(r)).toContain(`${dir}/HarnessSchemaGenerator.ts`);
    expect(textOf(r)).not.toMatch(/(^|\n)generator\//);
  });
  it('invariant: every path emitted from patched ls output exists on disk', () => {
    // STC: Q7 AC3 — path sinh ra từ output ls đều tồn tại trên đĩa
    const dir = 'backend/src/modules/pega/harness-schema';
    const r = h.tool_result(result('ls', { path: dir }, 'generator/\nHarnessSchemaGenerator.ts'));
    for (const line of textOf(r).split('\n')) {
      expect(fs.existsSync(path.join(root, line))).toBe(true);
    }
  });
  it('truncation notices after the first blank line are preserved verbatim', () => {
    const r = h.tool_result(result('ls', { path: 'backend' }, 'src/\n\n500 entries limit reached.'));
    expect(textOf(r)).toContain('backend/src/');
    expect(textOf(r)).toContain('500 entries limit reached.');
  });
  it('[REAL LISTING] from parent-dir-listing has no bare names', () => {
    // STC: Q7 AC2 — [REAL LISTING] không còn mục nào chỉ là tên trần
    const l = listNearestExistingDir(root, path.join(root, SCOPE, 'missing.ts'));
    const out = formatListing(l);
    expect(out).toContain(`${SCOPE}/a.test.ts`);
    expect(out).not.toMatch(/\] a\.test\.ts/);
  });
});
