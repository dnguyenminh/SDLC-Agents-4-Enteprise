/**
 * SA4E-454 dot 8.6 Muc 4 + 5 — the batch-scope LOCK + the worker model label.
 *
 * Muc 4 (live `15eb370a`): a batch `#files=5 files` worker read 17–20 files
 * outside its explicit batch (14.1 + 10.4 minutes) and burst the 30-minute
 * delegation budget — the Round-2 verifier never spawned. The lock keeps ONLY
 * the batch files (+ 1 same-stem test sibling) and at most TWO distinct
 * dependency files inside the base dir; the 3rd distinct read is blocked.
 *
 * Muc 5 (live `15eb370a`): the worker tab's model label showed the global
 * default (`Bonsai-8B`) while the worker really ran `qwen-text` — the tab
 * now carries the real model and the webview never falls back to a stale one.
 */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createToolFeedbackExtension } from '../tool-feedback-extension.js';
import { installChatDom, loadChatModules } from '../../../chat-panel/__tests__/chat-webview-harness';

type S = Record<string, any>;

/** Build a workspace with the live-like batch shape. */
function makeWorkspace(): string {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd86-batch-'));
  for (const f of [
    'batch/index.ts', 'batch/types.ts', 'batch/config/index.ts',
    'batch/config/schema.ts', 'batch/server/HttpServer.ts',
  ]) {
    const abs = path.join(ws, f);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, 'export const x = 1;\n');
  }
  return ws;
}

/** The tool_call verdict of the extension for ONE read. */
function readVerdict(h: Record<string, (e: never) => unknown>, file: string): unknown {
  return h.tool_call({ toolName: 'read', toolCallId: `c-${file}`, input: { path: file } });
}

describe('SA4E-454 dot 8.6 Muc 4 — the batch `#files=` lock', () => {
  /** The hooks map of a tool-feedback extension over ONE scope. */
  function hooksOf(scope: string | undefined): Record<string, (e: never) => unknown> {
    const h: Record<string, (e: never) => unknown> = {};
    createToolFeedbackExtension({ workspaceRoot: ws, assignedScope: scope })
      .factory({ on: (ev: string, fn: (e: never) => unknown) => { h[ev] = fn; } } as never);
    h.agent_start({} as never);
    return h;
  }

  let ws: string;
  beforeEach(() => { ws = makeWorkspace(); });

  it('batch files + 2 dependencies pass; the 3rd distinct file is BLOCKED', () => {
    const h = hooksOf('batch#files=batch/index.ts,batch/types.ts');
    expect(readVerdict(h, 'batch/index.ts')).toBeUndefined(); // in the batch
    expect(readVerdict(h, 'batch/types.ts')).toBeUndefined(); // in the batch
    expect(readVerdict(h, 'batch/config/index.ts')).toBeUndefined(); // dependency #1
    expect(readVerdict(h, 'batch/config/schema.ts')).toBeUndefined(); // dependency #2
    expect(readVerdict(h, 'batch/config/index.ts')).toBeUndefined(); // re-read of dep #1

    const blocked = readVerdict(h, 'batch/server/HttpServer.ts') as { block: boolean; reason: string };
    expect(blocked?.block).toBe(true);
    expect(blocked?.reason).toContain('BATCH_SCOPE_LIMIT');
    expect(blocked?.reason).toContain('batch/index.ts, batch/types.ts');

    // the test sibling + the batch files are ALWAYS allowed (even after the limit)
    expect(readVerdict(h, 'batch/index.test.ts')).toBeUndefined();
    expect(readVerdict(h, 'batch/types.ts')).toBeUndefined();
  });

  it('a NON-batch scope is a 100% no-op (the legacy scope-dir rule holds)', () => {
    const h = hooksOf('batch');
    for (const f of ['batch/index.ts', 'batch/config/index.ts', 'batch/server/HttpServer.ts']) {
      expect(readVerdict(h, f)).toBeUndefined();
    }
  });

  it('a worker WITHOUT a scope never sees the lock', () => {
    const h = hooksOf(undefined);
    expect(readVerdict(h, 'batch/server/HttpServer.ts')).toBeUndefined();
  });
});

describe('SA4E-454 dot 8.6 Muc 5 — the worker tab carries the REAL model', () => {
  beforeEach(() => { installChatDom(); });

  it('payload.model wins; switching to the worker shows it on #model-label', () => {
    const posted: Array<Record<string, unknown>> = [];
    const S = loadChatModules(posted) as S;
    const root = S.tabs[0].id;
    S.setModel('prism-ml/Bonsai-8B-gguf:Q1_0'); // the stale global default
    S.createTabFromHost({ payload: { tabId: 'w1', parentTabId: root, title: 'dev', model: 'qwen-text' } });
    expect(S.getTab('w1').model).toBe('qwen-text');
    S.switchToTab('w1');
    expect(document.getElementById('model-label')?.textContent).toContain('qwen-text');
  });

  it('an empty model falls back to the parent, then to the ACTIVE model (never a stale label)', () => {
    const S = loadChatModules() as S;
    const root = S.tabs[0].id;
    S.setModel('qwen-text');
    S.createTabFromHost({ payload: { tabId: 'w1', parentTabId: root, title: 'dev' } });
    expect(S.getTab('w1').model).toBe('qwen-text'); // the parent's/active model
    S.createTabFromHost({ payload: { tabId: 'w2', parentTabId: root, title: 'qa', model: 'kimi-k2' } });
    expect(S.getTab('w2').model).toBe('kimi-k2'); // explicit always wins
  });
});
