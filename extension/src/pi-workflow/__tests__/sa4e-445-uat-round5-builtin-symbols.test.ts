/**
 * SA4E-445 round 5 — a JS/TS runtime built-in is NOT a workspace symbol.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r2`, tab `cf1140d9`, kb `#654276`):
 * the worker report cited `e2e/src/screenplay/interactions/withWorkbench.ts:37`
 * and described the symptom as "an uncaught `TypeError` at `getWorkbench()`".
 * Every file, line and symbol was REAL, but `TypeError` matches the
 * PascalCase rule of `looksLikeCodeSymbol` and exists nowhere in the
 * repository ⇒ the host reported
 * `[SYSTEM-CHECK UNVERIFIED — not found: TypeError]` and DROPPED a real
 * finding (the live G4 row of the `interactions` scope).
 *
 * The fix: the runtime built-ins (the error classes + the globals) are part of
 * the LANGUAGE, not of the workspace ⇒ they can never be "not found" there.
 * The check stays strict for a workspace symbol: an invented `FakeCustomError`
 * is still extracted and still fails.
 */
import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { extractCitations } from '../peer/finding-citations.js';
import { verifyFinding, formatCheck } from '../peer/finding-verify.js';

/** The repo root — the cited files are REAL files. */
const REPO = path.resolve(__dirname, '../../../../');

/** The REAL report of the live worker tab `cf1140d9` (verbatim). */
const LIVE_REPORT = [
  'Reviewing `e2e/src/screenplay/interactions/` for vacuous assertions, missing edge cases, and guard-path defects. I read all three scope files.',
  '',
  'Analysis:',
  '- **WaitForText.ts**: The poll loop at lines 22–28 has an off-by-one on the deadline check. The initial answer (line 21) is captured BEFORE the deadline is enforced, and the deadline check (line 23) runs only AFTER a failed acceptance check. Critically, if the very first `answer()` at line 21 throws (e.g., the question cannot be answered), the throw propagates without ever hitting the `timeoutMessage` — the timeout path is only ever reached in the loop body, never for the initial answer.',
  '- **WaitUntilWorkbenchReady.ts** (lines 15–27): delegates to `browser.waitUntil` with a 30s timeout — this is a bounded guard, acceptable. No defect.',
  '- **withWorkbench.ts** (lines 37–47): `browserOf` at line 37–40 casts the ability to `AbilityExposingSession` and reads `.session.browser`. If the browsing ability is not set on the actor, this cast yields `undefined`, and line 46 (`getWorkbench()`) would throw an uncaught `TypeError` with no guard or meaningful message.',
  '',
  'FINDINGS: 2 — `e2e/src/screenplay/interactions/WaitForText.ts:23` — a throw from the initial `answer()` (line 21) or any non-timeout failure is never routed through `timeoutMessage`, surfacing as an uncontextualized exception; root cause: the deadline check only executes inside the loop body, never guarding the first answer or the post-loop `assert` (lines 29–31). `e2e/src/screenplay/interactions/withWorkbench.ts:37` — `browserOf` casts the actor ability to `AbilityExposingSession` with no null/undefined guard, so an actor lacking the browsing ability produces an uncaught `TypeError` at `getWorkbench()` (line 46); root cause: no guard on the unresolved-ability path.',
].join('\n');

/** A report that invents a symbol that is NOT a runtime built-in. */
const FABRICATED = [
  'FINDING F-01: `e2e/src/screenplay/interactions/withWorkbench.ts:37` — the guard is missing: `FakeCustomError` is thrown when the ability is unresolved.',
].join('\n');

describe('round 5 — the runtime built-ins are not workspace symbols', () => {
  it('the LIVE report does not cite `TypeError` as a symbol', () => {
    const { symbols } = extractCitations(LIVE_REPORT);
    expect(symbols).not.toContain('TypeError');
    expect(symbols).toContain('AbilityExposingSession');
    expect(symbols).toContain('getWorkbench');
  });

  it('the LIVE report is VERIFIED (the real finding is not dropped)', () => {
    const v = verifyFinding(LIVE_REPORT, REPO);
    expect(v.verified).toBe(true);
    expect(formatCheck(v)).toContain('VERIFIED');
  });

  it('an INVENTED symbol still fails (the strict check stays)', () => {
    const { symbols } = extractCitations(FABRICATED);
    expect(symbols).toContain('FakeCustomError');
    const v = verifyFinding(FABRICATED, REPO);
    expect(v.verified).toBe(false);
    expect(formatCheck(v)).toContain('not found: FakeCustomError');
  });
});
