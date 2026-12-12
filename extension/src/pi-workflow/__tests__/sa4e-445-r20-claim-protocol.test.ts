/**
 * SA4E-445 — the r20 REGRESSION PROOF: the claim must be visible AND survive.
 *
 * THE MEASURED DEFECTS (the live r20 run — `documents/SA4E-445/scorecards/
 * e2e-preuat-qwen16k-r20.json`): G2 = 0 with `claimedScopes: 0` and G3 = 0.
 * THREE causes, all of them host-side (the model DID find the golden bug —
 * `submit_finding` ACCEPTED `WaitForText.ts:21`):
 *
 *   1. the HOST CHECK killed the whole report because of the MEMBER CHAIN
 *      `ability.session.browser` (a real access path — the one-dot split could
 *      not read it) ⇒ `[SYSTEM-CHECK UNVERIFIED — not found: …]`;
 *   2. the REPORT carried the claim in the worker's OWN labels
 *      (`**F-01** — path:21 — …`) while the protocol demands
 *      `FINDING: <file>:<line>` ⇒ the claim was invisible to the parser;
 *   3. the qa LENS invited "an unsurfaced failure" ⇒ the CLEAN scope
 *      `e2e/src/screenplay/tasks` collected 4 false positives (the real
 *      typings are `Promise<WebView>` / `Promise<InputBox | QuickOpenBox>` —
 *      NON-nullable).
 *
 * The proofs below are REVERT-PROOF: undoing a fix fails the test.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatCheck, verifyFinding } from '../peer/finding-verify.js';
import { WORKER_REPORT_FORMAT } from '../peer/worker-tool-guidance.js';
import { buildRoleGuidanceBlock } from '../peer/role-guidance.js';
import { protocolLinesFor } from '../peer/worker-report-protocol-lines.js';
import { parseConclusions } from '../peer/models/worker-conclusion.js';
import { appendVerifiedFinding } from '../peer/verified-findings-store.js';
import { ingestWorkerFindings } from '../peer/worker-findings-kb-ingest.js';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding.js';

/** The repo root — the cited files are REAL files. */
const REPO = path.resolve(__dirname, '../../../../');

/** The REAL r20 report of the qa worker (the F-01/F-02 head + the marker). */
const R20_REPORT = [
  'FINAL REPORT',
  '',
  '## QA-AGENT SCOPE REPORT — e2e/src/screenplay/interactions/',
  '',
  'Files verified (read with tool this session): WaitForText.ts (1–32), withWorkbench.ts (1–47), WaitUntilWorkbenchReady.ts (1–27).',
  '',
  '## FINDINGS',
  '',
  '**F-01** — e2e/src/screenplay/interactions/WaitForText.ts:21 — symptom: the initial `await actor.answer(question)` (line 21) and the in-loop `await actor.answer(question)` (line 27) are not bounded by the 30s POLL_TIMEOUT_MS; if the actor\'s ability blocks/hangs, WaitForText never times out — root cause: the deadline is only checked at the top of the loop (line 23) AFTER a new answer is polled, so the initial poll (line 21) runs with no deadline guard.',
  '',
  '**F-02** — e2e/src/screenplay/interactions/withWorkbench.ts:37-40 — symptom: `browserOf()` calls `BrowseTheWebWithWebdriverIO.as(actor)` then dereferences `ability.session.browser` with no guard; if the actor lacks the browsing ability (fresh actor / wrong assignment), `.session` is undefined and this throws an uncaught TypeError — root cause: no existence check on the ability before reaching into the protected `session` field.',
  '',
  'FINDINGS: 2',
  '[SYSTEM-CHECK UNVERIFIED — not found: ability.session.browser]',
].join('\n');

/** The host-verified record of the golden finding (as `submit_finding` stored it). */
const GOLDEN_RECORD: VerifiedFindingRecord = {
  file_path: 'e2e/src/screenplay/interactions/WaitForText.ts',
  start_line: 21, end_line: 21,
  quoted_code: 'let latest: string = await actor.answer(question);',
  severity: 'MEDIUM',
  symptom: 'the first actor.answer(question) runs before any deadline check',
  root_cause: 'the deadline guard only exists inside the retry loop',
  id: 'F-01', workerTabId: 'w1', role: 'qa-agent', scope: 'e2e/src/screenplay/interactions',
  round: 1, verifiedAt: '2026-12-11T17:46:45.059Z',
};

/** A temp workspace that holds ONE real file (`subject.ts`). */
function workspaceWith(lines: string[]): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r20-'));
  fs.writeFileSync(path.join(root, 'subject.ts'), lines.join('\n'));
  return root;
}

