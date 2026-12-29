/**
 * SA4E-445 — PHẦN 6, Z5 — the CLAIM-CHECK suite.
 *
 * The agent wire plane carries POINTERS (`taskKbId` / `replyKbId`); the host
 * owns the full text (KB + disk) and hydrates it for the user. The suite
 * proves the whole chain:
 *
 *  - the spawn stamps the registry with the task pointer (3 spawn paths);
 *  - the child hydrates the brief RAM → disk → `mem_get` (0 tool turns);
 *  - the reply envelope is correlated 1-1 on the worker TAB id (SEC-01);
 *  - the parent sees ONE compact index line, the user sees the FULL text;
 *  - the session purge deletes the replies AND the task briefs (two-way).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import { makeHarness, metaFor, TAB_A, TAB_B } from '../../__tests__/peer/helpers.js';
import { buildPeerSpawnTabTool } from '../peer/tab-tools.js';
import { getAgentRuns, resetAgentRuns, type AgentRun } from '../peer/agent-runs.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { ingestWorkerTask, hydrateWorkerTask } from '../peer/worker-task-kb-store.js';
import { correlateReplyEnvelope, formatEnvelopePromptLine } from '../peer/reply-envelope-correlator.js';
import { emitReplyEnvelope } from '../peer/reply-envelope-emitter.js';
import type { SubagentReplyEnvelope } from '../peer/models/claim-check-envelope.js';
import { appendWorkerFindingsIndex, indexedKbIds } from '../session-host/worker-findings-index.js';
import { purgeSessionEvidence } from '../session-host/session-evidence-store.js';
import { buildRoundsSummary } from '../peer/delegation-summary.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { hydrateReplyText, buildHydratedReplyMessage } from '../../chat-panel/peer-reply-hydration-bridge.js';
import { makeWorkspace, makeFakeKb, deletedIds } from './helpers/sa4e-445-z-fixtures.js';

/** Open one agent run in the registry (the host-owned state). */
function openRun(over: Partial<AgentRun> & { runId: string; tabId: string; parentTabId: string }): AgentRun {
  return getAgentRuns().open({
    role: 'qa-agent', scope: 'e2e/src', title: 'qa-agent → e2e/src', round: 1,
    attempt: 1, state: 'running', startedAt: '2026-01-01T00:00:00.000Z', filesCovered: [],
    ...over,
  });
}

/** The reply envelope of ONE worker (the host-stamped shape). */
function envelope(over: Partial<SubagentReplyEnvelope> = {}): SubagentReplyEnvelope {
  return {
    v: 1, kind: 'subagent-reply', tabId: 'child-1', parentTabId: TAB_A,
    taskId: 't1', runId: 'r1', role: 'qa-agent', scope: 'e2e/src', round: 1,
    verifier: false, status: 'completed', taskKbId: 601, replyKbId: 501,
    chars: 120, verifiedFindingsCount: 2, createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

/** One index row of a worker result. */
function indexRow(over: Partial<WorkerFindingIndexEntry> & { kbId: number }): WorkerFindingIndexEntry {
  return {
    role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 2, verifier: false,
    chars: 10, createdAt: '2026-01-01T00:00:00.000Z', ...over,
  };
}

describe('SA4E-445 Z5 — the spawn stamps the claim-check pointers', () => {
  beforeEach(() => { resetAgentRuns(); });
  afterEach(() => { resetAgentRuns(); setWorkerFindingsKb(undefined); });

  it('peer_spawn_tab returns tabId + taskKbId and the registry keeps the pointers', async () => {
    const root = makeWorkspace();
    setWorkerFindingsKb(makeFakeKb());
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A, { workspaceRoot: root }));
    const res = await buildPeerSpawnTabTool(TAB_A, h.bus).execute('call-1', {
      role: 'dev-agent', task: 'review e2e/src', scope: 'e2e/src',
    });
    const body = JSON.parse((res as { content: Array<{ text: string }> }).content[0].text) as { tabId: string; taskKbId: number | null };
    expect(body.tabId).toBeTruthy();
    expect(body.taskKbId).not.toBeNull();
    const run = getAgentRuns().getByTab(body.tabId);
    expect(run).toMatchObject({ parentTabId: TAB_A, tabId: body.tabId, taskKbId: body.taskKbId, round: 1 });
    expect(run?.localTaskPath).toContain('.code-intel');
  });
});

