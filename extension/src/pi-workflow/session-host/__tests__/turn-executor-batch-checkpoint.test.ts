/**
 * Integration tests for Turn Executor Dual-Trigger Checkpoint & Session Evidence.
 *
 * SA4E-445 S1: the evidence-store key MUST be the owning chat TAB id. The old
 * tests used the SAME string for `session.id` and the reader, which hid the
 * defect — a real `AgentSession.sessionId` is a different UUID than the tab id.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { createSessionPromptTurn } from '../turn-executor.js';
import { getOrCreateEvidenceStore, clearAllEvidenceStores } from '../session-evidence-store.js';
import { isBatchBudgetReachedResult } from '../../pi-workflow-adapter/batch-continuation-bridge.js';
import type { ContextBudget } from '../../../pi-agent/models/ContextBudget.js';

/** Real AgentSession UUID (pi transcript id) — NEVER the store key. */
const PI_SESSION_ID = 'pi-session-uuid-7f3a';
/** Owning chat tab id (webview UUID) — the canonical evidence-store key. */
const TAB_ID = 'webview-tab-uuid-91c2';

const SMALL_BUDGET: ContextBudget = {
  nCtx: 16384,
  reserveOutput: 2000,
  safetyMargin: 1311,
  staticBudget: 9151,
  historyBudget: 3922,
};

describe('TurnExecutor Dual-Trigger Checkpoint & Evidence Integration', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-executor-test-'));
    clearAllEvidenceStores();
  });

  afterEach(() => {
    clearAllEvidenceStores();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  });

  function makeMockSession(emitToolEvents: (subscriber: (e: unknown) => void) => void) {
    let sub: ((e: unknown) => void) | undefined;
    return {
      id: PI_SESSION_ID,
      sessionId: PI_SESSION_ID,
      subscribe: vi.fn((fn: (e: unknown) => void) => {
        sub = fn;
        return () => { sub = undefined; };
      }),
      prompt: vi.fn(async () => {
        if (sub) emitToolEvents(sub);
      }),
      abort: vi.fn(async () => {}),
    };
  }

  function makePromptTurn(session: ReturnType<typeof makeMockSession>) {
    // 8th arg = tabId (S1 single source of truth for the evidence key).
    return createSessionPromptTurn(
      session, 'small', SMALL_BUDGET,
      () => path.join(tmpDir, `${PI_SESSION_ID}.json`),
      undefined, undefined, tmpDir, TAB_ID
    );
  }
  it('v2.7 default (production): 25+ tool calls do NOT stop the turn', async () => {
    const session = makeMockSession((sub) => {
      for (let i = 1; i <= 40; i++) {
        sub({ type: 'tool_execution_start', toolCallId: `call-${i}`, toolName: 'read', args: { f: i } });
        sub({ type: 'tool_execution_end', toolCallId: `call-${i}`, toolName: 'read', result: 'x'.repeat(2000) });
      }
    });
    const result = await makePromptTurn(session)('run analysis');
    expect(result.tripped).toBeFalsy();
    expect(result.stopReason).not.toBe('batch-budget-reached');
  });
  it('v2.7: 25 calls + abort is not a budget checkpoint; nothing keyed by the pi session id (S1)', async () => {
    const session = makeMockSession((sub) => {
      // 25 tool calls to hit the 16K budget (25 calls)
      for (let i = 1; i <= 25; i++) {
        sub({ type: 'tool_execution_start', toolCallId: `call-${i}`, toolName: 'read', args: { f: i } });
        sub({ type: 'tool_execution_end', toolCallId: `call-${i}`, toolName: 'read', result: 'ok' });
      }
      const abortErr = new Error('Session prompt aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    });

    const result = await makePromptTurn(session)('run analysis');
    // v2.7: no tool-call brake in production — the abort is the session's own.
    expect(result.tripped).toBeFalsy();
    expect(isBatchBudgetReachedResult(result)).toBe(false);
    expect(getOrCreateEvidenceStore(TAB_ID).getEvidence().some((r) => r.title?.includes('Batch Checkpoint'))).toBe(false);
    // The pi-session key must NOT receive any write (this was the S1 defect).
    expect(getOrCreateEvidenceStore(PI_SESSION_ID).getEvidence()).toHaveLength(0);
  });

  it('v2.7: a huge tool result does NOT trip a token-headroom brake', async () => {
    const session = makeMockSession((sub) => {
      // Single call returning huge compiler/source trace payload
      sub({ type: 'tool_execution_start', toolCallId: 'call-1', toolName: 'run_build', args: { cmd: 'tsc' } });
      sub({
        type: 'tool_execution_end',
        toolCallId: 'call-1',
        toolName: 'run_build',
        result: 'error: TS2304 '.repeat(3000), // ~45,000 chars ≈ 11,250 tokens > 70% of 13,073 usable
      });
      const abortErr = new Error('Session prompt aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    });

    const result = await makePromptTurn(session)('run build');
    // v2.7: a huge tool result no longer trips a headroom brake (eviction manages context).
    expect(result.tripped).toBeFalsy();
    expect(isBatchBudgetReachedResult(result)).toBe(false);
    expect(getOrCreateEvidenceStore(TAB_ID).getEvidence().some((r) => r.title?.includes('Token Headroom'))).toBe(false);
  });

  it('v2.7: no checkpoint digest is written without a brake', async () => {
    const session = makeMockSession((sub) => {
      for (let i = 1; i <= 25; i++) {
        sub({
          type: 'tool_execution_start',
          toolCallId: `call-${i}`,
          toolName: 'read',
          args: { path: `src/file-${i}.ts` },
        });
        sub({
          type: 'tool_execution_end',
          toolCallId: `call-${i}`,
          toolName: 'read',
          result: i === 1 ? 'error TS2304: Cannot find name Foo\nmore detail' : 'ok',
          ...(i === 1 ? { isError: true } : {}),
        });
      }
      const abortErr = new Error('Session prompt aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    });

    await makePromptTurn(session)('run digest analysis');

    const records = getOrCreateEvidenceStore(TAB_ID).getEvidence();
    // v2.7: the digest is a checkpoint artefact; production runs without checkpoints.
    expect(records.some((r) => r.title === 'Batch Tool Activity Digest')).toBe(false);

  });
});