describe('SA4E-445 r20 — the member CHAIN no longer kills the report', () => {
  it('the REAL r20 report VERIFIES (the golden finding survives)', () => {
    const v = verifyFinding(R20_REPORT, REPO);
    expect(formatCheck(v)).toContain('VERIFIED');
    expect(v.verified).toBe(true);
  });

  it('an INVENTED chain still fails (the chain rule is not a loophole)', () => {
    const v = verifyFinding(
      'FINDING: e2e/src/screenplay/interactions/withWorkbench.ts:39 — the code reads `ability.session.fakeBrowser` here.',
      REPO,
    );
    expect(v.verified).toBe(false);
    expect(formatCheck(v)).toContain('not found: ability.session.fakeBrowser');
  });

  it('an INVENTED single-segment symbol still fails', () => {
    const root = workspaceWith(['export const alpha = 1;']);
    try {
      const v = verifyFinding('FINDING: `subject.ts:1` — the guard throws `FakeCustomError`.', root);
      expect(v.verified).toBe(false);
      expect(formatCheck(v)).toContain('not found: FakeCustomError');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('SA4E-445 r20 — the report format IS the protocol format', () => {
  it('the report format asks for the protocol line', () => {
    expect(WORKER_REPORT_FORMAT).toContain('FINDING: <file>:<line>');
  });

  it('the report format has NO contradictory "file:line — symptom" form', () => {
    expect(WORKER_REPORT_FORMAT).not.toContain('as "file:line — symptom — root cause"');
  });
});

describe('SA4E-445 r20 — the qa lens stops the false positives', () => {
  const lens = buildRoleGuidanceBlock('qa-agent', { toolPolicyFollows: true });

  it('no longer invites the "unsurfaced failure" claims', () => {
    expect(lens).not.toContain('an unsurfaced failure');
  });

  it('states the null-guard bar (the DECLARED TYPE must admit null/undefined)', () => {
    expect(lens).toContain('A null-guard defect needs the declared TYPE that admits null/undefined');
  });

  it('states the GUARD-path rule in general terms (an await that can block past its deadline)', () => {
    expect(lens).toContain('an await that can block past its deadline');
  });

  it('keeps the PINNED Vòng 2.5 phrases', () => {
    expect(lens).toContain('GUARD paths');
    expect(lens).toContain('timeout/deadline');
    expect(lens).toContain('the exact trigger');
    expect(lens).toContain('the observable wrong behaviour');
    expect(lens).toContain('report FINDINGS: 0');
  });
});

describe('SA4E-445 r20 — the host protocol lines carry the claim', () => {
  it('adds the protocol line of a finding the worker did not restate', () => {
    const block = protocolLinesFor(R20_REPORT, [GOLDEN_RECORD]);
    expect(block).toContain('FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21-21');
    const conclusions = parseConclusions(block);
    expect(conclusions.some((c) => c.kind === 'FINDING' && c.line === 21)).toBe(true);
  });

  it('does NOT duplicate a finding the report already states as a protocol line', () => {
    const compliant = 'FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21 — the first poll is unbounded.\n\nFINDINGS: 1';
    expect(protocolLinesFor(compliant, [GOLDEN_RECORD])).toBe('');
  });

  it('does NOT add protocol lines to a REFUTED report', () => {
    const refuted = '**F-01** — e2e/src/screenplay/interactions/WaitForText.ts:21 — REFUTED — the guard holds.\n\nFINDINGS: 0';
    expect(protocolLinesFor(refuted, [GOLDEN_RECORD])).toBe('');
  });

  it('the stored findings carry the protocol lines of the host-verified record', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r20-store-'));
    try {
      appendVerifiedFinding('tab-1', root, GOLDEN_RECORD);
      const found = protocolLinesFor(R20_REPORT, [GOLDEN_RECORD]);
      expect(found).toContain('[HOST-VERIFIED FINDINGS');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('the INGEST PATH writes the protocol line into the stored report', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r20-ingest-'));
    try {
      // The worker submitted the finding through `submit_finding` FIRST — the
      // host verified it against the real source and stored it.
      appendVerifiedFinding('tab-1', root, GOLDEN_RECORD);
      // THEN the worker returned its prose report (the r20 shape — its own
      // labels, no protocol line).
      const entry = await ingestWorkerFindings({
        sessionId: 'tab-1', role: 'qa-agent', scope: 'qa-agent → e2e/src/screenplay/interactions',
        round: 1, verifier: false, workerTabId: 'w1',
      }, root, R20_REPORT);
      expect(entry).not.toBeNull();
      const stored = fs.readFileSync(entry!.localPath!, 'utf8');
      expect(stored).toContain('FINDING: e2e/src/screenplay/interactions/WaitForText.ts:21-21');
      // The ONE conclusion parser MUST see the claim in the stored text.
      expect(parseConclusions(stored).some((c) => c.kind === 'FINDING' && c.line === 21)).toBe(true);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('the INGEST path does NOT add the protocol line of ANOTHER worker', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-r20-other-'));
    try {
      appendVerifiedFinding('tab-1', root, { ...GOLDEN_RECORD, id: 'F-99', workerTabId: 'w-other' });
      const entry = await ingestWorkerFindings({
        sessionId: 'tab-1', role: 'qa-agent', scope: 'qa-agent → e2e/src/screenplay/tasks',
        round: 1, verifier: false, workerTabId: 'w1',
      }, root, '**F-01** — e2e/src/screenplay/tasks/Other.ts:3 — symptom — root cause\n\nFINDINGS: 1');
      const stored = fs.readFileSync(entry!.localPath!, 'utf8');
      expect(stored).not.toContain('F-99');
      expect(stored).not.toContain('[HOST-VERIFIED FINDINGS');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