describe('SA4E-445 Z5 — the host hydrates the full brief', () => {
  beforeEach(() => { resetAgentRuns(); });
  afterEach(() => { resetAgentRuns(); setWorkerFindingsKb(undefined); });

  it('the brief is read RAM → disk → mem_get (the child never calls a tool for it)', async () => {
    const root = makeWorkspace();
    const kb = makeFakeKb();
    setWorkerFindingsKb(kb);
    const meta = { parentTabId: 'p1', workerTabId: 'w-ram', role: 'qa-agent', scope: 'e2e/src', round: 1 };
    const ref = await ingestWorkerTask(meta, root, 'THE FULL BRIEF');
    expect(ref.taskKbId).not.toBeNull();
    const memGets = () => kb.callTool.mock.calls.filter((c) => c[0] === 'mem_get').length;
    const fromRam = await hydrateWorkerTask({ taskKbId: ref.taskKbId, localTaskPath: ref.localTaskPath, workerTabId: 'w-ram', kb });
    expect(fromRam).toBe('THE FULL BRIEF');
    expect(memGets()).toBe(0);
    const fromDisk = await hydrateWorkerTask({ taskKbId: ref.taskKbId, localTaskPath: ref.localTaskPath, workerTabId: 'w-cold', kb });
    expect(fromDisk).toBe('THE FULL BRIEF');
    expect(memGets()).toBe(0);
    fs.rmSync(ref.localTaskPath as string);
    const fromKb = await hydrateWorkerTask({ taskKbId: ref.taskKbId, localTaskPath: ref.localTaskPath, workerTabId: 'w-cold2', kb });
    expect(fromKb).toBe('THE FULL BRIEF');
    expect(memGets()).toBe(1);
  });
});

describe('SA4E-445 Z5 — the reply envelope is correlated 1-1 (SEC-01)', () => {
  beforeEach(() => { resetAgentRuns(); });
  afterEach(() => { resetAgentRuns(); });

  it('a known child tab is accepted, a foreign one is refused', () => {
    openRun({ runId: 'r1', tabId: 'child-1', parentTabId: TAB_A, taskKbId: 601 });
    const ok = correlateReplyEnvelope(TAB_A, envelope());
    expect(ok.ok).toBe(true);
    expect(ok.ok && ok.spawned.tabId).toBe('child-1');
    const unknown = correlateReplyEnvelope(TAB_A, envelope({ tabId: 'ghost' }));
    expect(!unknown.ok && unknown.code).toBe('UNRECOGNIZED_CHILD_TAB');
    openRun({ runId: 'r2', tabId: 'child-2', parentTabId: TAB_B });
    const foreign = correlateReplyEnvelope(TAB_A, envelope({ tabId: 'child-2', runId: 'r2' }));
    expect(!foreign.ok && foreign.code).toBe('PARENT_MISMATCH');
  });

  it('the parent sees ONE compact index line (the full text stays out of the context)', () => {
    const line = formatEnvelopePromptLine(envelope());
    expect(line).toContain('tab:child-1');
    expect(line).toContain('reply:#501');
    expect(line).toContain('task:#601');
    expect(line.length).toBeLessThan(140);
  });

  it('the registry is stamped with replyKbId = the findings entry id', async () => {
    const root = makeWorkspace();
    const h = makeHarness();
    openRun({ runId: 'r3', tabId: 'child-3', parentTabId: TAB_A, taskKbId: 601 });
    const seen: SubagentReplyEnvelope[] = [];
    h.bus.on('peer:reply-envelope', (e) => seen.push(e as SubagentReplyEnvelope));
    const entry = indexRow({ kbId: 501, workerTabId: 'child-3', taskKbId: 601, round: 1 });
    await emitReplyEnvelope({
      bus: h.bus, parentTabId: TAB_A, workerTabId: 'child-3', taskId: 't1', runId: 'r3',
      status: 'completed', entry, workspaceRoot: root, text: 'THE FULL REPORT',
    });
    expect(getAgentRuns().get('r3')?.replyKbId).toBe(501);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ tabId: 'child-3', replyKbId: 501, taskKbId: 601 });
  });
});

