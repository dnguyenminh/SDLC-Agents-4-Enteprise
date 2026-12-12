/**
 * SA4E-445 — PHẦN 8, `BB1..BB2` — the UAT follow-up suite of session `75098fd8`.
 *
 * LIVE EVIDENCE (session `75098fd8-9ec2-4322-b12d-04248edf3688`, 2026-11-30
 * 19:45 → 20:17, 32 minutes, 1 coordinator + 16 workers):
 *   - the transport layer PASSED (AA2/AA4/AA5/`REPEATED_READ` = 0 errors);
 *   - the OUTPUT quality collapsed: 0 confirmed bugs, `submit_finding` 0/175,
 *     the coverage stayed inside `backend/src/modules/pega/*` + `memory/*`
 *     (0% `extension/src`, 0% `e2e/src`) and the UI NEVER received a final
 *     report (it froze on the half sentence "Those recalled IDs were
 *     backend/pega, not the frontend bugs…").
 *
 *   BB1 the root anchor is destroyed (the coordinator/worker forget the task);
 *   BB2 the synthesis turn is killed by the brake (8/16 workers died).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Message } from '@earendil-works/pi-ai';
import { makeWorkspace, writeWorkspaceFile } from './helpers/sa4e-445-z-fixtures.js';
import {
  SMALL_BUDGET, userMsg, asstText, asstCall, toolRes, joinedText, indexRow, writeIndex,
  mockSdkSession, mockSynthesisHost,
} from './helpers/sa4e-445-bb-fixtures.js';
import { pruneOldestTurnsToFit } from '../transcript-compaction/turn-pruner.js';
import { forcedSynthesisPrompt } from '../peer/worker-thinking-cap.js';
import { compactSessionFindingsAnchor } from '../session-host/session-findings-anchor.js';
import { createSessionPromptTurn } from '../session-host/turn-executor.js';
import { runSynthesisTurn } from '../peer/worker-synthesis-turn.js';
import { LEAF_WORKER_PREAMBLE } from '../peer/leaf-worker-prompt.js';
import type { WorkerLoopState } from '../peer/worker-work-loop-types.js';

describe('SA4E-445 BB1 — the root anchor survives (the task is NEVER destroyed)', () => {
  it('keeps turns[0][0] (the [AUTO-DELEGATION] plan) when the history is over budget', () => {
    const anchor = '[AUTO-DELEGATION] round 1 plan\nSession date: 2026-11-30\n' + 'KB #651233 valid id\n'.repeat(60);
    const messages: Message[] = [
      userMsg(anchor),
      asstCall('tc-1', 'read_code_block'),
      toolRes('tc-1', 'read_code_block', 'x'.repeat(20000)),
      userMsg('[SYSTEM NOTE] ' + 'n'.repeat(4000)),
      asstText('the answer of the turn'),
    ];
    const res = pruneOldestTurnsToFit(messages, 2000);
    const text = joinedText(res.messages);
    expect(text).toContain('[AUTO-DELEGATION]');
    expect(text).toContain('Session date:');
    expect(res.tokensAfter).toBeLessThanOrEqual(2000);
  });

  it('COMPACTS the anchor (never empties it) when even the anchor is over budget', () => {
    const anchor = '[AUTO-DELEGATION] round 1 plan\nSession date: 2026-11-30\n' + 'KB #651233 valid id\n'.repeat(200);
    const messages: Message[] = [
      userMsg(anchor),
      asstCall('tc-1', 'read_code_block'),
      toolRes('tc-1', 'read_code_block', 'x'.repeat(20000)),
      asstText('the answer of the turn'),
    ];
    const res = pruneOldestTurnsToFit(messages, 500);
    const text = joinedText(res.messages);
    expect(text).toContain('[AUTO-DELEGATION]');
    expect(text).toContain('Session date:');
    expect(text).toContain('[earlier anchor lines compacted]');
    expect(res.tokensAfter).toBeLessThanOrEqual(500);
  });

  it('the forced synthesis prompt carries the SCOPE + the files the worker really read', () => {
    const prompt = forcedSynthesisPrompt({
      scope: 'backend/src/modules/memory/task-queue',
      verifiedFiles: ['backend/src/modules/memory/task-queue/TaskQueueRepository.ts'],
    });
    expect(prompt).toContain('SCOPE: backend/src/modules/memory/task-queue');
    expect(prompt).toContain('FILES YOU READ');
    expect(prompt).toContain('TaskQueueRepository.ts');
  });

  it('the forced synthesis prompt stays backwards compatible with the findings array', () => {
    const prompt = forcedSynthesisPrompt([{
      id: 'F-01', workerTabId: 'w1', role: 'qa-agent', scope: 'backend/src', round: 1,
      file_path: 'backend/src/a.ts', start_line: 1, end_line: 3,
      quoted_code: 'const a = 1;', severity: 'HIGH', symptom: 'crash on boot', root_cause: 'null deref',
      verifiedAt: '2026-01-01T00:00:00.000Z',
    }]);
    expect(prompt).toContain('ACCEPTED FINDING IDS: F-01');
  });

  it('the grounded anchor lists ONLY the real KB ids of the session (never an invented one)', () => {
    const root = makeWorkspace('sa4e-445-bb1-');
    const sessionId = 'bb1-session';
    writeIndex(root, sessionId, [
      indexRow(651233, 'sa-agent', 'backend/src', { verifiedCount: 2 }),
      indexRow(651345, 'qa-agent', 'extension/src', { error: 'kb offline' }),
    ]);
    const anchor = compactSessionFindingsAnchor(sessionId, root);
    expect(anchor).toContain(`Session date: ${new Date().toISOString().slice(0, 10)}`);
    expect(anchor).toContain('#651233');
    expect(anchor).toContain('#651345');
    expect(anchor).toContain('GAP');
    expect(anchor).not.toContain('#651277');
    expect(anchor.length).toBeLessThanOrEqual(1200);
  });
});

describe('SA4E-445 BB2 — the synthesis turn is report-only (it can never be killed)', () => {
  let root: string;
  beforeEach(() => { root = makeWorkspace('sa4e-445-bb2-'); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('locks the tools for the turn and releases them in the finally block', async () => {
    const lock = vi.fn();
    const session = mockSdkSession((sub) => {
      sub({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'read_code_block', args: { file_path: 'a.ts' } });
      sub({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'read_code_block', result: 'x'.repeat(40000) });
    });
    const promptTurn = createSessionPromptTurn(
      session, 'small', SMALL_BUDGET, () => undefined, undefined, undefined, root, 'tab-bb2', lock,
    );
    const res = await promptTurn('write the report', undefined, undefined, undefined, {
      turnOrigin: 'peer', synthesisMode: true, priorUsedTokens: 99999,
    });
    expect(lock).toHaveBeenNthCalledWith(1, true);
    expect(lock).toHaveBeenNthCalledWith(2, false);
    expect(res.tripped).toBeFalsy();
    expect(String(res.tripReason ?? '')).not.toContain('TOKEN_HEADROOM_REACHED');
  });

  it('the synthesis + forced turns BOTH run with synthesisMode (the report turn never explores)', async () => {
    const { host, prompts, seen } = mockSynthesisHost();
    const readFile = 'backend/src/modules/memory/task-queue/TaskQueueRepository.ts';
    writeWorkspaceFile(root, readFile, 'export const q = 1;\n');
    const state = {
      result: { text: '', toolCalls: [{ name: 'read_code_block', arguments: { file_path: readFile } }] },
      totalTools: 0, checkpoints: 0, startedAt: Date.now(), usedTokens: 0,
    } as WorkerLoopState;
    const forced = await runSynthesisTurn(host, state, { turnOrigin: 'peer' }, undefined, undefined, {
      sessionId: 'bb2-worker', workspaceRoot: root, scope: 'backend/src/modules/memory/task-queue',
    });
    expect(forced).toBe(true);
    expect(prompts).toHaveLength(2);
    expect(seen[0]?.synthesisMode).toBe(true);
    expect(seen[1]?.synthesisMode).toBe(true);
    expect(prompts[1]).toContain('SCOPE: backend/src/modules/memory/task-queue');
    expect(prompts[1]).toContain('TaskQueueRepository.ts');
  });

  it('the leaf preamble tells the worker to REPORT when there are no tools (no conflict)', () => {
    expect(LEAF_WORKER_PREAMBLE).toContain('FINAL report');
    expect(LEAF_WORKER_PREAMBLE).not.toContain('Your FIRST action MUST be a tool call');
  });
});
