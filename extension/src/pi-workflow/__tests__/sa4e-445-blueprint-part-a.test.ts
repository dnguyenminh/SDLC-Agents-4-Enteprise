/**
 * SA4E-445 — the UNIFIED FIX BLUEPRINT (2026-11-28), PHẦN A: A1..A4.
 *
 * Every test here is REVERT-PROOF: undoing the production fix makes the test
 * fail. The suite covers the root causes the blueprint documented:
 *
 *  A1 — peer turn is not auto-chunked, the chunk path keeps the tool calls,
 *       the task envelope does not duplicate the tool guidance / protocol.
 *  A2 — the watchdog does not kill the coordinator, a cut worker keeps its
 *       partial report, the agent run dies immediately.
 *  A3 — the Temp-KB compaction mirror never pollutes the findings index.
 *  A4 — "FINDINGS: 0" is a valid report, every worker owns its KB source.
 *
 * (A5..A9 live in `sa4e-445-blueprint-part-a2.test.ts` — the repo standard
 * keeps every file inside 200 lines; every assertion below is VERBATIM.)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// ── A1 ───────────────────────────────────────────────────────────────────────
import { wrapPeerTaskPrompt, type PeerPromptEnvelope } from '../peer/envelope.js';
import { WORKER_TOOL_GUIDANCE } from '../peer/worker-tool-guidance.js';
import { WORKER_REPORT_PROTOCOL } from '../peer/worker-report-protocol.js';
import { runChunkedTurn } from '../session-host/turn-chunked.js';

// ── A2 ───────────────────────────────────────────────────────────────────────
import { withWorkerWatchdog } from '../peer/worker-watchdog.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import type { PeerRegistryEntry } from '../peer/types.js';

// ── A3 / A4 ──────────────────────────────────────────────────────────────────
import { targetEntries } from '../peer/worker-findings-recall-target.js';
import { appendWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { workerFindingSource } from '../peer/worker-findings-kb-ingest.js';
import { hasNegativeConclusion, hasStructuredFinding } from '../peer/worker-report-shape.js';

/** Count the occurrences of a marker in a text. */
function occurrences(text: string, marker: string): number {
  return text.split(marker).length - 1;
}

/** The envelope of one worker task. */
const header: PeerPromptEnvelope = {
  v: 1, kind: 'peer-inbound', fromTabId: 'tab-coordinator', fromAgentName: 'sm-agent',
  fromRole: 'sm-agent', taskId: 'task-1', sentAt: '2026-11-28T00:00:00.000Z',
};

describe('SA4E-445 A1 — the peer prompt is not duplicated and the turn is not chunked', () => {
  it('does NOT re-append the tool guidance / report protocol to a brief that already has them', () => {
    const brief = `Review backend/src.\n\n${WORKER_TOOL_GUIDANCE}\n\n${WORKER_REPORT_PROTOCOL}`;
    const wrapped = wrapPeerTaskPrompt(header, brief);
    expect(occurrences(wrapped, 'MANDATORY TOOL ORDER:')).toBe(1);
    expect(occurrences(wrapped, '"FINDINGS: <number>"')).toBe(1);
  });

  it('still appends BOTH blocks to a bare task message', () => {
    const wrapped = wrapPeerTaskPrompt(header, 'Review backend/src.');
    expect(occurrences(wrapped, 'MANDATORY TOOL ORDER:')).toBe(1);
    expect(occurrences(wrapped, '"FINDINGS: <number>"')).toBe(1);
  });

  it('keeps the tool calls of EVERY chunk (the chunk path used to return [])', async () => {
    const prompts: string[] = [];
    const runOnce = async (promptText: string) => {
      prompts.push(promptText);
      return { text: `part-${prompts.length}`, toolCalls: [{ id: `t${prompts.length}`, name: 'read', arguments: {} }] };
    };
    // SA4E-445 round 5: the brief MUST have paragraphs — `chunkPrompt` splits on
    // /\n\s*\n/, so a '\n'-joined text is ONE chunk. The old fixture only
    // produced 2 provider calls because the chunk path ALWAYS made the extra
    // synthesis call (the defect round 5 removed) ⇒ the assertion was
    // satisfied for the wrong reason and NEVER exercised "EVERY chunk".
    const long = Array.from({ length: 400 }, (_, i) => `line ${i} of the worker brief`).join('\n\n');
    const result = await runChunkedTurn(long, runOnce, () => undefined, () => undefined);
    expect(prompts.length).toBeGreaterThan(1);
    expect(result.toolCalls.length).toBe(prompts.length);
  });

  it('falls back to the REAL chunk answers when the synthesis returns nothing', async () => {
    let call = 0;
    const runOnce = async () => {
      call++;
      return { text: call === 1 ? 'the real report' : '', toolCalls: [] };
    };
    // SA4E-445 round 5: same faithful fixture as the test above (real chunks).
    const long = Array.from({ length: 400 }, (_, i) => `line ${i} of the worker brief`).join('\n\n');
    const result = await runChunkedTurn(long, runOnce, () => undefined, () => undefined);
    expect(result.text).toContain('the real report');
  });
});