describe('SA4E-445 Z5 — the 1-1 join + the two-way purge', () => {
  beforeEach(() => { resetAgentRuns(); });
  afterEach(() => { resetAgentRuns(); });

  it('two workers of the SAME round and title are joined by their workerTabId', () => {
    const index = [
      indexRow({ kbId: 501, workerTabId: 'tab-1' }),
      indexRow({ kbId: 502, workerTabId: 'tab-2' }),
    ];
    const spec = { role: 'qa-agent', task: 'review', title: 'qa-agent → e2e/src' };
    const result = (workerId: string) => ({
      workerId, role: 'qa-agent', title: 'qa-agent → e2e/src', status: 'fulfilled' as const,
      output: 'FINDINGS: 1 — e2e/src/a.ts:1 — broken — root cause', evidenceIds: [],
    });
    const summary = buildRoundsSummary([{ round: 2, specs: [spec, spec], results: [result('tab-1'), result('tab-2')] }], 'directive', index);
    const lines = summary.split('\n').filter((l) => l.startsWith('- #'));
    expect(lines[0]).toContain('#501');
    expect(lines[0]).toContain('tab:tab-1');
    expect(lines[1]).toContain('#502');
    expect(lines[1]).toContain('tab:tab-2');
  });

  it('the purge deletes the replies AND the task briefs (each id once)', async () => {
    const root = makeWorkspace();
    const sessionId = 'p1';
    appendWorkerFindingsIndex(sessionId, root, indexRow({ kbId: 501, round: 1, workerTabId: 'tab-1', taskKbId: 601 }));
    appendWorkerFindingsIndex(sessionId, root, indexRow({ kbId: 502, round: 1, workerTabId: 'tab-2', taskKbId: 602 }));
    // a worker that died half-way: only the REGISTRY knows its task brief
    openRun({ runId: 'r-dead', tabId: 'tab-dead', parentTabId: sessionId, taskKbId: 701 });
    expect(indexedKbIds(sessionId, root, [701]).sort((a, b) => a - b)).toEqual([501, 502, 601, 602, 701]);
    const bridge = makeFakeKb();
    await purgeSessionEvidence(sessionId, root, bridge);
    expect(deletedIds(bridge.callTool).sort((a, b) => a - b)).toEqual([501, 502, 601, 602, 701]);
  });

  it('the public purge signature is UNCHANGED (3 arguments)', () => {
    expect(purgeSessionEvidence.length).toBe(3);
  });
});

describe('SA4E-445 Z5 — the UI hydration plane', () => {
  it('the bridge hands the FULL text + every pointer to the parent tab', async () => {
    const event = { ...envelope(), text: 'THE FULL REPORT' };
    const text = await hydrateReplyText(event);
    expect(text).toBe('THE FULL REPORT');
    const msg = buildHydratedReplyMessage(event, text);
    expect(msg).toMatchObject({
      type: 'chat:peerReplyHydrated', parentTabId: TAB_A, workerTabId: 'child-1',
      taskKbId: 601, replyKbId: 501, verifiedCount: 2,
    });
    expect((msg as { text: string }).text).toBe('THE FULL REPORT');
  });
});
