/**
 * SA4E-445 Vòng 2.5 — REPLAY of the `mem_search` compaction in the REAL
 * tool-feedback wiring (Tầng 1) + the `grep` scope default.
 *
 * THE MEASURED DEFECTS (UAT r2):
 *   1. the `mem_search` result of 61.050 chars entered the context AS IS ⇒
 *      the 16K worker died before it wrote its report (the context overflow);
 *   2. a `grep` WITHOUT a path searched the WHOLE repo (the SDK default is the
 *      workspace root) ⇒ a worker read files outside its scope and the result
 *      blew the context.
 *
 * THE FIX: the extension compacts the result (the ID + the title + the path of
 * every entry) and offloads the raw payload to the session temp-KB — the
 * evidence survives the compaction.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../session-host/tool-feedback-extension.js';
import { clearTempKbStore } from '../session-host/temp-kb-compaction-store.js';
import {
  MEM_SEARCH_COMPACTED_MARKER, MEM_SEARCH_COMPACT_MIN_CHARS,
} from '../session-host/mem-search-compaction.js';
import { memResultText } from './sa4e-445-vong25-mem-fixtures.js';

type H = (e: any) => any;

const SCOPE = 'e2e/src/screenplay/interactions';

describe('SA4E-445 Vòng 2.5 — the mem_search result is compacted BEFORE the context', () => {
  let root = '';
  let h: Record<string, H> = {};
  let n = 0;
  let sessionId = '';

  const call = (toolName: string, input: Record<string, unknown>) =>
    h.tool_call({ toolName, toolCallId: `c${++n}`, input });
  const result = (tool: string, input: Record<string, unknown>, text: string) => ({
    type: 'tool_result', toolName: tool, toolCallId: `c${++n}`, input, isError: false,
    content: [{ type: 'text', text }],
  });
  const textOf = (r: any): string => (r?.content ?? []).map((c: any) => c.text ?? '').join('');

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-mem-'));
    fs.mkdirSync(path.join(root, SCOPE), { recursive: true });
    sessionId = `sess-${Date.now()}-${Math.random()}`;
    const ext = createToolFeedbackExtension({ workspaceRoot: root, assignedScope: SCOPE, sessionId });
    h = {};
    ext.factory({ on: (ev: string, fn: H) => { h[ev] = fn; return () => {}; } } as never);
    h.agent_start({});
  });
  afterEach(() => { clearTempKbStore(sessionId); fs.rmSync(root, { recursive: true, force: true }); });

  it('MỤC 5-10: a big mem_search result is compacted (the raw is offloaded)', () => {
    const raw = memResultText(8, 61052);
    const patched = h.tool_result(result('mem_search', { query: 'rules' }, raw));
    const text = textOf(patched);
    expect(text).toContain(MEM_SEARCH_COMPACTED_MARKER);
    expect(text).toContain('#653347');
    expect(text.length).toBeLessThan(4000);
    expect(text).not.toContain('Content: xxxx');
    // The evidence survives the compaction (the local temp-KB keeps the raw).
    const storeFile = path.join(root, '.code-intel', 'sessions', sessionId, 'temp-kb-compaction.json');
    expect(fs.existsSync(storeFile)).toBe(true);
    expect(fs.readFileSync(storeFile, 'utf8')).toContain('The business rule 0 of the reviewed ticket');
  });

  it('MỤC 5-11: a SMALL mem_search result is NOT patched', () => {
    const raw = 'Found 1 results:\n\n[REQUIREMENT] one rule\n  ID: 1 | Tier: project | Scope: PROJECT | Source: a.md | Score: 0.9\n';
    const patched = h.tool_result(result('mem_search', { query: 'rules' }, raw));
    expect(patched).toBeUndefined();
  });

  it('MỤC 5-12: the compaction threshold is 4.000 chars', () => {
    expect(MEM_SEARCH_COMPACT_MIN_CHARS).toBe(4000);
  });

  it('MỤC 5-13: a grep WITHOUT a path defaults to the scope dir', () => {
    const input: Record<string, unknown> = { pattern: 'await' };
    call('grep', input);
    expect(input.path).toBe(SCOPE);
  });

  it('MỤC 5-14: a grep WITH a path keeps its path', () => {
    const input: Record<string, unknown> = { pattern: 'await', path: SCOPE };
    call('grep', input);
    expect(input.path).toBe(SCOPE);
  });
});
