/**
 * SA4E-445 BB1..BB8 — the shared test doubles of the PHẦN-8 suites.
 *
 * The PHẦN-8 suite is split into 4 files (the repo standard: ≤200 lines per
 * file, ≤20 lines per function) — this module holds the pieces they share:
 * the transcript builders, the findings-index writer, the mock SDK session,
 * the mock worker host, the fake stream handler and the exhausted guard
 * context.
 */
import { vi } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import type { ContextBudget } from '../../../pi-agent/models/ContextBudget.js';
import { writeWorkspaceFile } from './sa4e-445-z-fixtures.js';
import { flattenContent } from '../../transcript-compaction/messages.js';
import { getAgentRuns } from '../../peer/agent-runs.js';
import { checkTokenHeadroom } from '../../session-host/repetitive-guard-events.js';

/** The 16K budget of a small-tier worker session. */
export const SMALL_BUDGET: ContextBudget = {
  nCtx: 16384,
  reserveOutput: 2000,
  safetyMargin: 1311,
  staticBudget: 9151,
  historyBudget: 3922,
};

/** A user message of the transcript. */
export const userMsg = (c: string): Message => ({ role: 'user', content: c, timestamp: 0 }) as Message;

/** An assistant message of the transcript. */
export const asstText = (c: string): Message =>
  ({ role: 'assistant', content: [{ type: 'text', text: c }], timestamp: 0 }) as Message;

/** An assistant tool call (the unit is atomic with its tool result). */
export const asstCall = (id: string, name: string): Message => ({
  role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: {} }], timestamp: 0,
}) as Message;

/** A tool result of the transcript. */
export const toolRes = (id: string, name: string, text: string): Message => ({
  role: 'toolResult', toolCallId: id, toolName: name, content: [{ type: 'text', text }], isError: false, timestamp: 0,
}) as Message;

/** The text of every message of a transcript. */
export function joinedText(messages: ReadonlyArray<Message>): string {
  return messages.map((m) => flattenContent((m as { content?: unknown }).content)).join('\n');
}

/** The findings-index row of ONE worker. */
export function indexRow(kbId: number, role: string, scope: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kbId, role, scope, round: 1, verifier: false, chars: 128,
    createdAt: '2026-11-30T12:00:00.000Z', ...extra,
  };
}

/** Write the findings index of a session. */
export function writeIndex(root: string, sessionId: string, rows: Record<string, unknown>[]): void {
  writeWorkspaceFile(root, `.code-intel/sessions/${sessionId}/worker-findings-index.json`, JSON.stringify({ entries: rows }, null, 2));
}

/** A mock SDK session that emits the given tool events. */
export function mockSdkSession(onPrompt?: (sub: (e: unknown) => void) => void) {
  let sub: ((e: unknown) => void) | undefined;
  return {
    id: 'pi-session-bb',
    sessionId: 'pi-session-bb',
    subscribe: vi.fn((fn: (e: unknown) => void) => { sub = fn; return () => { sub = undefined; }; }),
    prompt: vi.fn(async () => { if (sub && onPrompt) onPrompt(sub); }),
    abort: vi.fn(async () => { /* the host aborts the turn */ }),
  };
}

/** A mock worker host that records the prompts + the options of every turn. */
export function mockSynthesisHost() {
  const prompts: string[] = [];
  const seen: Array<Record<string, unknown> | undefined> = [];
  const host = {
    promptTurn: vi.fn(async (text: string, o?: Record<string, unknown>) => {
      prompts.push(text);
      seen.push(o);
      if (prompts.length === 1) return { text: '', toolCalls: [], stopReason: 'length' };
      return { text: 'backend/src/a.ts:1 — crash — null deref\nFINDINGS: 1', toolCalls: [] };
    }),
    abort: vi.fn(async () => undefined),
  };
  return { host, prompts, seen };
}

/** The fake stream handler (the emitted tokens are inspected). */
export function fakeStream() {
  const tokens: string[] = [];
  return {
    tokens,
    handler: {
      emitToken: vi.fn((_n: string, c: string) => { tokens.push(c); }),
      emitThinking: vi.fn(),
      emitComplete: vi.fn(),
      emitStatus: vi.fn(),
      emitError: vi.fn(),
    },
  };
}

/** Register ONE finished worker run (the coordinator detection). */
export function openWorkerRun(sessionId: string, tabId: string): void {
  getAgentRuns().open({
    runId: `run-${tabId}`, tabId, parentTabId: sessionId, role: 'sa-agent',
    scope: 'backend/src', title: 'sa-agent → backend/src', round: 1, attempt: 1,
    state: 'finished', startedAt: '2026-11-30T12:00:00.000Z', filesCovered: [],
  });
}

/**
 * A prompt turn that trips the thinking cap and aborts — the BB3 double.
 *
 * SA4E-445 KK2: the coordinator gets TWO cap aborts (turns 1-2) and then ONE
 * FINAL turn that is NOT aborted any more (`abortOnCap = false` after the
 * 2nd cap ⇒ the cap can no longer kill the turn) — the final turn writes the
 * report. The old double aborted EVERY turn, which is what the INVERTED
 * guard needed (the loop stopped at 2 prompts) but is NOT what the fixed
 * KK2 semantics produce (the loop runs a 3rd, non-abortable report turn).
 */
export function makeAbortingPromptTurn(counter: { n: number }) {
  return async (
    _text: string, onToken?: (t: string) => void, _t?: unknown, onThinking?: (t: string) => void,
  ): Promise<{ text: string }> => {
    counter.n++;
    onToken?.(`partial answer ${counter.n}`);
    onThinking?.(Array.from({ length: 40 }, (_, i) => `thought-${i} about the module`).join(' '));
    // Turns 1-2: the thinking cap aborts the turn (`abortOnCap` is still true).
    if (counter.n <= 2) {
      const err = new Error('Session prompt aborted');
      err.name = 'AbortError';
      throw err;
    }
    // Turn 3: the FINAL turn of KK2 — the cap can NOT abort it any more.
    const text = 'Báo cáo điều phối: đã quét xong repo, không có lỗi chặn.';
    onToken?.(text);
    return { text };
  };
}

/** The interrupted-turn state of the coordinator (the BB3 double). */
export function interruptedRecoveryState(): Record<string, unknown> {
  return {
    nodeId: 'pi', streamId: 'stream-bb3b', turnStart: Date.now(), totalToolCalls: 3, batchIndex: 0,
    lastSawToken: true, lastRes: { text: 'Let me recall the correct frontend IDs...' },
    lastThinkingChars: 4000, continuationPrompts: [], loopKinds: ['thinking'],
    lastLoopReason: 'thinking_budget_exceeded',
  };
}

/** A guard context whose headroom is already exhausted. */
export function exhaustedGuardContext(trips: string[]): Record<string, unknown> {
  const ctx: Record<string, unknown> = {
    state: { usedTokens: 9000, totalToolCallsInTurn: 0, pendingCalls: new Map<string, unknown>() },
    enforceBudgets: true,
    usableBudget: 10000,
    headroomRatio: 0.7,
    maxCalls: 25,
    digest: { observeStart: vi.fn() },
    hooks: { onToolEvent: vi.fn() },
    trip: vi.fn((_tool: string, msg?: string) => { trips.push(msg ?? ''); }),
  };
  ctx.checkTokenHeadroom = (tool: string) => checkTokenHeadroom(ctx as never, tool);
  return ctx;
}
