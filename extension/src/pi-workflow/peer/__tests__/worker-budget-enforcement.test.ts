/**
 * SA4E-445 fix #9 (gaps d/e) — the worker budgets are enforced by the HOST.
 *
 * Until fix #9 the three budgets (20 min / 25 files / 3 findings) were a
 * PROMPT instruction only: a model may ignore it, and the UAT worker read 81
 * files and ran 3h39′ on ONE scope. The host now enforces them on the
 * evidence the host owns:
 *
 *   - the time budget stops the continuation loop and runs the report-only turn;
 *   - the file budget (the files really touched) does the same;
 *   - the finding budget condenses an over-long report with EXACTLY ONE turn
 *     (`worker-budget-findings.test.ts` — the concern was split out to keep
 *     this file inside the 200-line repo standard);
 *   - the watchdog rejects a turn that outlives the work budget.
 *
 * FAIL-SAFE: a valid finding is never dropped, truncated or downgraded — a
 * condensation that would lose a finding or a verdict is rejected and the
 * ORIGINAL report is kept.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { runWorkerWorkLoop } from '../worker-work-loop.js';
import { withWorkerWatchdog, createWatchdogActivity } from '../worker-watchdog.js';
import { emptyLedger, recordToolResult, saveLedger } from '../evidence-ledger.js';
import { resetPeerStopped } from '../peer-stop.js';
import { hostOf, tool, WS } from './helpers/sa4e-445-worker-budget-fixtures.js';
import type { ToolLiveEvent } from '../../pi-event-mapper.js';
import type { PeerRegistryEntry } from '../types.js';

const SYNTH_MARK = 'Write your FINAL report now';
/** SA4E-445 KK6 — the FORCED report-only prompt (the cut worker's ONE turn). */
const FORCED_MARK = 'STOP internal monologue NOW';
const TIME_ENV = 'SDLC_WORKER_TIME_BUDGET_MIN';
const IDLE_ENV = 'SDLC_WORKER_TIMEOUT_MS';

const peer = { tabId: 'w-budget', role: 'dev-agent', workspaceRoot: WS } as PeerRegistryEntry;

const ev = (name: string, args: Record<string, unknown>, result: string): ToolLiveEvent =>
  ({ phase: 'end', id: name + Math.random(), name, args, result });

beforeEach(() => {
  delete process.env[TIME_ENV];
  delete process.env[IDLE_ENV];
  resetPeerStopped();
});

afterEach(() => {
  delete process.env[TIME_ENV];
  delete process.env[IDLE_ENV];
  resetPeerStopped();
});

describe('fix #9 (d) — the time budget stops the worker and finalizes the report', () => {
  it('stops the continuation loop and runs the report-only turn', async () => {
    process.env[TIME_ENV] = '0.001'; // 60 ms
    const promptTurn = vi.fn(async (text: string) => {
      if (text.includes(SYNTH_MARK) || text.includes(FORCED_MARK)) return { text: 'FINAL REPORT: verified before the budget', toolCalls: [] };
      await new Promise((r) => setTimeout(r, 120)); // the continuation burns the budget
      return { text: 'partial: src/a.ts:10 null deref', toolCalls: [tool('src/a.ts')] };
    });
    const first = { text: 'partial: src/a.ts:10 null deref', toolCalls: [tool('src/a.ts')] };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-time', workspaceRoot: WS },
    );

    // 1 continuation + 1 report-only turn (KK6: the budget stop SKIPS the synthesis turn).
    expect(promptTurn).toHaveBeenCalledTimes(2);
    expect(promptTurn.mock.calls[1]![0] as string).toContain(FORCED_MARK);
    expect(promptTurn.mock.calls[1]![1]).toMatchObject({ synthesisMode: true, lockAllTools: true });
    expect(result.text).toContain('FINAL REPORT');
    expect(result.text).toContain('WORKER BUDGET STOP');
  });

  it('keeps working while the worker is within its budget', async () => {
    const promptTurn = vi.fn(async () => ({
      text: 'FINAL: src/a.ts:10 null deref', toolCalls: [tool('src/a.ts'), tool('src/b.ts'), tool('src/c.ts')],
    }));
    const first = { text: 'partial: src/a.ts:10 null deref', toolCalls: [tool('src/a.ts')] };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId: 'w-time-ok', workspaceRoot: WS },
    );

    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(result.text).not.toContain('WORKER BUDGET STOP');
  });
});

