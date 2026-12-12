/**
 * SA4E-445 live `9b9af7b5` (P1) — REPLAY of the FALSE `fabricated` verdict.
 *
 * THE MEASURED DEFECT: the worker pasted the cited lines into a FENCED block
 * (`23: for (const input of inputs) { … }`) and added an illustrative example
 * in prose (`(e.g. \`#a + #b + #a\`)`). The anchor scanner only read INLINE
 * backticks ⇒ the ONLY anchor was the prose example ⇒ the code looked
 * fabricated ⇒ `applyVerifyFields` overwrote `verifiedCount: 2` with
 * `verified: false` + a GAP ⇒ the TWO REAL findings were dropped.
 *
 * THE FIX (2 layers):
 *   1. the anchors: an inline backtick that only illustrates is not evidence,
 *      and the REAL code of a fenced block IS evidence;
 *   2. the index row: the host-verified count wins over a soft LINE failure.
 */
import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { verifyFinding } from '../peer/finding-verify.js';
import { applyVerifyFields } from '../peer/worker-findings-kb-index-entry.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { FindingVerification } from '../peer/finding-verify-types.js';

/** The repo root — the fixture is a REAL file. */
const REPO = path.resolve(__dirname, '../../../../');
/** The cited file of the live finding (92 lines). */
const FILE = 'backend/src/modules/pega/semantic/analyzer-declare.ts';

/** The live report (one block: the cite + the fenced code + the prose). */
const REPLAY = [
  `FINDING F-01: \`${FILE}:23-26\` — the loop pushes one data-flow entry per input.`,
  '```ts',
  '23:     for (const input of inputs) {',
  '24:       dataFlow.push({ input, transform: expression, output: targetProp || name });',
  '25:     }',
  "26:     dataFlow.push({ input: inputs.join(', ') || 'unknown', transform: expression, output: targetProp || name });",
  '```',
  'The refs are joined (e.g. `#a + #b + #a`).',
].join('\n');

/** A report that quotes code that exists NOWHERE (the strict check stays). */
const FABRICATED = [
  `FINDING F-02: \`${FILE}:23\` — the helper is broken: \`const nonexistentFake = fooBarBaz()\`.`,
].join('\n');

/** An index row with the host-verified count of the live run. */
function entryOf(verifiedCount: number): WorkerFindingIndexEntry {
  return {
    kbId: 653498, role: 'dev-agent', scope: 'dev-agent → backend', round: 1,
    verifier: false, chars: 120, createdAt: '2026-12-05T13:00:00.000Z',
    verifiedCount, taskKbId: null,
  };
}

/** A verdict whose ONLY failure is a LINE check (the soft drift check). */
function lineOnlyFailure(): FindingVerification {
  return {
    verified: false,
    checks: [{ kind: 'line', ref: `${FILE}:23`, found: false, reason: 'quoted code `#a + #b + #a` does not exist anywhere in this file' }],
  };
}

describe('bug 4 — the anchors of a report (the live replay)', () => {
  it('the replayed report is VERIFIED (the fenced code is the evidence)', () => {
    expect(verifyFinding(REPLAY, REPO).verified).toBe(true);
  });

  it('a fabricated inline quote stays UNVERIFIED (the strict check stays)', () => {
    expect(verifyFinding(FABRICATED, REPO).verified).toBe(false);
  });
});

describe('bug 4 — the index row keeps the host-verified findings', () => {
  it('a LINE-only failure keeps verified: true (the host verified 2 findings)', () => {
    const entry = entryOf(2);
    applyVerifyFields(entry, lineOnlyFailure());
    expect(entry.verified).toBe(true);
    expect(entry.systemCheck).toBeUndefined();
  });

  it('a missing FILE still fails the row (the hard checks win)', () => {
    const entry = entryOf(2);
    const verify: FindingVerification = { verified: false, checks: [{ kind: 'file', ref: 'ghost.ts', found: false }] };
    applyVerifyFields(entry, verify);
    expect(entry.verified).toBe(false);
  });

  it('a row WITHOUT a host-verified finding is not rescued', () => {
    const entry = entryOf(0);
    applyVerifyFields(entry, lineOnlyFailure());
    expect(entry.verified).toBe(false);
  });
});
