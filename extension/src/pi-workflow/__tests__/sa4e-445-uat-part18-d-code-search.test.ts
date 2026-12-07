/**
 * SA4E-445 lane D — Q8 (P1, extension-only): `code_search` results are
 * filtered/counted against the worker's assignedScope in
 * ToolFeedback.onToolResult; the output always states `matchesInScope`,
 * including the "0 match in scope" case. No backend change needed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';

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
const searchResult = (text: string) => ({
  type: 'tool_result', toolName: 'code_search', toolCallId: `c${++n}`,
  input: { query: 'should support arbitrary runs' }, isError: false, content: [{ type: 'text', text }],
});
const textOf = (r: any): string => r.content.map((c: any) => c.text ?? '').join('');

const OUT_HIT = '[function] test_get_mcp_api_timeout\n  File: backend/servers/fastapi/tests/unit/x.test.ts:10\n  Sig: x';
const IN_HIT = `[function] helperInScope\n  File: ${SCOPE}/a.test.ts:12\n  Sig: y`;
const TWO_HITS = `Found 2 results for "q":\n\n${OUT_HIT}\n\n${IN_HIT}\n`;
const ONLY_OUT = `Found 20 results for "q":\n\n${OUT_HIT}\n`;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'd-cs-'));
  fs.mkdirSync(path.join(root, SCOPE), { recursive: true });
  fs.writeFileSync(path.join(root, SCOPE, 'a.test.ts'), 'x');
  setup(SCOPE);
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('Q8 — code_search matchesInScope reporting (extension-side)', () => {
  it('all hits out of scope ⇒ matchesInScope: 0 + clear message, out-of-scope hits removed', () => {
    // STC: Q8 AC1 — 20 hit ở backend/... ⇒ output có matchesInScope: 0, loại bỏ hit ngoài scope
    const r = h.tool_result(searchResult(ONLY_OUT));
    expect(textOf(r)).toContain('matchesInScope: 0');
    expect(textOf(r)).toContain(`inside "${SCOPE}/"`);
    expect(textOf(r)).toContain('Do NOT cite out-of-scope files');
    expect(textOf(r)).not.toContain('backend/servers/fastapi');
  });
  it('mixed hits ⇒ matchesInScope: K of N, keeps only in-scope hits', () => {
    // STC: Q8 AC3 — có hit trong scope ⇒ matchesInScope > 0, giữ đầy đủ hit trong scope
    const r = h.tool_result(searchResult(TWO_HITS));
    expect(textOf(r)).toContain(`matchesInScope: 1 of 2`);
    expect(textOf(r)).toContain(`${SCOPE}/a.test.ts:12`);
    expect(textOf(r)).not.toContain('backend/servers/fastapi');
  });
  it('no assignedScope (coordinator/main tab) ⇒ result passes through unchanged', () => {
    // STC: Q8 AC2 — không có assignedScope ⇒ giữ nguyên, không regression
    setup(undefined);
    expect(h.tool_result(searchResult(ONLY_OUT))).toBeUndefined();
  });
  it('result without File: lines is left alone', () => {
    expect(h.tool_result(searchResult('Found 0 results for "q":\n'))).toBeUndefined();
  });
});