describe('fix #9 (d) — the file budget stops the worker and finalizes the report', () => {
  it('stops the continuation loop when the worker covered 25 files', async () => {
    const sessionId = 'w-files';
    const ledger = emptyLedger(sessionId, WS);
    for (let i = 0; i < 25; i++) {
      recordToolResult(ledger, ev('read_code_block', { file_path: `src/f${i}.ts`, start_line: 1, end_line: 5 }, 'code'), WS);
    }
    saveLedger(ledger);
    const promptTurn = vi.fn(async () => ({ text: 'FINAL REPORT: what the worker verified', toolCalls: [] }));
    const first = { text: 'partial: src/f0.ts:1 something', toolCalls: [tool('src/f0.ts')] };

    const result = await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId, workspaceRoot: WS },
    );

    // NO continuation — only the report-only turn finalizes the report (KK6).
    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect(promptTurn.mock.calls[0]![0] as string).toContain(FORCED_MARK);
    expect(promptTurn.mock.calls[0]![1]).toMatchObject({ synthesisMode: true, lockAllTools: true });
    expect(result.text).toContain('WORKER BUDGET STOP');
    expect(result.text).toContain('25-file budget');
  });

  it('keeps working while the worker is within its file budget', async () => {
    const sessionId = 'w-files-ok';
    const ledger = emptyLedger(sessionId, WS);
    for (let i = 0; i < 5; i++) {
      recordToolResult(ledger, ev('read_code_block', { file_path: `src/ok${i}.ts`, start_line: 1, end_line: 5 }, 'code'), WS);
    }
    saveLedger(ledger);
    const promptTurn = vi.fn(async () => ({
      text: 'FINAL: src/ok0.ts:1 done', toolCalls: [tool('src/ok0.ts'), tool('src/ok1.ts'), tool('src/ok2.ts')],
    }));
    const first = { text: 'partial: src/ok0.ts:1 something', toolCalls: [tool('src/ok0.ts')] };

    await runWorkerWorkLoop(
      hostOf(promptTurn), first, { turnOrigin: 'peer' }, undefined, undefined,
      { sessionId, workspaceRoot: WS },
    );

    expect(promptTurn).toHaveBeenCalledTimes(1);
    expect((promptTurn.mock.calls[0]![0] as string)).not.toContain(SYNTH_MARK);
  });
});

describe('fix #9 (d) — the watchdog enforces the work budget', () => {
  it('rejects an ACTIVE worker with WORKER_BUDGET_EXCEEDED', async () => {
    process.env[TIME_ENV] = '0.001'; // 60 ms
    process.env[IDLE_ENV] = '5000'; // the idle guard must NOT fire
    const activity = createWatchdogActivity();
    const heartbeat = setInterval(() => activity.mark(), 10);
    const hung = new Promise<string>(() => { /* never settles */ });

    await expect(withWorkerWatchdog(hung, peer, activity)).rejects.toThrow(/WORKER_BUDGET_EXCEEDED/);

    clearInterval(heartbeat);
  });

  it('still reports the idle timeout with the unchanged WORKER_TIMEOUT message', async () => {
    process.env[IDLE_ENV] = '20';
    const hung = new Promise<string>(() => { /* never settles */ });

    await expect(withWorkerWatchdog(hung, peer)).rejects.toThrow('WORKER_TIMEOUT: worker w-budget exceeded 0s with no progress');
  });
});
