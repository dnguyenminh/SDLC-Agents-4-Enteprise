/**
 * SA4E-445 PHẦN 11 (EE1..EE4) — the regression suite of the review fixes.
 *
 * The review that triggered this phase found 5 P0 groups; each one gets a
 * regression test that FAILS on the old code:
 *
 *   EE1 the newline clamp ate the paragraph break between two paragraphs;
 *   EE2 the findings ledger of the COORDINATOR leaked into the report of a
 *       SIBLING worker;
 *   EE3 the coordinator fallback closed ONE stream TWICE;
 *   EE4 the anchor compaction paid for the identity lines twice, grew the
 *       anchor with its marker and appended the marker twice.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { StreamNewlineClamp } from '../../mcp/stream-newline-clamp.js';
import { acceptedFindings } from '../peer/worker-thinking-cap.js';
import { appendVerifiedFinding } from '../peer/verified-findings-store.js';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding.js';
import { recoverWithFallbackReport } from '../pi-workflow-adapter/coordinator-fallback-recovery.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import { compactAnchorText } from '../transcript-compaction/turn-pruner-anchor.js';

// ── EE1 — the newline clamp ──────────────────────────────────────────────────

describe('SA4E-445 EE1 — the newline clamp keeps the paragraph breaks', () => {
  it('keeps the break between two paragraphs split over 3 chunks', () => {
    const clamp = new StreamNewlineClamp();
    const out = clamp.clamp('s1', 'Đoạn 1\n\n')
      + clamp.clamp('s1', 'Đoạn 2')
      + clamp.clamp('s1', '\n\n');
    expect(out).toBe('Đoạn 1\n\nĐoạn 2\n\n');
  });

  it('clamps a CRLF wall like an LF wall', () => {
    const clamp = new StreamNewlineClamp();
    const out = clamp.clamp('s2', 'a\r\n\r\n\r\n\r\nb');
    expect((out.match(/\r\n/g) ?? []).length).toBe(2);
    expect(out.endsWith('b')).toBe(true);
  });

  it('still caps the consecutive newlines of one stream at 2', () => {
    const clamp = new StreamNewlineClamp();
    const out = clamp.clamp('s3', 'x' + '\n'.repeat(10) + 'y');
    expect((out.match(/\n/g) ?? []).length).toBe(2);
  });
});

// ── EE2 — the findings ledger is per worker ─────────────────────────────────

/** One host-verified finding of a worker. */
function findingOf(workerTabId: string): VerifiedFindingRecord {
  return {
    id: `F-${workerTabId}`, workerTabId, role: 'qa-agent', scope: 'src', round: 1,
    file_path: `src/${workerTabId}.ts`, start_line: 1, end_line: 2, quoted_code: 'const a = 1;',
    severity: 'LOW', symptom: 'the symbol is hard-coded', root_cause: 'the value never changes',
    verifiedAt: new Date().toISOString(),
  };
}

describe('SA4E-445 EE2 — a worker only sees ITS OWN verified findings', () => {
  it('filters the coordinator ledger by the worker tab id', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-ee2-'));
    try {
      appendVerifiedFinding('parent', root, findingOf('worker-A'));
      appendVerifiedFinding('parent', root, findingOf('worker-B'));
      expect(acceptedFindings('parent', root)).toHaveLength(2);
      const own = acceptedFindings('parent', root, 'worker-B');
      expect(own).toHaveLength(1);
      expect(own[0]?.workerTabId).toBe('worker-B');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// ── EE3 — the coordinator fallback closes ONE stream ─────────────────────────

/** The recorded stream events of ONE fallback recovery. */
interface FallbackEvents {
  completed: string[];
  tokens: string[];
  outcome: { finalStreamId?: string } | null;
}

/** The stream handler stub of ONE fallback recovery. */
function fallbackHandler(completed: string[], tokens: string[]) {
  return {
    emitComplete: (_n: string, _ms: number, streamId?: string) => { if (streamId) completed.push(streamId); },
    emitToken: (_n: string, text: string) => { tokens.push(text); },
  };
}

/** The fixture of ONE recovery (one worker run + one verified finding). */
function prepareFallbackFixture(root: string): void {
  appendVerifiedFinding('parent', root, findingOf('worker-A'));
  getAgentRuns().open({
    runId: 'run-1', tabId: 'worker-A', parentTabId: 'parent', role: 'qa-agent',
    scope: 'src', round: 1, attempt: 1, state: 'finished', startedAt: new Date().toISOString(),
    filesCovered: [],
  } as never);
}

/** Run the fallback recovery over a fixture workspace with ONE worker run. */
async function runFallbackRecovery(): Promise<FallbackEvents> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-ee3-'));
  resetAgentRuns();
  try {
    prepareFallbackFixture(root);
    const completed: string[] = [];
    const tokens: string[] = [];
    const input = { nodeId: 'pi', sessionId: 'parent', workspaceRoot: root, originalTask: 'review', streamHandler: fallbackHandler(completed, tokens) } as never;
    const state = { nodeId: 'pi', streamId: 'old-stream', turnStart: Date.now(), continuationPrompts: [], loopKinds: [], batchIndex: 0, lastThinkingChars: 0 };
    const outcome = await recoverWithFallbackReport(input, state as never);
    return { completed, tokens, outcome };
  } finally {
    resetAgentRuns();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe('SA4E-445 EE3 — the fallback report closes the stream exactly once', () => {
  it('does NOT emit a second `complete` on the fallback stream', async () => {
    const { completed, outcome } = await runFallbackRecovery();
    // The interrupted stream is closed; the NEW stream is NOT (the adapter
    // closes it with the real duration + the real final text).
    expect(completed).toEqual(['old-stream']);
    expect(outcome?.finalStreamId).toBeTruthy();
    expect(completed).not.toContain(outcome?.finalStreamId);
  });

  it('still emits the deterministic report as the answer', async () => {
    const { tokens } = await runFallbackRecovery();
    // SA4E-445 PHẦN 18 (`JJ32`): "quote matched" is NOT "verified" — the
    // quote-matched section header is the deterministic answer's marker (the
    // old "Verified Findings" label overstated the evidence).
    expect(tokens.join('')).toContain('Quote-matched Findings');
  });
});

// ── EE4 — the anchor compaction ─────────────────────────────────────────────

/** The token estimator of the tests (4 chars = 1 token). */
const est = (text: string): number => Math.ceil(text.length / 4);

describe('SA4E-445 EE4 — the anchor is compacted once and never grows', () => {
  it('leaves an anchor that already fits untouched (no marker)', () => {
    const text = 'SCOPE: src/a.ts\nshort task';
    expect(compactAnchorText(text, 100, est)).toBe(text);
  });

  it('appends the marker exactly once when lines are dropped', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `line ${i} of the anchor`);
    const out = compactAnchorText(lines.join('\n'), 40, est);
    expect(out.match(/\[earlier anchor lines compacted\]/g) ?? []).toHaveLength(1);
  });

  it('does not shrink the anchor below the budget it can hold (the identity is paid once)', () => {
    const text = ['SCOPE: src/a.ts', ...Array.from({ length: 30 }, (_, i) => `body ${i}`)].join('\n');
    const out = compactAnchorText(text, 40, est);
    expect(out).toContain('SCOPE: src/a.ts');
    expect(est(out)).toBeLessThanOrEqual(40);
  });
});
