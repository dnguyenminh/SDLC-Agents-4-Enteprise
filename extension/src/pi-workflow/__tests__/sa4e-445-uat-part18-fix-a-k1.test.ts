/**
 * SA4E-445 UAT Part 18 Fix A - K1 Tests (Part 1)
 * Tests for finalizeResult K1 fix: verified findings win, thinking fallback, incomplete summary.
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
// Test group 1: Verified findings FINDINGS: 0 preserved with verified reads
// ──────────────────────────────────────────────────────────────────────────────

describe('K1: verified findings FINDINGS: 0 preserved with verified reads', () => {
  beforeEach(() => {
    const { sessionId, workspace } = setupTestEnv();
    setMockSessionId(sessionId);
    setMockWorkspace(workspace);
  });

  afterEach(() => {
    teardownTestEnv();
  });

  it('UUT-K1-1: FINDINGS: 0 report with verified reads stays FINDINGS: 0 after finalizeResult', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'some content\n'.repeat(50));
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

  it('UUT-K1-2: FINDINGS: 1 report with verified reads stays FINDINGS: 1 after finalizeResult', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true },
    ]);

    const state = makeState('FINDINGS: 1');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain('FINDINGS: 1');
    expect(result.text).not.toContain('INCOMPLETE SYNTHESIS');
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Test group 2: Refuted/negative conclusions not overridden
// ──────────────────────────────────────────────────────────────────────────────

describe('K1: refuted/negative conclusions not overridden', () => {
  beforeEach(() => {
    const { sessionId, workspace } = setupTestEnv();
    setMockSessionId(sessionId);
    setMockWorkspace(workspace);
  });

  afterEach(() => {
    teardownTestEnv();
  });

  it('UUT-K1-3: REFUTED conclusion preserved after finalizeResult', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true },
    ]);

    const state = makeState('CONFIRMED finding — REFUTED');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain('REFUTED');
    expect(result.text).not.toContain('INCOMPLETE SYNTHESIS');
  });

  it('UUT-K1-4: FINDINGS: 0 with negative conclusion preserved', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(50));
    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 50, found: true },
    ]);

    const state = makeState('No findings detected. FINDINGS: 0');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain('FINDINGS: 0');
    expect(result.text).not.toContain('INCOMPLETE SYNTHESIS');
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Test group 3: K1 incomplete summary - text empty + verified reads → incomplete summary
// ──────────────────────────────────────────────────────────────────────────────

describe('K1: incomplete summary path (empty text + verified reads)', () => {
  beforeEach(() => {
    const { sessionId, workspace } = setupTestEnv();
    setMockSessionId(sessionId);
    setMockWorkspace(workspace);
  });

  afterEach(() => {
    teardownTestEnv();
  });

  it('UUT-K1-5: empty text + ≥1 verified read → INCOMPLETE SYNTHESIS with FILES READ format', async () => {
    createSourceFile('src/pi-workflow/peer/A.txt', 'line\n'.repeat(58));
    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.txt', lineStart: 1, lineEnd: 58, found: true },
    ]);

    const state = makeState('');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
    expect(result.text).toContain('FILES READ (verified on disk):');
    expect(result.text).toContain('src/pi-workflow/peer/A.txt (lines 1-58/58)');
    expect(result.text).toContain('(1 files)');
    expect(result.text).not.toContain('FINDINGS: 0');
    expect(result.text).not.toContain('export const NegotiatorDeps');
  });

  it('UUT-K1-6: empty text + multiple verified reads → lists all files (max 6)', async () => {
    const entries: object[] = [];
    for (let i = 1; i <= 8; i++) {
      createSourceFile(`src/pi-workflow/peer/File${i}.ts`, `line\n`.repeat(50));
      entries.push({ kind: 'file-read', file: `src/pi-workflow/peer/File${i}.ts`, lineStart: 1, lineEnd: 50, found: true });
    }
    writeLedger(entries);

    const state = makeState('');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    expect(result.text).toContain('INCOMPLETE SYNTHESIS');
    expect(result.text).toContain('FILES READ (verified on disk):');
    // Should list up to 6 files
    for (let i = 1; i <= 6; i++) {
      expect(result.text).toContain(`File${i}.ts`);
    }
    expect(result.text).toContain('(8 files)'); // Total count shows all 8
  });
});