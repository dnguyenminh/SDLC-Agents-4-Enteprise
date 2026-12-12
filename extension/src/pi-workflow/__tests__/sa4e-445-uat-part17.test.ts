/**
 * SA4E-445 PHẦN 17 — the regression tests of the PHẦN 16 review findings.
 *
 * (The storage half — P1-1 / P1-2 — lives in sa4e-445-uat-part17-storage.test.ts.)
 *
 * Every test here FAILS on the pre-fix code — that is the point: they pin the
 * BEHAVIOUR, not the implementation.
 *   P0-1 — the stored report keeps its TAIL: the `FINDINGS: <n>` sentinel and
 *          the conclusion survive (the old 8.000-char head cut deleted both
 *          and silently undid the PHẦN 16 fixes `II2` L1 + `II3`).
 *   P0-2 — the coordinator line comes from the INDEX ROW: a scope that
 *          declared `FINDINGS: 0` is NO FINDINGS (not a gap), and a report
 *          longer than the 1.200-char snippet is not judged by the snippet.
 *   P0-3 — a FAILED verifier is NOT a verification (the scope stays
 *          UNVERIFIED / GAP — never VERIFIED).
 *   P1-4 — the scope-table contract is NOT a second copy of rule (8).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { capFindingText, MAX_FINDING_CHARS } from '../peer/worker-findings-capping.js';
import { ingestWorkerFindings } from '../peer/worker-findings-kb-ingest.js';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { declaredFindingsCount } from '../peer/worker-report-protocol.js';
import { buildRoundsSummary } from '../peer/delegation-summary.js';
import { scopeStatus } from '../peer/worker-findings-status.js';
import {
  WORKER_FINDINGS_VERIFY_DIRECTIVE, WORKER_SCOPE_TABLE_CONTRACT,
} from '../peer/findings-directive.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { WorkerFindingMeta } from '../session-host/worker-findings-types.js';

/** A fake KB — `mem_ingest` returns a sequential id like the backend. */
const makeKb = () => {
  let next = 900;
  return { callTool: vi.fn(async (name: string) => (name === 'mem_ingest' ? `Knowledge entry created: id=${++next}` : 'ok')) };
};

/** A report whose conclusion + sentinel live at the VERY END (the UAT shape). */
function longReport(headChars: number, tail: string): string {
  const head = 'I checked the folder e2e/src — no issues found there.\n'.repeat(40);
  return `${head.padEnd(headChars, ' ')}\n${tail}`;
}

/** The index row of ONE review worker. */
function reviewRow(over: Partial<WorkerFindingIndexEntry> = {}): WorkerFindingIndexEntry {
  return {
    kbId: 501, role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 1,
    verifier: false, chars: 2456, createdAt: '2026-12-02T00:00:00.000Z',
    declaredCount: 2, verifiedCount: 0, ...over,
  };
}

let ws = '';
beforeEach(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-p17-'));
  setWorkerFindingsKb(makeKb() as never);
});
afterEach(() => {
  try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* best effort */ }
});

describe('SA4E-445 PHẦN 17 (P0-1) — the stored report keeps its TAIL', () => {
  it('a cut report keeps the sentinel and announces the cut', () => {
    const report = longReport(20_000, 'backend/src/a.ts:1 — crash\nFINDINGS: 2');
    const capped = capFindingText(report);
    expect(capped).toContain('FINDINGS: 2');
    expect(capped).toContain('backend/src/a.ts:1 — crash');
    expect(capped).toMatch(/chars cut/);
  });

  it('the whole salvaged analysis of PHẦN 16 (12.000 chars) fits — no cut', () => {
    expect(MAX_FINDING_CHARS).toBeGreaterThanOrEqual(12_000);
    expect(capFindingText('x'.repeat(12_000))).not.toMatch(/chars cut/);
  });

  it('the DECLARED count survives a report longer than the old 8.000 cap', async () => {
    const meta: WorkerFindingMeta = {
      sessionId: 'tab-1', role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 1, verifier: false,
    };
    const report = longReport(12_000, 'backend/src/a.ts:1 — crash\nFINDINGS: 2');
    const entry = await ingestWorkerFindings(meta, ws, report);
    expect(entry).not.toBeNull();
    // The old code cut at 8.000 chars FROM THE HEAD ⇒ the sentinel (the last
    // line) was gone ⇒ declaredCount was undefined.
    expect(entry!.declaredCount).toBe(2);
    expect(declaredFindingsCount(report)).toBe(2);
  });

  it('the local copy of a long report keeps the conclusion', async () => {
    const meta: WorkerFindingMeta = {
      sessionId: 'tab-2', role: 'qa-agent', scope: 'qa-agent → e2e/src', round: 1, verifier: false,
    };
    const entry = await ingestWorkerFindings(meta, ws, longReport(12_000, 'FINDINGS: 3'));
    const local = fs.readFileSync(entry!.localPath!, 'utf8');
    expect(local).toContain('FINDINGS: 3');
  });
});

