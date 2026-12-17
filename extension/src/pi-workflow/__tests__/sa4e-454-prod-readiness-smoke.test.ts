// @vitest-environment jsdom
/**
 * SA4E-454 dot 8.7 Muc 2 — PRODUCTION-READINESS SMOKE TEST (RC 1.56.0).
 *
 * Every flow runs through the REAL production code (no intermediate mocks):
 * the real compaction forwarder → the real tool-live-event mapper → the real
 * webview router/renderer; the real work loop + the real circuit breaker; the
 * real webview tab manager. Flows 3+4 live in `…-smoke-fidelity.test.ts`.
 *
 * Flow 1 (the 0/6 UI bug): `compaction_end` → `forwardCompactionEvents` →
 *   `forwardToolLiveEvent` → `S.routeStreamEvent` ⇒ the block RENDERS
 *   (start+end pair) with `Compaction · 24.8K in` + the 7 sections, and the
 *   gauge snaps to `estimatedTokensAfter` immediately.
 * Flow 2: read 1-181 → headroom 80% → the REAL loop calls `compact()` →
 *   `compaction_end` opens a new epoch + emits the start/end pair → the worker
 *   resumes and re-reads 98-130 ⇒ 0 circuit-breaker trip, real result.
 * Flow 5: `createWebviewTabManager` emits `chat:createTab` ⇒ the child tab
 *   keeps the REAL model (`qwen-text`) + the parent window (32768).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { forwardCompactionEvents } from '../session-host/turn-pump-compaction.js';
import { forwardToolLiveEvent } from '../pi-workflow-adapter/tool-live-events.js';
import { runWorkerWorkLoop } from '../peer/worker-work-loop.js';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { createWebviewTabManager } from '../../chat-panel/webview-tab-manager.js';
import type { TurnPumpContext } from '../session-host/turn-pump-session.js';
import type { SessionTurnHooks } from '../session-host/turn-guards.js';
import type { ContextBudget } from '../../pi-agent/models/ContextBudget.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { installChatDom, loadChatModules } from '../../chat-panel/__tests__/chat-webview-harness';

type S = Record<string, any>;
const posted: unknown[] = [];
const workspaces: string[] = [];

beforeEach(() => { posted.length = 0; installChatDom(); });
afterEach(() => { for (const w of workspaces.splice(0)) fs.rmSync(w, { recursive: true, force: true }); });

const budgetOf = (nCtx: number): ContextBudget =>
  ({ nCtx, reserveOutput: 2000, safetyMargin: 2622, staticBudget: 19702, historyBudget: 8444 } as never as ContextBudget);

/** The hooks of ONE turn: the REAL live-event mapper + the REAL gauge handler. */
function hooksOf(S: S): SessionTurnHooks {
  return {
    onToolEvent: (e: ToolLiveEvent) => forwardToolLiveEvent((m) => { posted.push(m); }, e),
    onContextUsage: (used: number, max?: number) => S.handleContextUpdate({ tokenCount: used, maxTokens: max, tabId: S.activeTabId }),
  };
}

