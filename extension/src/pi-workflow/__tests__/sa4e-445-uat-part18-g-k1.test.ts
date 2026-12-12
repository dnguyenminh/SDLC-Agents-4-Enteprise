/**
 * SA4E-445 UAT Part 18 G - K1 Tests
 * Tests for incomplete summary when worker has verified reads but no findings.
 * These tests call the REAL functions (finalizeResult, incompleteSummaryWithReadFiles)
 * and assert against the blueprint format.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { finalizeResult, applyVerifiedFindings } from '../peer/worker-work-loop-finalize.js';
import { incompleteSummaryWithReadFiles } from '../peer/worker-work-loop-incomplete-summary.js';
import { verifiedReadFilesWithRanges } from '../peer/worker-read-coverage.js';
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
  MOCK_SESSION_ID,
  MOCK_WORKSPACE,
} from './helpers/sa4e-445-k1-fixtures.js';

describe('G5: K1 — incomplete summary with verified reads (real functions)', () => {
  beforeEach(() => {
    const { sessionId, workspace } = setupTestEnv();
    setMockSessionId(sessionId);
    setMockWorkspace(workspace);
  });

  afterEach(() => {
    teardownTestEnv();
  });

  it('G5-1: worker with verified reads but no findings produces incomplete summary via finalizeResult', async () => {
    createSourceFile('src/pi-workflow/peer/A.ts', 'line\n'.repeat(50));
    createSourceFile('src/pi-workflow/peer/B.ts', 'line\n'.repeat(30));

    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.ts', lineStart: 1, lineEnd: 50, found: true },
      { kind: 'file-read', file: 'src/pi-workflow/peer/B.ts', lineStart: 1, lineEnd: 30, found: true },
    ]);

    const state = makeState('');
    const host = {} as any;
    const opts = { turnOrigin: 'peer' } as any;
    const sessionCtx = makeSessionCtx();
    const result = await finalizeResult(state, host, opts, undefined, undefined, sessionCtx);

    // Verify the exact blueprint format
    expect(result.text).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
    expect(result.text).toContain('FILES READ (verified on disk):');
    expect(result.text).toContain('src/pi-workflow/peer/A.ts (lines 1-50/50)');
    expect(result.text).toContain('src/pi-workflow/peer/B.ts (lines 1-30/30)');
    expect(result.text).toContain('(2 files)');
  });

  it('G5-2: incompleteSummaryWithReadFiles returns exact blueprint format', () => {
    createSourceFile('src/pi-workflow/peer/A.ts', 'line\n'.repeat(58));
    createSourceFile('src/pi-workflow/peer/B.ts', 'line\n'.repeat(42));

    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.ts', lineStart: 1, lineEnd: 58, found: true },
      { kind: 'file-read', file: 'src/pi-workflow/peer/B.ts', lineStart: 1, lineEnd: 42, found: true },
    ]);

    const state = makeState('');
    const sessionCtx = makeSessionCtx();
    const summary = incompleteSummaryWithReadFiles(state, sessionCtx);

    expect(summary).toBeDefined();
    expect(summary).toContain('[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]');
    expect(summary).toContain('FILES READ (verified on disk):');
    expect(summary).toContain('src/pi-workflow/peer/A.ts (lines 1-58/58)');
    expect(summary).toContain('src/pi-workflow/peer/B.ts (lines 1-42/42)');
    expect(summary).toContain('(2 files)');
  });

  it('G5-3: no verified reads → undefined from incompleteSummaryWithReadFiles', () => {
    writeLedger([]);

    const state = makeState('');
    const sessionCtx = makeSessionCtx();
    const summary = incompleteSummaryWithReadFiles(state, sessionCtx);

    expect(summary).toBeUndefined();
  });

  it('G5-4: verifiedReadFilesWithRanges returns correct ranges for ledger entries', () => {
    createSourceFile('src/pi-workflow/peer/A.ts', 'line\n'.repeat(58));
    createSourceFile('src/pi-workflow/peer/B.ts', 'line\n'.repeat(42));

    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.ts', lineStart: 1, lineEnd: 58, found: true },
      { kind: 'file-read', file: 'src/pi-workflow/peer/B.ts', lineStart: 1, lineEnd: 42, found: true },
    ]);

    const ranges = verifiedReadFilesWithRanges(MOCK_SESSION_ID, MOCK_WORKSPACE);
    expect(ranges.length).toBe(2);
    expect(ranges.some(r => r.path === 'src/pi-workflow/peer/A.ts')).toBe(true);
    expect(ranges.some(r => r.path === 'src/pi-workflow/peer/B.ts')).toBe(true);

    const aRange = ranges.find(r => r.path === 'src/pi-workflow/peer/A.ts');
    const bRange = ranges.find(r => r.path === 'src/pi-workflow/peer/B.ts');
    expect(aRange?.totalLines).toBe(58);
    expect(bRange?.totalLines).toBe(42);
  });

  it('G5-5: applyVerifiedFindings returns false when text has FINDINGS: 0', () => {
    const state = makeState('FINDINGS: 0');
    const sessionCtx = makeSessionCtx();

    const result = applyVerifiedFindings(state, sessionCtx);

    expect(result).toBe(false);
    expect(state.result.text).toBe('FINDINGS: 0');
  });

  it('G5-6: applyVerifiedFindings returns false when text has negative conclusion', () => {
    const state = makeState('No findings detected. FINDINGS: 0');
    const sessionCtx = makeSessionCtx();

    const result = applyVerifiedFindings(state, sessionCtx);

    expect(result).toBe(false);
    expect(state.result.text).toBe('No findings detected. FINDINGS: 0');
  });

  it('G5-7: applyVerifiedFindings returns false when text has REFUTED', () => {
    const state = makeState('CONFIRMED finding — REFUTED');
    const sessionCtx = makeSessionCtx();

    const result = applyVerifiedFindings(state, sessionCtx);

    expect(result).toBe(false);
    expect(state.result.text).toBe('CONFIRMED finding — REFUTED');
  });
});