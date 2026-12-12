/**
 * SA4E-445 D5/D6/D7/D8 — report EBV, directive, notification, recall cache.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as path from 'node:path';
import { guardReportContent, isReportLikePath, wrapReportWriteGuard } from '../../session-host/report-write-guard.js';
import { WORKER_FINDINGS_VERIFY_DIRECTIVE } from '../findings-directive.js';
import { requestCoordinatorHelp } from '../dispatch.js';
import { makeHarness, metaFor, TAB_A, TAB_B } from '../../../__tests__/peer/helpers.js';
import { resetRecallCache, getCachedSelection, setCachedSelection, selectionKey } from '../recall-cache.js';

const REPO = path.resolve(__dirname, '../../../../..');

afterEach(() => resetRecallCache());

describe('D5 — the report write goes through the system-check', () => {
  it('recognises report-like markdown files', () => {
    expect(isReportLikePath('SA4E-445-coordinator-final-report.md')).toBe(true);
    expect(isReportLikePath('documents/SA4E-445/REPORT.md')).toBe(true);
    expect(isReportLikePath('documents/SA4E-445/TEAM-REVIEW.md')).toBe(true);
    // Planning/user documents are NOT verdict reports — they may cite files
    // that do not exist YET, so they are not rewritten.
    expect(isReportLikePath('documents/SA4E-445/UG.md')).toBe(false);
    expect(isReportLikePath('documents/SA4E-445/TDD.md')).toBe(false);
    expect(isReportLikePath('extension/src/foo.ts')).toBe(false);
    expect(isReportLikePath('src/pi-workflow/peer/bus.ts')).toBe(false);
  });

  it('downgrades the REAL UAT report format (heading marker + evidence on the next line)', () => {
    const r = guardReportContent(
      'SA4E-445-coordinator-final-report.md',
      [
        '### CONFIRMED — #3: Negotiation retry cap = 4',
        '- Round-2 verdict: CONFIRMED',
        '- Evidence: backend/src/agent/negotiation/negotiation-constants.ts:8 → NEGOTIATION_MAX_ATTEMPTS = 4',
      ].join('\n'),
      REPO,
    );
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.content).not.toContain('CONFIRMED');
    expect(r.content).toContain('UNVERIFIED (system-check failed:');
    expect(r.content).toContain('SYSTEM-CHECK');
  });

  it('downgrades a [CONFIRMED] tag whose citation does not exist', () => {
    const r = guardReportContent(
      'SA4E-445-coordinator-final-report.md',
      '[CONFIRMED] see backend/src/agent/negotiation/negotiation-constants.ts:8',
      REPO,
    );
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.content).not.toContain('[CONFIRMED]');
    expect(r.content).toContain('[UNVERIFIED');
    expect(r.content).toContain('SYSTEM-CHECK');
  });

  it('keeps a [CONFIRMED] tag whose citation verifies', () => {
    const r = guardReportContent(
      'documents/SA4E-445/REPORT.md',
      '[CONFIRMED] see backend/src/server/routes/database.ts:1-5',
      REPO,
    );
    expect(r.downgraded).toBe(0);
    expect(r.content).toContain('[CONFIRMED]');
  });

  it('does not touch a normal source file', () => {
    const body = '// [CONFIRMED] is just a string here\nconst x = 1;';
    const r = guardReportContent('extension/src/foo.ts', body, REPO);
    expect(r.content).toBe(body);
    expect(r.downgraded).toBe(0);
  });

  it('the write tool returns the system note to the model', async () => {
    const execute = vi.fn(async () => ({ content: [{ type: 'text', text: 'Successfully wrote to x.md' }] }));
    const [tool] = wrapReportWriteGuard([{ name: 'write', execute }], REPO);
    const res = await tool.execute('c1', {
      path: 'SA4E-445-coordinator-final-report.md',
      content: '[CONFIRMED] see backend/src/ghost-file.ts:1-10',
    } as never);
    const text = (res as { content: Array<{ text?: string }> }).content.map((c) => c.text ?? '').join('\n');
    expect(text).toContain('SYSTEM-CHECK');
    // The file content itself was sanitized before the write.
    const written = execute.mock.calls[0]![1] as { content: string };
    expect(written.content).not.toContain('[CONFIRMED]');
  });
});

describe('D6 — the directive forbids generalising one empty answer', () => {
  it('states the scope rule for NO RELEVANT FINDINGS', () => {
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('SCOPE OF A "NO RELEVANT FINDINGS" ANSWER');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('NOT RECALLED');
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('Entry begins:');
  });
});

describe('D7 — the worker plea is a notification, never a task', () => {
  it('does not create a task in the coordinator', () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B, { parentTabId: TAB_A }));
    const progress: any[] = [];
    h.bus.on('peer:progress', (e) => progress.push(e));
    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, {
      name: 'circuit-breaker', phase: 'end', id: 'x', args: { toolName: 'read' }, result: 'loop',
    } as never);
    expect(h.tasks.latestActiveTaskId(TAB_B, TAB_A)).toBeUndefined();
    expect(progress.length).toBe(1);
    expect(progress[0].tabId).toBe(TAB_A);
    expect(progress[0].message).toContain('[WORKER_LOOP]');
  });

  it('drops the plea (log only) when the parent tab is gone', () => {
    const h = makeHarness();
    h.registry.register(TAB_B, metaFor(TAB_B, { parentTabId: 'gone-tab' }));
    const progress: any[] = [];
    h.bus.on('peer:progress', (e) => progress.push(e));
    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, {
      name: 'circuit-breaker', phase: 'end', id: 'x', args: {}, result: '',
    } as never);
    expect(progress).toHaveLength(0);
  });
});

describe('D8 — the recall selection is cached per (entry, question)', () => {
  it('returns the same selection for the same question', () => {
    const port = { id: 'kb-1' };
    const key = selectionKey('/ws', 's1', 42, 'What about the proxy?');
    setCachedSelection(port, key, 'the cached answer');
    expect(getCachedSelection(port, key)).toBe('the cached answer');
    // A different budget does NOT change the cached selection.
    expect(getCachedSelection(port, selectionKey('/ws', 's1', 42, '  what about the   PROXY? '))).toBe('the cached answer');
    expect(getCachedSelection(port, selectionKey('/ws', 's1', 42, 'another question'))).toBeUndefined();
  });

  it('never leaks a cached body across workspaces, sessions or KB ports', () => {
    // ROOT CAUSE of the broken cache: the key was (session, kbId) only, so two
    // DIFFERENT entries shared each other's body (and a KB outage was masked
    // by a stale hit).
    const portA = { id: 'kb-a' };
    const portB = { id: 'kb-b' };
    const key = selectionKey('/ws', 's1', 42, 'q');
    setCachedSelection(portA, key, 'body of A');
    expect(getCachedSelection(portB, key)).toBeUndefined();
    expect(getCachedSelection(portA, selectionKey('/other-ws', 's1', 42, 'q'))).toBeUndefined();
    expect(getCachedSelection(portA, selectionKey('/ws', 'other-session', 42, 'q'))).toBeUndefined();
    expect(getCachedSelection(portA, selectionKey('/ws', 's1', 43, 'q'))).toBeUndefined();
  });
});
