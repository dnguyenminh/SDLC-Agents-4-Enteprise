/**
 * SA4E-445 — UAT live follow-up (Lane B): the DELIVERED report is persisted.
 *
 * The Round-0 meter must be able to PROVE that the user received a report.
 * The host therefore writes the exact text it delivered next to the session's
 * evidence (`.code-intel/sessions/<tabId>/delivered-report.json`).
 *
 * CONTRACT (shared with Lane A): the file name and the shape MUST NOT change.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { makeWorkspace, writeWorkspaceFile } from './helpers/sa4e-445-z-fixtures.js';
import { fakeStream, indexRow, openWorkerRun, writeIndex } from './helpers/sa4e-445-bb-fixtures.js';
import { visibleTextOf } from '../session-host/turn-visible-prompt.js';
import {
  DELIVERED_REPORT_FILE,
  readDeliveredReport,
  writeDeliveredReport,
} from '../session-host/delivered-report-store.js';
import { resetRecallCache } from '../peer/recall-cache.js';
import { resetAgentRuns } from '../peer/agent-runs.js';
import { recoverWithFallbackReport } from '../pi-workflow-adapter/coordinator-fallback-recovery.js';

/** The local copy of a worker report (the full text, on disk). */
function localCopy(root: string, sessionId: string, name: string, body: string): string {
  return writeWorkspaceFile(root, `.code-intel/sessions/${sessionId}/findings/${name}.md`, body);
}

describe('SA4E-445 Lane B — the delivered report is persisted (B3)', () => {
  let root: string;
  beforeEach(() => {
    root = makeWorkspace('sa4e-445-laneB-store-');
    resetAgentRuns();
    resetRecallCache();
  });
  afterEach(() => { resetAgentRuns(); resetRecallCache(); });

  it('writes the shared contract shape (deliveredAt ISO, source, report) — UTF-8 without BOM', () => {
    const file = writeDeliveredReport(root, 'tab-store', 'THE REPORT TEXT');
    expect(file).toBeTruthy();
    expect(file).toBe(path.join(root, '.code-intel', 'sessions', 'tab-store', DELIVERED_REPORT_FILE));
    const raw = fs.readFileSync(file!, 'utf8');
    expect(raw.charCodeAt(0)).not.toBe(0xfeff);
    const parsed = JSON.parse(raw);
    expect(parsed.source).toBe('fallback-coordinator-report');
    expect(parsed.report).toBe('THE REPORT TEXT');
    expect(parsed.deliveredAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const back = readDeliveredReport(root, 'tab-store');
    expect(back?.report).toBe('THE REPORT TEXT');
    expect(back?.source).toBe('fallback-coordinator-report');
  });

  it('reads back null for a corrupt artifact (never throws)', () => {
    writeWorkspaceFile(root, `.code-intel/sessions/tab-bad/${DELIVERED_REPORT_FILE}`, '{not json');
    expect(readDeliveredReport(root, 'tab-bad')).toBeNull();
    expect(readDeliveredReport(root, 'tab-missing')).toBeNull();
  });

  it('persists the fallback report delivered by the visible-text path', async () => {
    const sid = 'tab-visible';
    const local = localCopy(root, sid, 'dev-agent-r1', 'src/d.ts:9 — the delivered finding');
    writeIndex(root, sid, [indexRow(6, 'dev-agent', 'src', { localPath: local })]);
    const collector = { chunks: [], toolCalls: [], text: '', thinking: '' };
    const out = await visibleTextOf(collector as never, root, sid, 'user');
    expect(out).toContain('the delivered finding');
    expect(readDeliveredReport(root, sid)?.report).toBe(out);
  });

  it('persists the fallback report delivered by the coordinator recovery', async () => {
    const sid = 'tab-recovery';
    const local = localCopy(root, sid, 'dev-agent-r1', 'src/e.ts:4 — the recovered finding');
    writeIndex(root, sid, [indexRow(7, 'dev-agent', 'src', { localPath: local })]);
    openWorkerRun(sid, 'worker-recovery');
    const stream = fakeStream();
    const out = await recoverWithFallbackReport({
      promptTurn: vi.fn(), streamHandler: stream.handler, nodeId: 'pi',
      initialPrompt: 'review', firstStreamId: 's-recovery', maxContinues: 1, timeoutMs: 1000,
      onToolEvent: vi.fn(), abortActiveSession: vi.fn(), sessionId: sid, workspaceRoot: root,
    } as never, {
      nodeId: 'pi', continuationPrompts: [], loopKinds: [], batchIndex: 0, lastThinkingChars: 0,
    } as never);
    expect(out).not.toBeNull();
    expect(readDeliveredReport(root, sid)?.report).toContain('the recovered finding');
  });

  it('writes NO artifact when the host does NOT deliver a fallback report', async () => {
    const collector = { chunks: [], toolCalls: [], text: 'a normal answer', thinking: '' };
    const out = await visibleTextOf(collector as never, root, 'tab-none', 'user');
    expect(out).toBe('a normal answer');
    expect(readDeliveredReport(root, 'tab-none')).toBeNull();
    expect(fs.existsSync(path.join(root, '.code-intel', 'sessions', 'tab-none', DELIVERED_REPORT_FILE))).toBe(false);
  });
});
