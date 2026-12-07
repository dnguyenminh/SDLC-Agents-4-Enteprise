/**
 * SA4E-445 — UAT FOLLOW-UP FIX BLUEPRINT (part b): U3, U4.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { TAB_A, TAB_B, TEST_WORKSPACE_ROOT } from '../../__tests__/peer/helpers.js';
import { READ_ONLY_PEER_TOOLS } from '../peer/approval-read-only-tools.js';
import { collectExpiredWorker } from '../peer/expired-worker-collector.js';
import { EnoentFeedback, isEnoentResult } from '../session-host/tool-feedback-enoent.js';
import type { FeedbackResultEvent, SendResult } from '../session-host/models/tool-feedback.js';
import { useFollowupFixtures, armedHarness } from './helpers/sa4e-445-followup-fixtures.js';

useFollowupFixtures();

// ── U3 ───────────────────────────────────────────────────────────────────────
describe('U3 — read-only tools never wait for approval; a GAP never wakes the coordinator', () => {
  const REQUIRED = [
    'peer_list', 'peer_status', 'peer_wait', 'peer_agents', 'worker_findings_recall',
    'read', 'read_code_block', 'ls', 'find', 'grep', 'code_search', 'mem_search', 'get_repo_map',
  ];

  it('auto-approves every read-only tool the coordinator really calls', () => {
    for (const name of REQUIRED) expect(READ_ONLY_PEER_TOOLS.has(name), name).toBe(true);
  });

  it('keeps mutating tools behind the approval gate', () => {
    for (const name of ['write', 'edit', 'bash', 'multi_edit', 'apply_patch']) {
      expect(READ_ONLY_PEER_TOOLS.has(name), name).toBe(false);
    }
  });

  it('does NOT wake the coordinator with a narration-only (GAP) report', async () => {
    const h = armedHarness('t-gap');
    const send = vi.spyOn(h.bus, 'send').mockResolvedValue({ taskId: 't-x', state: 'queued' } as SendResult);
    const progress: unknown[] = [];
    h.bus.on('peer:progress', (e: unknown) => progress.push(e));
    h.tasks.setCompleted('t-gap', 'Tôi đã xem xét kỹ các tệp và không có gì bất thường để báo cáo.');

    await collectExpiredWorker({
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: TEST_WORKSPACE_ROOT,
      workerTabId: TAB_B, taskId: 't-gap', role: 'qa-agent', title: 'qa-agent → e2e/src',
      hints: { round: 1 }, headless: false,
    });

    expect(send).not.toHaveBeenCalled();
    expect(JSON.stringify(progress)).toContain('GAP');
  });

  it('still wakes the coordinator when the worker delivered findings', async () => {
    const h = armedHarness('t-ok');
    const send = vi.spyOn(h.bus, 'send').mockResolvedValue({ taskId: 't-x', state: 'queued' } as SendResult);
    // Create the cited file so verification passes
    fs.mkdirSync(path.join(TEST_WORKSPACE_ROOT, 'e2e', 'src'), { recursive: true });
    fs.writeFileSync(path.join(TEST_WORKSPACE_ROOT, 'e2e', 'src', 'cast.test.ts'), 'test content\n'.repeat(20));
    h.tasks.setCompleted('t-ok', '`e2e/src/cast.test.ts:10` — assertion cannot fail\nFINDINGS: 1');

    await collectExpiredWorker({
      bus: h.bus, callerTabId: TAB_A, workspaceRoot: TEST_WORKSPACE_ROOT,
      workerTabId: TAB_B, taskId: 't-ok', role: 'qa-agent', title: 'qa-agent → e2e/src',
      hints: { round: 1 }, headless: false,
    });

    expect(send).toHaveBeenCalledTimes(1);
  });
});

// ── U4 ───────────────────────────────────────────────────────────────────────
describe('U4 — a file that CONTAINS the literal ENOENT is not a miss', () => {
  let TMP = '';
  const CONTENT = "export const MESSAGE = 'ENOENT: no such file or directory';\n";

  beforeAll(() => {
    TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'uat-u4-'));
    fs.mkdirSync(path.join(TMP, 'src'), { recursive: true });
    fs.writeFileSync(path.join(TMP, 'src', 'has-enoent.ts'), CONTENT);
  });
  afterAll(() => {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* best-effort */ }
  });

  const successEvent = (): FeedbackResultEvent => ({
    toolName: 'read', toolCallId: 'c1', input: { path: 'src/has-enoent.ts' },
    content: [{ type: 'text', text: CONTENT }], isError: false,
  });

  it('treats the successful read as a HIT (the 3rd guess is not blocked)', () => {
    const fb = new EnoentFeedback(TMP);
    expect(fb.afterRead(successEvent())).toBeUndefined();
    expect(fb.afterRead(successEvent())).toBeUndefined();
    expect(fb.guardRead({ toolName: 'read', toolCallId: 'c3', input: { path: 'src/ghost.ts' } })).toBeUndefined();
  });

  it('does not mistake the file content for an error envelope', () => {
    expect(isEnoentResult(successEvent(), CONTENT)).toBe(false);
  });

  it('flags a read_code_block FILE_NOT_FOUND (with its own listing) as an error', () => {
    const fb = new EnoentFeedback(TMP);
    const text = '{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT: no such file"}\n\n[REAL LISTING of src]\nhas-enoent.ts';
    const patch = fb.afterRead({
      toolName: 'read_code_block', toolCallId: 'c4', input: { file_path: 'src/ghost.ts' },
      content: [{ type: 'text', text }], isError: false,
    });
    expect(patch?.isError).toBe(true);
    expect(patch?.content).toHaveLength(1); // the listing is not duplicated
  });
});
