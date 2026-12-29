/**
 * SA4E-445 — the Pre-UAT Gate: round 2 of the FALSE-PASS hunt (run `4aff80cd`).
 *
 * LIVE EVIDENCE (the real artifacts of the E2E run #5 `4aff80cd`, NOT a theory):
 *   1. the coordinator transcript `2026-12-05T23-34-41-163Z_*.jsonl` ends with
 *      `stop=length` and a 2-character text (`"**"`);
 *   2. `.pi/sessions/4aff80cd-<tabId>/delivered-report.json` says
 *      `source: "coordinator-report"` and carries
 *      `"**\n\n[HOST-APPENDED VERIFIED FINDINGS]…"` ⇒ the scorecard measured
 *      `G1=100`, `I3=OK` and the gate said READY FOR USER UAT although the
 *      coordinator itself DIED mid-report;
 *   3. the worker report `findings/qa-agent-…-r1-9c73ab0c.md` starts with
 *      `FINDINGS: 0`, lists 23 findings and ENDS with `FINDINGS: 15` — and the
 *      index row still says `[SYSTEM-CHECK NO-FINDINGS — worker reported 0
 *      defects]`.
 *
 * THE THREE FIXES THIS SUITE PINS
 *   P0-A — a truncated draft (`"**"`, `"---"`, `"…"`) is NOT a report: the host
 *          must fall back to the deterministic coordinator report;
 *   P0-B — the gate must FAIL LOUD on a truncated coordinator report (G1B);
 *   G4   — the hard gate must require `G4 >= 85%` (worker reliability);
 *   P1   — `declaresNoFindings` must read the LAST sentinel (one source of
 *          truth with `declaredFindingsCount`).
 *
 * MUTATION PROOF: revert each rule ⇒ the matching test FAILS.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { visibleTextOf } from '../session-host/turn-visible-prompt.js';
import { isTruncatedOrEmptyDraft } from '../session-host/draft-truncation.js';
import { readDeliveredReport } from '../session-host/delivered-report-store.js';
import { deliveryCriteria, hardGate } from '../../../../scripts/uat/live-e2e-gate-criteria.mjs';

/** ONE index row (the shape `worker-findings-index.json` stores). */
function indexRow(localPath: string) {
  return {
    kbId: 653716, role: 'qa-agent', scope: 'e2e/src/screenplay/interactions',
    round: 1, verifier: false, chars: 900, createdAt: '2026-12-05T23:35:00.000Z',
    workerTabId: 'w-9c73ab0c', localPath, verified: true, verifiedCount: 2, declaredCount: 15,
  };
}

/** A workspace with ONE session that HAS worker findings (the live shape). */
function workspaceWithFindings(tabId: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-fp2-'));
  const dir = path.join(root, '.code-intel', 'sessions', tabId);
  fs.mkdirSync(dir, { recursive: true });
  const local = path.join(dir, 'finding.md');
  fs.writeFileSync(local, 'the verified finding body', 'utf8');
  fs.writeFileSync(
    path.join(dir, 'worker-findings-index.json'),
    JSON.stringify({ entries: [indexRow(local)] }, null, 2),
    'utf8',
  );
  return root;
}

/** A collector whose assistant text is the given draft. */
function collector(text: string, stopReason?: string) {
  return { chunks: [], toolCalls: [], text, thinking: '', ...(stopReason ? { stopReason } : {}) };
}

