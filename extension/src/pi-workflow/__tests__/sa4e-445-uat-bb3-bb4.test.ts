/**
 * SA4E-445 — PHẦN 8, `BB3..BB4` — the UAT follow-up suite of session `75098fd8`.
 *
 * LIVE EVIDENCE (session `75098fd8-9ec2-4322-b12d-04248edf3688`):
 *   BB3 no final report on the UI (8 thinking caps, 12 recalls, 0 answers) —
 *      the coordinator spun 8 times and the UI froze on a half sentence;
 *   BB4 the scope split starves 2 of 3 roots (the coverage collapsed into
 *      `backend/src/modules/pega/*` + `memory/*`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeWorkspace, makeSourceFiles } from './helpers/sa4e-445-z-fixtures.js';
import {
  fakeStream, indexRow, writeIndex, openWorkerRun, makeAbortingPromptTurn, interruptedRecoveryState,
} from './helpers/sa4e-445-bb-fixtures.js';
import {
  runStreamLoopTurn, MAX_COORDINATOR_THINKING_CAPS,
} from '../pi-workflow-adapter/session-turn-stream-loop.js';
import { maybeRecoverInterruptedTurn } from '../pi-workflow-adapter/interrupted-turn-summary.js';
import { resetAgentRuns } from '../peer/agent-runs.js';
import { splitScopesBalanced } from '../peer/delegation-scopes-split.js';

describe('SA4E-445 BB3 — the coordinator always answers (2 thinking caps, then the real report)', () => {
  let root: string;
  beforeEach(() => { root = makeWorkspace('sa4e-445-bb3-'); resetAgentRuns(); });
  afterEach(() => { resetAgentRuns(); });

  it('the hard ceiling of the thinking caps is 2 (never 8)', () => {
    expect(MAX_COORDINATOR_THINKING_CAPS).toBe(2);
  });

  it('stops after the SECOND thinking cap + ONE final report turn (KK2) — never 8 turns', async () => {
    const sessionId = 'bb3-loop-session';
    writeIndex(root, sessionId, [indexRow(651233, 'sa-agent', 'backend/src', { verifiedCount: 1 })]);
    openWorkerRun(sessionId, 'worker-bb3');
    const stream = fakeStream();
    const counter = { n: 0 };
    const out = await runStreamLoopTurn({
      promptTurn: makeAbortingPromptTurn(counter), streamHandler: stream.handler,
      nodeId: 'pi', initialPrompt: 'review the repo', firstStreamId: 'stream-bb3',
      maxContinues: 4, timeoutMs: 5000, onToolEvent: vi.fn(), abortActiveSession: vi.fn(),
      sessionId, workspaceRoot: root, originalTask: 'Hãy review toàn bộ repo và tìm bug',
      isSmallTier: true, maxThinkingChars: 100,
    } as never);
    // SA4E-445 KK2: trip #2 MUST return true ⇒ the coordinator gets ONE
    // final, NON-abortable turn that writes the report (3 turns ≪ 8 — the
    // old code spun 8 times before the report).
    expect(counter.n).toBe(3);
    // ... and the user gets a REAL report instead of a half sentence.
    expect(stream.tokens.join('\n')).toContain('Báo cáo điều phối');
    expect(out.kind).toBe('done');
  });

  it('an interrupted coordinator gets the DETERMINISTIC Vietnamese report (never null)', async () => {
    const sessionId = 'bb3-report-session';
    writeIndex(root, sessionId, [indexRow(651233, 'sa-agent', 'backend/src')]);
    openWorkerRun(sessionId, 'worker-bb3b');
    const stream = fakeStream();
    const out = await maybeRecoverInterruptedTurn({
      promptTurn: vi.fn(async () => ({ text: '' })), streamHandler: stream.handler,
      nodeId: 'pi', initialPrompt: 'review the repo', firstStreamId: 'stream-bb3b',
      maxContinues: 1, timeoutMs: 1000, onToolEvent: vi.fn(), abortActiveSession: vi.fn(),
      sessionId, workspaceRoot: root, originalTask: 'Hãy review toàn bộ repo và tìm bug',
    } as never, interruptedRecoveryState() as never);
    expect(out).not.toBeNull();
    const text = String((out as { res?: { text?: string } })?.res?.text ?? '');
    expect(text).toContain('Báo cáo điều phối');
    expect(text).toContain(`Session date: ${new Date().toISOString().slice(0, 10)}`);
    expect(text).toContain('INSUFFICIENT VERIFIED DATA');
    expect(text).not.toContain('Let me recall the correct frontend IDs');
  });
});

describe('SA4E-445 BB4 — the scope split covers EVERY root', () => {
  it('interleaves the roots round-robin (no root takes 8/8 slots)', () => {
    const root = makeWorkspace('sa4e-445-bb4-');
    makeSourceFiles(root, 'backend/src', 40, 4);
    makeSourceFiles(root, 'backend/src/__tests__', 40, 4);
    makeSourceFiles(root, 'extension/src', 40, 4);
    makeSourceFiles(root, 'e2e/src', 4, 1);
    const scopes = splitScopesBalanced(root, ['backend/src', 'e2e/src', 'extension/src'], 8, 16384);
    expect(scopes.length).toBeGreaterThan(0);
    expect(scopes.some((s) => s.startsWith('backend/src/'))).toBe(true);
    expect(scopes.some((s) => s.startsWith('extension/src/'))).toBe(true);
    expect(scopes.some((s) => s === 'e2e/src' || s.startsWith('e2e/src/'))).toBe(true);
    expect(scopes.filter((s) => s.startsWith('backend/src/')).length).toBeLessThan(8);
    // The production code comes BEFORE the test directories.
    expect(scopes[0]).not.toContain('__tests__');
  });
});
