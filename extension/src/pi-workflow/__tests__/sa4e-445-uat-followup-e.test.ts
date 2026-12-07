/**
 * SA4E-445 — UAT FOLLOW-UP FIX BLUEPRINT (part e): SA4E-411 describes.
 */
import { describe, it, expect } from 'vitest';
import { makeHarness, metaFor, TAB_A, TAB_B, TEST_WORKSPACE_ROOT } from '../../__tests__/peer/helpers.js';
import { getAgentRuns } from '../peer/agent-runs.js';
import { teardownTabResources } from '../peer/tab-teardown.js';
import { buildWorkerCompactionBlock, maybeCompactForHeadroom, noteHeadroomTrip } from '../peer/worker-context-compaction.js';
import { forkThread } from '../session-host/thread-fork.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from '../peer/findings-directive.js';
import { useFollowupFixtures, openRun } from './helpers/sa4e-445-followup-fixtures.js';

useFollowupFixtures();

// ── SA4E-411 ─────────────────────────────────────────────────────────────────
describe('SA4E-411 — a closing tab releases its agent runs (no locked scope)', () => {
  it('teardownTabResources marks the tab run DEAD and frees the scope', async () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B));
    openRun('run-close', { tabId: TAB_B, parentTabId: TAB_A, scope: 'backend/src', state: 'running' });
    expect(getAgentRuns().liveRunForScope('backend/src')).toBeDefined();

    teardownTabResources(h.bus, TAB_B);

    expect(getAgentRuns().get('run-close')?.state).toBe('dead');
    expect(getAgentRuns().liveRunForScope('backend/src')).toBeUndefined();
  });
});

describe('SA4E-411 — an EMPTY report is rescued by the thinking fallback', () => {
  it('applyThinkingFallback replaces an empty report', async () => {
    const { applyThinkingFallback, UNSTRUCTURED_THINKING_HEADER } = await import('../peer/worker-thinking-fallback.js');
    const out = applyThinkingFallback({ text: '' }, 'z'.repeat(250));
    // SA4E-445 AA1: labelled + the thinking is kept (never lost).
    expect(out.text.startsWith(UNSTRUCTURED_THINKING_HEADER)).toBe(true);
    expect(out.text).toContain('z'.repeat(250));
  });
});

describe('SA4E-411 — TOKEN_HEADROOM triggers an OpenCode-style compaction block', () => {
  it('buildWorkerCompactionBlock has the OpenCode sections', async () => {
    const block = buildWorkerCompactionBlock({
      task: 'review e2e/src', role: 'qa-agent', sessionId: 's1', workspaceRoot: TEST_WORKSPACE_ROOT,
      resultText: 'Bug at e2e/src/a.test.ts:10', toolCalls: 5, thinking: 'd'.repeat(300),
    });
    expect(block).toContain('Compaction·');
    expect(block).toContain('Objective');
    expect(block).toContain('Requirements');
    expect(block).toContain('Work State');
    expect(block).toContain('Relevant Files');
    expect(block).toContain('Important Context');
  });

  it('maybeCompactForHeadroom appends the block and emits a VISIBLE context-compaction event', async () => {
    const events: unknown[] = [];
    const state = { result: { text: 'partial', stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' }, totalTools: 3, idle: 0, checkpoints: 0, startedAt: Date.now() } as never;
    const ctx = { sessionId: 's2', workspaceRoot: TEST_WORKSPACE_ROOT, task: 'review', role: 'qa-agent' };
    const out = await maybeCompactForHeadroom(state, 'CONTINUE', ctx, (e) => events.push(e));
    expect(out).toContain('Compaction·');
    // SA4E-445 FIX: the event is `start` + `end` with the SAME id — an
    // `end`-only event is dropped by the webview (the block was invisible).
    expect(events).toHaveLength(2);
    expect((events[0] as { phase: string }).phase).toBe('start');
    expect((events[1] as { phase: string }).phase).toBe('end');
    expect((events[0] as { id: string }).id).toBe((events[1] as { id: string }).id);
    // SA4E-445 FIX (UAT 2026-11-30): the block is bound to the TRIP — the
    // SAME trip never publishes twice, but the NEXT trip gets its own block.
    const again = await maybeCompactForHeadroom(state, 'CONTINUE', ctx, (e) => events.push(e));
    expect(again).toContain('Compaction·');
    expect(events).toHaveLength(2);
    noteHeadroomTrip(state, { stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' });
    await maybeCompactForHeadroom(state, 'CONTINUE', ctx, (e) => events.push(e));
    expect(events).toHaveLength(4);
  });
});

describe('SA4E-411 X7 — findings directive forbids find + REFUTEs a worker miss', () => {
  it('(0a) includes find and (3a) says REFUTE/DROP (never a MISSING-file bug)', async () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('ls / find / read / grep / code_search');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('REFUTE and DROP');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('MISSING file');
  });
});

describe('SA4E-411 P2-1 — fork thread (stateless reducer)', () => {
  it('forkThread copies a prefix into a new thread id (pure)', async () => {
    const src = { ticketKey: 'T', threadId: 'orig', currentPhase: 'impl', chatHistory: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }] } as never;
    const { newThreadId, prefix } = forkThread(src, 2);
    expect(newThreadId).toMatch(/^fork-/);
    expect(prefix.threadId).toBe(newThreadId);
    expect(prefix.chatHistory).toHaveLength(2);
    // The source is NOT mutated.
    expect((src as { chatHistory: unknown[] }).chatHistory).toHaveLength(3);
  });
});
