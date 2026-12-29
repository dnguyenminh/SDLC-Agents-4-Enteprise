/**
 * SA4E-445 reviewer fix #1 — the WORKER turn must record what it really read.
 *
 * The guard loaded the evidence ledger ONLY in EBV verify mode, so a Round-1
 * worker never wrote one: `filesFromLedger()` returned [] and `filesCovered`
 * stayed 0 for the whole run (the retry brief then re-read every file).
 *
 * The fix separates TWO concepts:
 *   - the LEDGER (what the turn really read) — written by every worker turn;
 *   - the EBV CURSOR (an empty search advances instead of tripping) — the
 *     verifier only, so a Round-1 worker still trips REPETITIVE_EMPTY_SEARCH.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { createSessionPromptTurn } from '../turn-executor.js';
import { createRepetitiveToolCallGuard } from '../repetitive-tool-call-guard.js';
import { getAgentRuns, resetAgentRuns } from '../../peer/agent-runs.js';
import { filesFromLedger, recordWorkerFiles } from '../../peer/agent-run-files.js';
import type { AgentRun } from '../../peer/agent-run-types.js';

const tmpDirs: string[] = [];

/** A workspace root for one test (the ledger lives under .pi/sessions/<tab>). */
function makeWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-evidence-'));
  tmpDirs.push(dir);
  return dir;
}

/** A fake session that replays the given SDK events on every prompt. */
function fakeSession(events: unknown[]): {
  subscribe: (fn: (e: unknown) => void) => () => void;
  prompt: (t: string) => Promise<void>;
} {
  const listeners: Array<(e: unknown) => void> = [];
  return {
    subscribe: (fn) => { listeners.push(fn); return () => { /* noop */ }; },
    prompt: async () => { for (const e of events) for (const fn of listeners) fn(e); },
  };
}

/** The SDK tool events of one `read` of a file. */
function readEvents(filePath: string): unknown[] {
  return [
    { type: 'tool_execution_start', toolCallId: 't1', toolName: 'read', args: { file_path: filePath } },
    { type: 'tool_execution_end', toolCallId: 't1', toolName: 'read', result: 'file content' },
  ];
}

/** Run one peer turn against a fake session and return the workspace root. */
async function runPeerTurn(ws: string, tabId: string, events: unknown[], origin: 'peer' | 'user'): Promise<void> {
  const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
  const promptTurn = createSessionPromptTurn(
    fakeSession(events), 'small', budget, () => undefined, undefined, undefined, ws, tabId,
  );
  await promptTurn('review the code', undefined, undefined, undefined, { turnOrigin: origin });
}

/** The ledger file of one tab (missing when the turn recorded nothing). */
function ledgerFile(ws: string, tabId: string): string {
  return path.join(ws, '.code-intel', 'sessions', tabId, 'evidence-ledger.json');
}

describe('SA4E-445 fix #1 — the worker turn records the files it really read', () => {
  beforeEach(() => { resetAgentRuns(); });
  afterEach(() => {
    resetAgentRuns();
    for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('writes the evidence ledger of a Round-1 worker (filesCovered > 0)', async () => {
    const ws = makeWorkspace();
    await runPeerTurn(ws, 'tab-worker-1', readEvents('src/Alpha.ts'), 'peer');

    expect(fs.existsSync(ledgerFile(ws, 'tab-worker-1'))).toBe(true);
    expect(filesFromLedger('tab-worker-1', ws)).toEqual(['src/Alpha.ts']);
  });

  it('feeds the files the worker read into its agent run (A6 symptom)', async () => {
    const ws = makeWorkspace();
    await runPeerTurn(ws, 'tab-worker-2', readEvents('src/Alpha.ts'), 'peer');

    const run: AgentRun = {
      runId: 'r1', tabId: 'tab-worker-2', parentTabId: 'tab-parent', role: 'qa-agent',
      scope: 'src', title: 'qa-agent → src', round: 1, attempt: 1, state: 'running',
      startedAt: new Date().toISOString(), filesCovered: [],
    };
    getAgentRuns().open(run);
    recordWorkerFiles('r1', 'tab-worker-2', ws);

    expect(getAgentRuns().get('r1')?.filesCovered).toEqual(['src/Alpha.ts']);
  });

  it('keeps the REAL path case (the retry brief and the citation binding compare it)', async () => {
    const ws = makeWorkspace();
    await runPeerTurn(ws, 'tab-worker-3', readEvents('documents/SA4E-445/FIX-REPORT.md'), 'peer');

    expect(filesFromLedger('tab-worker-3', ws)).toEqual(['documents/SA4E-445/FIX-REPORT.md']);
  });

  it('writes NO ledger for the coordinator turn (it owns no worker file budget)', async () => {
    const ws = makeWorkspace();
    await runPeerTurn(ws, 'tab-coordinator', readEvents('src/Alpha.ts'), 'user');

    expect(fs.existsSync(ledgerFile(ws, 'tab-coordinator'))).toBe(false);
    expect(filesFromLedger('tab-coordinator', ws)).toEqual([]);
  });
});

describe('SA4E-445 fix #1 — the EBV cursor stays verifier-only', () => {
  it('a Round-1 worker still trips on three similar empty searches', () => {
    const ws = makeWorkspace();
    const guard = createRepetitiveToolCallGuard({}, {}, {
      sessionId: 'tab-worker-4', workspaceRoot: ws, recordEvidence: true,
    });
    for (let i = 0; i < 3; i++) {
      guard.observe({ type: 'tool_execution_start', toolCallId: `g${i}`, toolName: 'grep', args: { pattern: 'foo', path: 'src' } });
      guard.observe({ type: 'tool_execution_end', toolCallId: `g${i}`, toolName: 'grep', result: 'No matches found' });
    }
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPETITIVE_EMPTY_SEARCH');
  });

  it('the verifier advances the cursor instead of tripping', () => {
    const ws = makeWorkspace();
    const guard = createRepetitiveToolCallGuard({}, {}, {
      sessionId: 'tab-verifier', workspaceRoot: ws, recordEvidence: true, ebvMode: true,
    });
    for (let i = 0; i < 3; i++) {
      guard.observe({ type: 'tool_execution_start', toolCallId: `g${i}`, toolName: 'grep', args: { pattern: 'foo', path: 'src' } });
      guard.observe({ type: 'tool_execution_end', toolCallId: `g${i}`, toolName: 'grep', result: 'No matches found' });
    }
    expect(guard.isTripped()).toBe(false);
  });
});
