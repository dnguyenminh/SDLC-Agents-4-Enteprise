/**
 * SA4E-445 UAT Part 18 Fix A - K1 Tests (Part 2)
 * Tests for finalizeResult K1 fix: no verified reads → Y3 fallback, explicit FINDINGS preservation, regression guard.
 * These tests call finalizeResult/applyVerifiedFindings directly.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { applyVerifiedFindings, finalizeResult } from '../peer/worker-work-loop-finalize.js';
import { applyThinkingFallback } from '../peer/worker-thinking-fallback.js';
import { incompleteSummaryWithReadFiles } from '../peer/worker-work-loop-incomplete-summary.js';
import { UNSTRUCTURED_THINKING_HEADER } from '../peer/worker-thinking-fallback.js';
import type { WorkerLoopState, WorkerLoopSessionContext } from '../worker-work-loop-types.js';
import {
  setMockSessionId,
  setMockWorkspace,
  getMockWorkspace,
  writeLedger,
  createSourceFile,
  makeState,
  makeSessionCtx,
  setupTestEnv,
  teardownTestEnv,
} from './helpers/sa4e-445-k1-fixtures.js';

// ──────────────────────────────────────────────────────────────────────────────
// Test group 4: No verified reads → raw-thinking fallback (Y3 assigned)
// ──────────────────────────────────────────────────────────────────────────────

describe('K1: no verified reads → raw-thinking fallback (Y3)', () => {
  beforeEach(() => {
    const { sessionId, workspace } = setupTestEnv();
    setMockSessionId(sessionId);
    setMockWorkspace(workspace);
  });

  afterEach(() => {
    teardownTestEnv();
  });

  it('UUT-K1-7: empty text + no verified reads + has lastThinking → UNSTRUCTURED_THINKING_HEADER', async () => {
    const state = makeState('', { lastThinking: 'I analyzed the code and confirmed it works correctly' });
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    // No workspaceRoot → no verified reads
    const sessionCtx = makeSessionCtx({ workspaceRoot: undefined });
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain(UNSTRUCTURED_THINKING_HEADER);
    expect(result.text).toContain('confirmed it works correctly');
  });

  it('UUT-K1-8: raw-thinking text + no verified reads → raw-thinking fallback preserved', async () => {
    // Use text that isRawThinkingText will detect (contains "question" or matches lastThinking prefix)
    const state = makeState('question: let me analyze this code', { lastThinking: 'I analyzed the code and found the issue' });
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx({ workspaceRoot: undefined });
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain(UNSTRUCTURED_THINKING_HEADER);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Test group 5: FINDINGS: 0 / FINDINGS: <n> explicit preservation
// ──────────────────────────────────────────────────────────────────────────────

describe('K1: explicit FINDINGS: <n> preservation', () => {
  beforeEach(() => {
    const { sessionId, workspace } = setupTestEnv();
    setMockSessionId(sessionId);
    setMockWorkspace(workspace);
  });

  afterEach(() => {
    teardownTestEnv();
  });

  it('UUT-K1-9: text = "FINDINGS: 0" → exact match, no INCOMPLETE SYNTHESIS', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true },
    ]);

    const state = makeState('FINDINGS: 0');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toBe('FINDINGS: 0');
    expect(result.text).not.toContain('INCOMPLETE SYNTHESIS');
  });

  it('UUT-K1-10: text = "FINDINGS: 1" + finding content → preserved', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true },
    ]);

    const state = makeState('FINDINGS: 1\n- src/pi-workflow/peer/A.ts:1-10 — [HIGH] issue found');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain('FINDINGS: 1');
    expect(result.text).toContain('[HIGH] issue found');
    expect(result.text).not.toContain('INCOMPLETE SYNTHESIS');
  });

  it('UUT-K1-11: text contains [REFUTED] verdict tag → preserved', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true },
    ]);

    // [REFUTED] is a verdict tag that hasStructuredFinding detects
    const state = makeState('Finding was [REFUTED] after verification');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain('[REFUTED]');
    expect(result.text).not.toContain('INCOMPLETE SYNTHESIS');
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Test group 6: Regression guard — raw-thinking with "confirmed" + verified reads → INCOMPLETE SYNTHESIS
// ──────────────────────────────────────────────────────────────────────────────

describe('K1: regression guard — raw-thinking with "confirmed" + verified reads', () => {
  beforeEach(() => {
    const { sessionId, workspace } = setupTestEnv();
    setMockSessionId(sessionId);
    setMockWorkspace(workspace);
  });

  afterEach(() => {
    teardownTestEnv();
  });

  it('UUT-K1-12: raw-thinking contains "confirmed" + verified reads → INCOMPLETE SYNTHESIS', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([{ kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true }]);

    const state = makeState('I checked and confirmed vacuous (from what I read):', {
      lastThinking: 'I checked and confirmed vacuous (from what I read):',
    });
    const result = await finalizeResult(state, {} as any, { turnOrigin: 'peer' } as any, undefined, undefined, makeSessionCtx());

    expect(result.text).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
    expect(result.text).toContain('FILES READ (verified on disk):');
    expect(result.text).not.toContain(UNSTRUCTURED_THINKING_HEADER);
  });
});