describe('SA4E-445 PHẦN 17 (P0-2) — the coordinator line comes from the INDEX', () => {
  const spec = { role: 'qa-agent', title: 'qa-agent → e2e/src', scope: 'e2e/src', task: 'review' };

  it('a scope that declared FINDINGS: 0 is NO FINDINGS — not a gap', () => {
    const row = reviewRow({ declaredCount: 0, chars: 40 });
    const round = {
      round: 1, specs: [spec],
      results: [{
        workerId: 'w1', role: 'qa-agent', title: spec.title, status: 'fulfilled' as const,
        output: 'I checked e2e/src — nothing found\nFINDINGS: 0',
      }],
    };
    const summary = buildRoundsSummary([round], 'DIRECTIVE', [row]);
    expect(summary).toContain('STATUS: NO FINDINGS');
    expect(summary).not.toContain('GAP (no findings returned');
  });

  it('a report longer than the 1.200-char snippet is judged by the index, not the snippet', () => {
    const row = reviewRow({ declaredCount: 2 });
    const round = {
      round: 1, specs: [spec],
      results: [{
        workerId: 'w1', role: 'qa-agent', title: spec.title, status: 'fulfilled' as const,
        output: longReport(2_000, 'backend/src/a.ts:1 — crash\nFINDINGS: 2'),
      }],
    };
    const summary = buildRoundsSummary([round], 'DIRECTIVE', [row]);
    expect(summary).toContain('declared:2');
    expect(summary).toContain('STATUS: UNVERIFIED');
    expect(summary).not.toContain('GAP (no findings returned');
  });
});

describe('SA4E-445 PHẦN 17 (P0-3) — a FAILED verifier is NOT a verification', () => {
  it('a verifier whose KB ingest failed leaves the scope UNVERIFIED', () => {
    const review = reviewRow();
    const failed = reviewRow({
      kbId: null, error: 'fetch failed', scope: `${review.scope} (verify)`, round: 2, verifier: true,
    });
    expect(scopeStatus(review, [review, failed])).toBe('UNVERIFIED');
  });

  it('a verifier without a structured verdict leaves the scope UNVERIFIED', () => {
    const review = reviewRow();
    const empty = reviewRow({
      kbId: 502, error: 'GAP — worker reply contains no structured finding',
      scope: `${review.scope} (verify)`, round: 2, verifier: true,
    });
    expect(scopeStatus(review, [review, empty])).toBe('UNVERIFIED');
  });

  it('a verifier that was stored cleanly still marks the scope VERIFIED', () => {
    const review = reviewRow();
    const verdict = reviewRow({
      kbId: 503, scope: `${review.scope} (verify)`, round: 2, verifier: true,
    });
    expect(scopeStatus(review, [review, verdict])).toBe('VERIFIED');
  });
});

describe('SA4E-445 PHẦN 17 (P1-4) — ONE instruction, ONE place', () => {
  it('the contract is short and does not repeat rule (8) of the directive', () => {
    expect(WORKER_SCOPE_TABLE_CONTRACT.length).toBeLessThanOrEqual(300);
    expect(WORKER_SCOPE_TABLE_CONTRACT).not.toContain('NEVER re-describe');
    expect(WORKER_SCOPE_TABLE_CONTRACT).not.toContain('gap candidate');
    // The rule itself still lives in the directive (pinned at ≤1200 chars).
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE.length).toBeLessThanOrEqual(1200);
    expect(WORKER_FINDINGS_VERIFY_DIRECTIVE).toContain('COPY the ROUND scope lines');
  });
});
