// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.4 — Mục 3 + Mục 4:
 *  1. BARE-FILENAME scope resolution: a worker/verifier citing `WaitForText.ts`
 *     (no separator) gets it REWRITTEN to `<scope>/WaitForText.ts` when the
 *     file exists inside the scope — instead of a blocking OUT_OF_SCOPE that
 *     lost the Golden Bug F-03 (dogfood 2026-12-16). Traversal + missing
 *     files stay BLOCKED (the security boundary never widens).
 *  2. Left Rail: the ★ Coordinator gauge updates IN PLACE on every context
 *     event (the old early-return on root tabs froze it at 0).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../../pi-workflow/session-host/tool-feedback-extension.js';
import { resolveBareScopePath } from '../../pi-workflow/session-host/scope-decision.js';
import { installChatDom, loadChatModules } from './chat-webview-harness';

const SCOPE = 'e2e/src/screenplay/interactions';
type H = (e: any) => any;

describe('SA4E-454 dot 8.4 — bare-filename OUT_OF_SCOPE auto-resolve', () => {
  let root: string;
  let h: Record<string, H>;
  let n = 0;

  function setup(assignedScope?: string): void {
    h = {};
    const ext = createToolFeedbackExtension({ workspaceRoot: root, assignedScope });
    ext.factory({ on: (ev: string, fn: H) => { h[ev] = fn; return () => {}; } } as never);
    h.agent_start({});
  }
  const call = (toolName: string, input: Record<string, unknown>) =>
    h.tool_call({ toolName, toolCallId: `c${++n}`, input });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'd84-scope-'));
    fs.mkdirSync(path.join(root, SCOPE), { recursive: true });
    fs.writeFileSync(path.join(root, SCOPE, 'WaitForText.ts'), 'export class WaitForText {}');
    fs.writeFileSync(path.join(root, 'other.ts'), 'x');
    setup(SCOPE);
  });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('read_code_block("WaitForText.ts") resolves to <scope>/WaitForText.ts — NOT blocked', () => {
    const input = { file_path: 'WaitForText.ts' };
    const blocked = call('read_code_block', input);
    expect(blocked).toBeUndefined();
    expect(input.file_path).toBe(`${SCOPE}/WaitForText.ts`);
  });

  it('read/grep with a bare `path` are rewritten the same way', () => {
    const readFile = { path: 'WaitForText.ts' };
    expect(call('read', readFile)).toBeUndefined();
    expect(readFile.path).toBe(`${SCOPE}/WaitForText.ts`);
    const grepFile = { path: 'WaitForText.ts' };
    expect(call('grep', grepFile)).toBeUndefined();
    expect(grepFile.path).toBe(`${SCOPE}/WaitForText.ts`);
  });

  it('traversal and missing files stay BLOCKED (no security widening)', () => {
    const up = call('read_code_block', { file_path: '../other.ts' });
    expect(up?.block).toBe(true);
    expect(up?.reason).toContain('OUT_OF_SCOPE');
    const missing = call('read_code_block', { file_path: 'nonexistent.ts' });
    expect(missing?.block).toBe(true);
    expect(missing?.reason).toContain('OUT_OF_SCOPE');
    const escape = call('read_code_block', { file_path: '../../other.ts' });
    expect(escape?.block).toBe(true);
  });

  it('nested/absolute paths keep the old behaviour (never treated as bare)', () => {
    const nested = call('read_code_block', { file_path: `${SCOPE}/WaitForText.ts` });
    expect(nested).toBeUndefined(); // inside scope, unchanged
    const outside = call('read_code_block', { file_path: 'other.ts' });
    // `other.ts` exists at the workspace ROOT, not inside the scope ⇒ blocked.
    expect(outside?.block).toBe(true);
  });

  it('resolveBareScopePath unit: separators, missing dir, trailing slash', () => {
    expect(resolveBareScopePath(root, SCOPE, 'WaitForText.ts')).toBe(`${SCOPE}/WaitForText.ts`);
    expect(resolveBareScopePath(root, SCOPE, 'no/slash.ts')).toBeUndefined();
    expect(resolveBareScopePath(root, SCOPE, 'back\\slash.ts')).toBeUndefined();
    expect(resolveBareScopePath(root, SCOPE, 'ghost.ts')).toBeUndefined();
    expect(resolveBareScopePath(root, `${SCOPE}/`, 'WaitForText.ts')).toBe(`${SCOPE}/WaitForText.ts`);
    expect(resolveBareScopePath(root, '', 'WaitForText.ts')).toBeUndefined();
  });
});

describe('SA4E-454 dot 8.4 — Left Rail coordinator gauge updates in place', () => {
  beforeEach(() => { installChatDom(); });

  it('★ Coordinator .subagent-meta tracks tokenCount 0 → 14200/32800 without a rebuild', () => {
    const S = loadChatModules() as Record<string, any>;
    const rootTab = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: 'w1', parentTabId: rootTab, role: 'dev-agent' } });
    const rail = document.getElementById('subagent-rail') as HTMLElement;
    const coord = rail.querySelector('.subagent-item.coordinator') as HTMLElement;
    expect(coord.getAttribute('data-tab-id')).toBe(rootTab);
    expect((coord.querySelector('.subagent-meta') as HTMLElement).textContent).toContain('0 /');

    const coordTab = S.getTab(rootTab);
    coordTab.tokenCount = 14200;
    coordTab.maxTokens = 32800;
    S.updateSubagentRailItem(rootTab); // the OLD code returned here (!parentTabId)

    expect((coord.querySelector('.subagent-meta') as HTMLElement).textContent)
      .toBe('14.2K / 32.8K (43%)');
    // the element was updated IN PLACE — same DOM node, no rebuild
    expect(rail.querySelector('.subagent-item.coordinator')).toBe(coord);
  });

  it('worker items still update in place (no regression on the sub-agent path)', () => {
    const S = loadChatModules() as Record<string, any>;
    const rootTab = S.activeTabId;
    S.createTabFromHost({ payload: { tabId: 'w1', parentTabId: rootTab, role: 'dev-agent' } });
    const item = () => document.querySelectorAll('#subagent-rail .subagent-item:not(.coordinator)')[0] as HTMLElement;
    const tab = S.getTab('w1');
    tab.tokenCount = 5000;
    tab.maxTokens = 32800;
    S.updateSubagentRailItem('w1');
    expect((item().querySelector('.subagent-meta') as HTMLElement).textContent)
      .toContain('5K / 32.8K');
  });
});