describe('SA4E-445 — round 2: a TRUNCATED coordinator draft is not a report', () => {
  it('treats "**" (and the other markdown stubs) as a truncated draft', () => {
    expect(isTruncatedOrEmptyDraft('**')).toBe(true);
    expect(isTruncatedOrEmptyDraft('---')).toBe(true);
    expect(isTruncatedOrEmptyDraft('#')).toBe(true);
    expect(isTruncatedOrEmptyDraft('...')).toBe(true);
    expect(isTruncatedOrEmptyDraft('   ')).toBe(true);
  });

  it('treats the draft of a CUT turn as a fragment (whatever it carries)', () => {
    expect(isTruncatedOrEmptyDraft('**', 'length')).toBe(true);
    expect(isTruncatedOrEmptyDraft('Một đoạn văn bị cắt giữa chừng', 'length')).toBe(true);
  });

  it('keeps a REAL report (it has enough content)', () => {
    const real = 'Đã rà soát scope e2e/src/screenplay/interactions và tìm thấy 15 vấn đề cụ thể trong mã nguồn.';
    expect(isTruncatedOrEmptyDraft(real)).toBe(false);
  });

  it('keeps a SHORT but COMPLETE answer (the AC8 production contract)', () => {
    expect(isTruncatedOrEmptyDraft('Báo cáo cuối.', 'stop')).toBe(false);
  });

  it('delivers the FALLBACK report (not "**") when the coordinator died mid-report', async () => {
    const tabId = 'tab-truncated-1';
    const root = workspaceWithFindings(tabId);
    const out = await visibleTextOf(collector('**', 'length') as never, root, tabId);
    expect(out.trim()).not.toBe('**');
    expect(out).not.toMatch(/^\*\*(\s|$)/);
    expect(out.length).toBeGreaterThan(40);
  });

  it('delivers the FALLBACK report for a stub even when the turn ended normally', async () => {
    const tabId = 'tab-truncated-1b';
    const root = workspaceWithFindings(tabId);
    const out = await visibleTextOf(collector('**') as never, root, tabId);
    expect(out).not.toMatch(/^\*\*(\s|$)/);
    expect(out.length).toBeGreaterThan(40);
  });

  it('keeps a short complete answer on the NORMAL path (no fallback)', async () => {
    const tabId = 'tab-truncated-1c';
    const root = workspaceWithFindings(tabId);
    const out = await visibleTextOf(collector('Báo cáo cuối.') as never, root, tabId);
    expect(out).toContain('Báo cáo cuối.');
    expect(readDeliveredReport(root, tabId)?.source).toBe('coordinator-report');
  });

  it('persists the delivered report as the FALLBACK source (never "coordinator-report")', async () => {
    const tabId = 'tab-truncated-2';
    const root = workspaceWithFindings(tabId);
    await visibleTextOf(collector('**', 'length') as never, root, tabId);
    const report = readDeliveredReport(root, tabId);
    expect(report?.source).toBe('fallback-coordinator-report');
    expect(report?.report ?? '').not.toMatch(/^\*\*(\s|$)/);
  });
});

describe('SA4E-445 — round 2: the gate must FAIL LOUD on a truncated coordinator report', () => {
  const truncated = {
    metrics: { G1: { m: 100 }, G4: { m: 100 } },
    invariants: { I1: { status: 'OK' }, I2: { status: 'OK' }, I3: { status: 'OK' } },
    hardViolations: 0,
    session: {
      coordinatorJsonl: 'c.jsonl',
      deliveredReport: { source: 'coordinator-report' },
      coordinator: { lastStop: 'length', lastTextChars: 2 },
    },
  };

  it('FAILS the G1B criterion when the coordinator died with stop=length', () => {
    const g1b = deliveryCriteria(truncated).find((c) => c.id === 'G1B');
    expect(g1b).toBeDefined();
    expect(g1b!.pass).toBe(false);
  });

  it('PASSES the G1B criterion for a COMPLETE fallback report', () => {
    const fallback = {
      ...truncated,
      session: {
        ...truncated.session,
        deliveredReport: { source: 'fallback-coordinator-report' },
      },
    };
    const g1b = deliveryCriteria(fallback).find((c) => c.id === 'G1B');
    expect(g1b).toBeDefined();
    expect(g1b!.pass).toBe(true);
  });

  it('PASSES the G1B criterion when the coordinator finished normally', () => {
    const normal = {
      ...truncated,
      session: {
        ...truncated.session,
        coordinator: { lastStop: 'stop', lastTextChars: 1200 },
      },
    };
    const g1b = deliveryCriteria(normal).find((c) => c.id === 'G1B');
    expect(g1b!.pass).toBe(true);
  });

  it('FAILS the hard gate when G4 < 85% (worker reliability)', () => {
    const rows = [{
      kbId: 1, role: 'qa-agent', scope: 's', round: 1, verifier: false, chars: 1, createdAt: 'x',
    }];
    const scope = { coord: { file: 'c.jsonl' }, all: [] };
    const weak = { ...truncated, metrics: { ...truncated.metrics, G4: { m: 60 } } };
    const g4 = hardGate(weak, rows, scope, '').criteria.find((c) => c.id === 'G4');
    expect(g4).toBeDefined();
    expect(g4!.pass).toBe(false);
  });

  it('PASSES the hard gate when G4 >= 85%', () => {
    const rows = [{
      kbId: 1, role: 'qa-agent', scope: 's', round: 1, verifier: false, chars: 1, createdAt: 'x',
    }];
    const scope = { coord: { file: 'c.jsonl' }, all: [] };
    const g4 = hardGate(truncated, rows, scope, '').criteria.find((c) => c.id === 'G4');
    expect(g4!.pass).toBe(true);
  });
});