describe('SA4E-445 A2 — the watchdog keeps the partial report and never kills the coordinator', () => {
  const peer = { tabId: 'worker-1', role: 'dev-agent', workspaceRoot: '/ws' } as PeerRegistryEntry;

  beforeEach(() => { resetAgentRuns(); delete process.env.SDLC_WORKER_TIMEOUT_MS; });
  afterEach(() => { delete process.env.SDLC_WORKER_TIMEOUT_MS; });

  it('resolves with the report the cut worker delivered inside the grace window', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '20';
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve('the partial report'), 120));
    await expect(withWorkerWatchdog(slow, peer)).resolves.toBe('the partial report');
  });

  it('marks the agent run DEAD as soon as the watchdog fires', async () => {
    process.env.SDLC_WORKER_TIMEOUT_MS = '20';
    const run = getAgentRuns().open({
      runId: 'run-1', tabId: 'worker-1', parentTabId: 'tab-coordinator', role: 'dev-agent',
      scope: 'backend/src', title: 'dev-agent → backend/src', round: 1, attempt: 1, state: 'running',
      startedAt: new Date().toISOString(), filesCovered: [],
    });
    expect(run.state).toBe('running');
    const hung = new Promise<string>(() => { /* never settles */ });
    await expect(withWorkerWatchdog(hung, peer)).rejects.toThrow(/WORKER_TIMEOUT|WORKER_BUDGET/);
    expect(getAgentRuns().get('run-1')!.state).toBe('dead');
  });
});

describe('SA4E-445 A3 — the Temp-KB compaction mirror never enters the findings index', () => {
  let workspace = '';

  beforeEach(() => { workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-a3-')); });
  afterEach(() => { fs.rmSync(workspace, { recursive: true, force: true }); });

  it('filters the compactor rows out of the recall targets', () => {
    appendWorkerFindingsIndex('tab-1', workspace, {
      kbId: 11, role: 'compactor', scope: 'temp-kb:thinking', round: 1, verifier: false,
      chars: 10, createdAt: new Date().toISOString(),
    });
    appendWorkerFindingsIndex('tab-1', workspace, {
      kbId: 12, role: 'security-agent', scope: 'backend/src', round: 1, verifier: false,
      chars: 10, createdAt: new Date().toISOString(),
    });
    const { rows } = targetEntries({ sessionId: 'tab-1', workspaceRoot: workspace, query: 'q', maxChars: 100 });
    expect(rows.map((r) => r.kbId)).toEqual([12]);
  });
});

describe('SA4E-445 A4 — "FINDINGS: 0" is a report and every worker owns its source', () => {
  it('treats "FINDINGS: 0" as a negative conclusion (not a gap)', () => {
    expect(hasNegativeConclusion('## Report\n\nNo issues found.\n\nFINDINGS: 0')).toBe(true);
    expect(hasStructuredFinding('## Report\n\nNo issues found.\n\nFINDINGS: 0')).toBe(true);
  });

  it('gives two workers of the same round DIFFERENT KB sources', () => {
    const base = { sessionId: 'tab-1', role: 'qa-agent', scope: '', round: 1, verifier: false };
    const a = workerFindingSource({ ...base, workerTabId: 'aaaaaaaa-1111' }, 'report A');
    const b = workerFindingSource({ ...base, workerTabId: 'bbbbbbbb-2222' }, 'report B');
    expect(a).not.toBe(b);
  });

  it('falls back to a text hash when the worker tab id is unknown', () => {
    const base = { sessionId: 'tab-1', role: 'qa-agent', scope: '', round: 1, verifier: false };
    const a = workerFindingSource(base, 'report A');
    const b = workerFindingSource(base, 'report B');
    expect(a).not.toBe(b);
  });

  it('keeps the informative scope in the source (the role alone is not enough)', () => {
    const src = workerFindingSource(
      { sessionId: 'tab-1', role: 'security-agent', scope: 'backend/src', round: 2, verifier: false },
      'report',
    );
    expect(src).toContain('r2/security-agent/backend-src');
  });
});