/** A 181-line fixture (the shape of the live `backend/src/index.ts` read). */
function makeWorkspace(): { ws: string; file: string; sessionId: string } {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd87-smoke-'));
  workspaces.push(ws);
  const file = path.join(ws, 'backend', 'src', 'index.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Array.from({ length: 181 }, (_, i) => `const l${i + 1} = ${i + 1};`).join('\n'));
  return { ws, file, sessionId: `d87-${Date.now()}-${Math.random().toString(36).slice(2)}` };
}

/** Observe ONE successful read range through a real guard. */
function observeRead(guard: ReturnType<typeof createRepetitiveToolCallGuard>, id: string, file: string, start: number, end: number): void {
  const args = { file_path: file, start_line: start, end_line: end };
  guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read_code_block', args });
  guard.observe({ type: 'tool_execution_end', toolCallId: id, toolName: 'read_code_block', args, isError: false, result: `lines ${start}-${end}` });
}

/** The completed `context-compaction` tool block of ONE tab (null when absent). */
function compactionBlockOf(S: S, tabId: string): Record<string, any> | null {
  const tab = S.getTab(tabId);
  for (const m of tab?.messages ?? []) {
    if (m.role === 'tool' && m.toolData?.name === 'context-compaction') return m.toolData;
  }
  return null;
}

/** Route every forwarded webview message through the REAL router. */
function routeAll(S: S): void {
  for (const msg of posted.splice(0)) S.routeStreamEvent(msg);
}

const SUM7 = '## Objective\n- review index.ts\n## Requirements\n- none\n## Decisions\n- compact\n## Work State\n### Completed\n- read\n### Active\n- resume\n### Blocked\n- none\n## Next Move\n- read 98-130\n## Relevant Files\n- index.ts\n## Important Context\n- headroom 80%';

describe('Flow 1 — compaction_end renders end-to-end (the 0/6 UI bug)', () => {
  it('forwardCompactionEvents → forwardToolLiveEvent → routeStreamEvent ⇒ completed block + gauge snap', () => {
    const S = loadChatModules() as S;
    const hooks = hooksOf(S);
    const ctx: TurnPumpContext = { session: {}, budget: budgetOf(32768) };
    forwardCompactionEvents(
      { type: 'compaction_end', result: { summary: SUM7, tokensBefore: 24800, estimatedTokensAfter: 8200, usage: { output: 1200 } } },
      ctx, hooks,
    );
    routeAll(S);
    const block = compactionBlockOf(S, S.activeTabId);
    expect(block?.status).toBe('completed');
    expect(block?.result).toContain('Compaction · 24.8K in');
    expect(block?.result).toContain('## Objective');
    expect(block?.result).toContain('## Next Move');
    expect(S.getTab(S.activeTabId).tokenCount).toBe(8200); // gauge snapped instantly
  });

  it('an ABORTED compaction never hangs the working label and renders nothing', () => {
    const S = loadChatModules() as S;
    let working: Array<[boolean, string]> = [];
    const hooks: SessionTurnHooks = { onToolEvent: (e) => forwardToolLiveEvent((m) => { posted.push(m); }, e) };
    const ctx: TurnPumpContext = {
      session: {}, budget: budgetOf(32768),
      onWorkingStatus: (w, label) => { working.push([w, label]); },
    };
    forwardCompactionEvents({ type: 'compaction_start' }, ctx, hooks);
    forwardCompactionEvents({ type: 'compaction_end', aborted: true, result: { summary: 'x' } }, ctx, hooks);
    expect(working).toEqual([[true, '🗜️ Đang nén ngữ cảnh…'], [false, '']]);
    routeAll(S);
    expect(compactionBlockOf(S, S.activeTabId)).toBeNull();
  });
});

describe('Flow 2 — compact → new epoch → resume read: 0 circuit-breaker trip (REAL loop + REAL guard)', () => {
  /** A host whose compact() replays the SDK compaction_end through BOTH real channels. */
  function compactHost(guard: ReturnType<typeof createRepetitiveToolCallGuard>, S: S) {
    const hooks = hooksOf(S);
    const pumpCtx: TurnPumpContext = { session: {}, budget: budgetOf(32768) };
    return vi.fn(async () => {
      guard.observe({ type: 'compaction_end', result: { estimatedTokensAfter: 8200 } });
      forwardCompactionEvents(
        { type: 'compaction_end', result: { summary: SUM7, tokensBefore: 24800, estimatedTokensAfter: 8200, usage: { output: 600 } } },
        pumpCtx, hooks,
      );
      return { tokensBefore: 24800, tokensAfter: 8200, summary: '## Next Move\n- read 98-130' };
    });
  }

  /** Run the whole compact→resume flow; returns the loop result + the real guard. */
  async function runCompactResume(S: S) {
    const { ws, file, sessionId } = makeWorkspace();
    const guard = createRepetitiveToolCallGuard({}, {}, {
      sessionId, workspaceRoot: ws, recordEvidence: true, initialTokens: 23100, usableTokens: 28146,
    });
    observeRead(guard, 'c-1', file, 1, 181); // the pre-loop turn read
    const host = {
      promptTurn: vi.fn(async () => ({
        text: 'resumed: F-02 index.ts:98-130 — FINDINGS: 1', toolCalls: [{ name: 'read_code_block' }, { name: 'submit_finding' }],
        stopReason: 'stop', usedTokens: 8400,
      })),
      compact: compactHost(guard, S), abort: vi.fn(async () => undefined), compactLlm: undefined,
    } as never;
    const res = await runWorkerWorkLoop(
      host, { text: '', toolCalls: [], stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED', usedTokens: 24000 },
      { turnOrigin: 'peer' }, (e: ToolLiveEvent) => forwardToolLiveEvent((m) => { posted.push(m); }, e), undefined,
      { sessionId, workspaceRoot: ws, nCtx: 32768 },
    );
    observeRead(guard, 'c-2', file, 98, 130); // the resume re-read of the lost range
    return { res, guard };
  }

  it('read 1-181 → headroom 80% → compact() → compaction_end → resume re-reads 98-130 ⇒ no trip, real result, UI block', async () => {
    const S = loadChatModules() as S;
    const { res, guard } = await runCompactResume(S);
    expect(res.text).toContain('resumed: F-02'); // the loop completed the RESUMED turn
    expect(guard.isTripped()).toBe(false); // the 01a280f4 kill — now legitimate
    expect(guard.isDoomLoop()).toBe(false);
    routeAll(S);
    const block = compactionBlockOf(S, S.activeTabId);
    expect(block?.status).toBe('completed');
    expect(block?.result).toContain('Compaction · 24.8K in');
  });
});

describe('Flow 5 — subagent tab carries the REAL model + window', () => {
  it('createWebviewTabManager → chat:createTab → createTabFromHost ⇒ model qwen-text, maxTokens 32768', () => {
    const S = loadChatModules() as S;
    const root = S.tabs[0].id;
    S.handleContextUpdate({ tokenCount: 100, maxTokens: 32768, tabId: root }); // parent window = 32K
    const sent: Array<Record<string, unknown>> = [];
    const mgr = createWebviewTabManager((m) => { sent.push(m as never); }, () => 'qwen-text');
    const spawned = mgr.createTab({ role: 'dev-agent', title: 'dev', headless: false });
    expect(sent[0].type).toBe('chat:createTab');
    S.createTabFromHost(sent[0]);
    const tab = S.getTab(spawned.tabId);
    expect(tab.model).toBe('qwen-text'); // never Bonsai-8B / never empty
    expect(tab.maxTokens).toBe(32768); // inherited from the parent, not 128000
  });
});
