/** A1 + A2: tool-feedback extension driven through a fake `pi` handler registry. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../tool-feedback-extension.js';

type H = (e: any) => any;
let root: string;
let h: Record<string, H>;
let n = 0;

function setup(): void {
  h = {};
  const ext = createToolFeedbackExtension({ workspaceRoot: root });
  ext.factory({ on: (ev: string, fn: H) => { h[ev] = fn; return () => {}; } } as never);
  h.agent_start({});
}
const miss = (p: string) => ({
  type: 'tool_result', toolName: 'read', toolCallId: `c${++n}`, input: { path: p }, isError: true,
  content: [{ type: 'text', text: `ENOENT: no such file or directory, access '${path.join(root, p)}'` }],
});
const ok = (tool: string, input: Record<string, unknown>, text = 'line1\nline2') => ({
  type: 'tool_result', toolName: tool, toolCallId: `c${++n}`, input, isError: false, content: [{ type: 'text', text }],
});
const ctx = (ids: string[], text = 'line1\nline2') => ({
  messages: ids.map((id) => ({ role: 'toolResult', toolCallId: id, content: [{ type: 'text', text }] })),
});
const textOf = (r: any): string => r.content.map((c: any) => c.text).join('');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'tfe-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'real.ts'), 'export const a = 1;\n');
  setup();
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('A1 ENOENT feedback', () => {
  it('appends the REAL listing with exact names', () => {
    const r = h.tool_result(miss('src/reel.ts'));
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('[REAL LISTING of');
    expect(textOf(r)).toContain('real.ts');
  });
  it('blocks the 3rd read in a directory after 2 misses, ls unblocks', () => {
    h.tool_result(miss('src/a.ts'));
    h.tool_result(miss('src/b.ts'));
    const blocked = h.tool_call({ toolName: 'read', toolCallId: 'x', input: { path: 'src/c.ts' } });
    expect(blocked.block).toBe(true);
    expect(blocked.reason).toContain('Run ls on');
    h.tool_result(ok('ls', { path: 'src' }));
    expect(h.tool_call({ toolName: 'read', toolCallId: 'y', input: { path: 'src/c.ts' } })).toBeUndefined();
  });
  it('a miss in a different directory does not count', () => {
    h.tool_result(miss('src/a.ts'));
    h.tool_result(miss('other/b.ts'));
    expect(h.tool_call({ toolName: 'read', toolCallId: 'x', input: { path: 'src/c.ts' } })).toBeUndefined();
  });
  it('a successful read in the directory clears the state and guardRead never blocks an existing file', () => {
    h.tool_result(miss('src/a.ts'));
    h.tool_result(miss('src/b.ts'));
    expect(h.tool_call({ toolName: 'read', toolCallId: 'r-ok', input: { path: 'src/real.ts' } })).toBeUndefined();
    h.tool_result(ok('read', { path: 'src/real.ts' }));
    expect(h.tool_call({ toolName: 'read', toolCallId: 'x', input: { path: 'src/c.ts' } })).toBeUndefined();
  });
  it('sanitizes malformed leading dot before a Windows drive letter (.c:/...) in tool_call', () => {
    const absReal = path.join(root, 'src', 'real.ts').replace(/\\/g, '/');
    const callEvt = { toolName: 'read', toolCallId: 'win-dot', input: { path: `.${absReal}` } };
    expect(h.tool_call(callEvt)).toBeUndefined();
    expect(callEvt.input.path).toBe(absReal);
  });
  it('foreign (non-ENOENT) errors and unparsable input are untouched', () => {
    const e = { ...miss('src/a.ts'), content: [{ type: 'text', text: 'EACCES: permission denied' }] };
    expect(h.tool_result(e)).toBeUndefined();
    expect(h.tool_result({ ...miss('x'), input: { nope: 1 } })).toBeUndefined();
  });
  it('a deep missing path lists the nearest existing ancestor', () => {
    const r = h.tool_result(miss('src/x/y/z.ts'));
    expect(textOf(r)).toContain('real.ts');
  });
});

describe('A2 read dedupe', () => {
  it('second identical read returns the already-read indicator with the ordinal', () => {
    const first = ok('read', { path: 'src/real.ts' });
    expect(h.tool_result(first)).toBeUndefined();
    h.context(ctx([first.toolCallId]));
    const r = h.tool_result(ok('read', { path: 'src/real.ts' }));
    expect(textOf(r)).toContain('[ALREADY READ]');
    expect(textOf(r)).toContain('#1');
    expect(r.isError).toBeUndefined();
  });
  it('after agent_start the full text is returned again', () => {
    const first = ok('read', { path: 'src/real.ts' });
    h.tool_result(first);
    h.context(ctx([first.toolCallId]));
    h.agent_start({});
    expect(h.tool_result(ok('read', { path: 'src/real.ts' }))).toBeUndefined();
  });
  it('after simulated eviction or [evicted tool_call_id=...] stub (even on tiny files) the full text is returned again', () => {
    const first = ok('read', { path: 'src/real.ts' }, 'tiny');
    h.tool_result(first);
    h.context(ctx([first.toolCallId], `[evicted tool_call_id=${first.toolCallId}]`));
    expect(h.tool_result(ok('read', { path: 'src/real.ts' }, 'tiny'))).toBeUndefined();
  });
  it('a different range is not deduped; a file change invalidates', () => {
    const first = ok('read', { path: 'src/real.ts' });
    h.tool_result(first);
    h.context(ctx([first.toolCallId]));
    expect(h.tool_result(ok('read', { path: 'src/real.ts', offset: 5 }))).toBeUndefined();
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(root, 'src', 'real.ts'), future, future);
    expect(h.tool_result(ok('read', { path: 'src/real.ts' }))).toBeUndefined();
  });
  it('an edit invalidates the record; read_code_block is deduped by range', () => {
    const first = ok('read', { path: 'src/real.ts' });
    h.tool_result(first);
    h.tool_result(ok('edit', { path: 'src/real.ts' }, 'edited'));
    h.context(ctx([first.toolCallId]));
    expect(h.tool_result(ok('read', { path: 'src/real.ts' }))).toBeUndefined();
    const b = ok('read_code_block', { file_path: 'src/real.ts', start_line: 1, end_line: 1 });
    h.tool_result(b);
    h.context(ctx([b.toolCallId]));
    const r = h.tool_result(ok('read_code_block', { file_path: 'src/real.ts', start_line: 1, end_line: 1 }));
    expect(textOf(r)).toContain('[ALREADY READ]');
  });
});
