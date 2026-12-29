/**
 * SA4E-445 — UAT live follow-up (Lane B): the COORDINATOR fetches and delivers
 * the findings ITSELF — the user never has to call `worker_findings_recall`.
 *
 * THE DEFECT: `fallback-coordinator-sections.ts` closed the report with
 * "Dùng `worker_findings_recall` để lấy đầy đủ findings từ KB" — the report
 * pushed its own retrieval work onto the USER.
 *
 * THE FIX (this suite covers it):
 *   B1 the report CARRIES the findings (local copy → host recall → honest gap);
 *   B2 the host recalls them itself (no model, no model recall budget).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { makeWorkspace, writeWorkspaceFile } from './helpers/sa4e-445-z-fixtures.js';
import { indexRow, writeIndex } from './helpers/sa4e-445-bb-fixtures.js';
import { buildFallbackCoordinatorReport } from '../session-host/fallback-coordinator-report.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { resetRecallCache } from '../peer/recall-cache.js';
import { resetAgentRuns } from '../peer/agent-runs.js';
import { RAW_THINKING_NOTICE } from '../peer/worker-findings-recall-raw-thinking.js';
import { UNSTRUCTURED_THINKING_HEADER } from '../peer/worker-thinking-fallback.js';
import { logger } from '../../logger.js';

/** A fake KB port: `mem_get` returns the stored body of the entry. */
function fakeKb(store: Record<number, string>) {
  return {
    callTool: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name !== 'mem_get') return '';
      const id = Number(args.id);
      return `#${id} [WORKER_FINDING]\n${store[id] ?? ''}`;
    }),
  };
}

/** The local copy of a worker report (the full text, on disk). */
export function localCopy(root: string, sessionId: string, name: string, body: string): string {
  return writeWorkspaceFile(root, `.code-intel/sessions/${sessionId}/findings/${name}.md`, body);
}

describe('SA4E-445 Lane B — the coordinator delivers the findings ITSELF', () => {
  let root: string;
  beforeEach(() => {
    root = makeWorkspace('sa4e-445-laneB-');
    resetAgentRuns();
    resetRecallCache();
  });
  afterEach(() => {
    resetAgentRuns();
    resetRecallCache();
    setWorkerFindingsKb(undefined);
  });

  it('B1 — attaches the worker findings (local copy): the user needs NO tool call', async () => {
    const sid = 'laneB-1';
    const local = localCopy(root, sid, 'dev-agent-r1',
      'backend/src/a.ts:12 — null deref — the guard is missing\nFINDINGS: 1');
    writeIndex(root, sid, [indexRow(651233, 'dev-agent', 'backend/src', {
      localPath: local, workerTabId: 'tab-1234567890',
    })]);
    const report = await buildFallbackCoordinatorReport(root, sid, 'hãy review toàn bộ repo');
    expect(report).toContain('### dev-agent → backend/src (round 1, kb #651233, tab tab-1234)');
    expect(report).toContain('backend/src/a.ts:12 — null deref — the guard is missing');
  });

  it('B1 — the footer NEVER asks the user to call worker_findings_recall', async () => {
    const sid = 'laneB-2';
    const local = localCopy(root, sid, 'qa-agent-r1', 'src/b.ts:3 — off by one');
    writeIndex(root, sid, [indexRow(2, 'qa-agent', 'src', { localPath: local })]);
    const report = await buildFallbackCoordinatorReport(root, sid, 'hãy review toàn bộ repo');
    expect(report).not.toContain('worker_findings_recall');
    expect(report).toContain('KHÔNG cần gọi tool');
    const english = await buildFallbackCoordinatorReport(root, sid, 'review the repo');
    expect(english).not.toContain('worker_findings_recall');
    expect(english).toContain('you do NOT need to call any tool');
  });

  it('B1 — never dumps the raw thinking of a worker (only the notice)', async () => {
    const sid = 'laneB-3';
    const local = localCopy(root, sid, 'raw-thinking',
      `${UNSTRUCTURED_THINKING_HEADER}\nLet me think about the secret token logic…`);
    writeIndex(root, sid, [indexRow(3, 'qa-agent', 'src', { localPath: local })]);
    const report = await buildFallbackCoordinatorReport(root, sid, 'review the repo');
    expect(report).toContain(RAW_THINKING_NOTICE);
    expect(report).not.toContain('Let me think about the secret token logic');
  });

  it('B2 — uses the HOST recall when the local copy is missing', async () => {
    const sid = 'laneB-4';
    setWorkerFindingsKb(fakeKb({ 777: 'frontend/src/b.ts:7 — missing await — the promise leaks' }));
    writeIndex(root, sid, [indexRow(777, 'qa-agent', 'frontend/src')]);
    const report = await buildFallbackCoordinatorReport(root, sid, 'review the repo');
    expect(report).toContain('frontend/src/b.ts:7 — missing await — the promise leaks');
    expect(report).toContain('kb #777');
  });

  it('B2 — the recall never consumes the MODEL recall budget', async () => {
    const sid = 'laneB-5';
    const local = localCopy(root, sid, 'dev-agent-r1', 'src/c.ts:1 — a finding');
    writeIndex(root, sid, [indexRow(4, 'dev-agent', 'src', { localPath: local })]);
    const before = (await import('../peer/recall-budget.js')).recallCallCount(sid);
    await buildFallbackCoordinatorReport(root, sid, 'review the repo');
    const after = (await import('../peer/recall-budget.js')).recallCallCount(sid);
    expect(after).toBe(before);
  });

  it('B1 — says so when the findings section is truncated (never silently)', async () => {
    const sid = 'laneB-6';
    const rows = Array.from({ length: 12 }, (_, i) => indexRow(100 + i, 'dev-agent', `scope-${i}`, {
      localPath: localCopy(root, sid, `f${i}`, 'X'.repeat(1400)),
    }));
    writeIndex(root, sid, rows);
    const report = await buildFallbackCoordinatorReport(root, sid, 'hãy review toàn bộ repo');
    expect(report).toContain('đã cắt bớt — còn');
    expect(report).toContain('scope chưa hiển thị');
  });

  it('B1 — marks a body that was cut at the per-entry cap', async () => {
    const sid = 'laneB-7';
    const local = localCopy(root, sid, 'big', 'Y'.repeat(2500));
    writeIndex(root, sid, [indexRow(5, 'dev-agent', 'src', { localPath: local })]);
    const report = await buildFallbackCoordinatorReport(root, sid, 'hãy review toàn bộ repo');
    expect(report).toContain('đã cắt bớt — còn 1000 ký tự trong phần này chưa hiển thị');
  });

  it('B2 — a DEAD KB degrades the report but never kills it (fail-open + a log line)', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const sid = 'laneB-8';
    const local = localCopy(root, sid, 'dev-agent-r1', 'src/f.ts:2 — the finding survives a dead KB');
    writeIndex(root, sid, [indexRow(8, 'dev-agent', 'src', { localPath: local })]);
    setWorkerFindingsKb(undefined); // the backend is gone — the recall MUST fail open
    const report = await buildFallbackCoordinatorReport(root, sid, 'hãy review toàn bộ repo');
    expect(report).toContain('the finding survives a dead KB');
    const logged = warn.mock.calls.map((c) => JSON.stringify(c)).join('\n');
    expect(logged).toContain('[HostFindingsRecall]');
    warn.mockRestore();
  });
});
