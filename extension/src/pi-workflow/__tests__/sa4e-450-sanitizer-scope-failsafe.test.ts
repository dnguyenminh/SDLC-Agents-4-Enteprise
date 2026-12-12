/**
 * SA4E-450 (TA review) — the SCOPE fail-safe.
 *
 * THE THREE DEFECTS the TA review measured (the first proof was green and
 * still shipped broken reports):
 *
 *   F1 — a verdict HEADING that carries its OWN citation was never verified:
 *        the scope pass dropped the heading line from the first block ⇒ the
 *        heading's own claim (a real file, a wrong range) stayed CONFIRMED;
 *   F2 — a BLANK LINE inside a fenced code block cut the evidence in two ⇒
 *        the broken fence fell back to the inline anchor of the prose ⇒ the
 *        fabricated code escaped (an unclosed fence escaped the same way);
 *   F3 — the unbacked-claim rule blamed EVERY claim whose file holds no
 *        quote ⇒ a REAL finding that merely MENTIONS a second real file (in
 *        its prose or in a `**Source:**` line) was downgraded — a legitimate
 *        finding was labelled as fabricated.
 *
 * THE FAIL-SAFE (a legitimate finding is NEVER downgraded) is pinned by the
 * controls of every test below.
 */
import { describe, it, expect } from 'vitest';
import { checkLineContent } from '../peer/finding-line-content.js';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { F01, PEGA_SIM, REPO } from './helpers/sa4e-450-fixtures.js';
import { PROSE_SCOPE } from './helpers/sa4e-450-real-fixtures.js';
import {
  F01_BLANK_IN_FENCE, F01_UNCLOSED_FENCE, HEADING_MISSING_FILE, HEADING_WRONG_RANGE,
  INCIDENTAL_PROSE, INCIDENTAL_SOURCE, SUBJECT_SOURCE_MIRROR,
} from './helpers/sa4e-450-ta-fixtures.js';
import { headingIndex, notesOf, NOTE } from './helpers/sa4e-450-report-helpers.js';

/** The drift reason that names the FENCED code (the evidence of the block). */
const FENCED_QUOTE = 'const tokens = this.tokenize(expression)';

/** The drift reason that names the INLINE anchor of the prose (the old bug). */
const INLINE_ANCHOR = 'PegaRuleSimulator.evaluateExpression';

describe('SA4E-450 (TA) — a heading keeps its OWN claim', () => {
  it('(AC-450-8) a heading with its own citation is verified as its own claim', () => {
    const r = sanitizeReport(HEADING_WRONG_RANGE, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    const heading = r.text.split('\n')[headingIndex(r.text)]!;
    expect(heading).not.toContain('[CONFIRMED]');
    expect(heading).toContain('UNVERIFIED');
    expect(heading).toContain(NOTE);
    // the BODY of the finding is still fine (its own citation is correct)
    expect(r.text).toContain(`${PEGA_SIM}:84-87`);
  });

  it('(AC-450-8) the CONTROL: a heading whose file does NOT exist still fails', () => {
    const r = sanitizeReport(HEADING_MISSING_FILE, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text).not.toContain('[CONFIRMED]');
  });

  it('(AC-450-8) the CONTROL: a heading WITHOUT a citation + pure prose never fails', () => {
    const r = sanitizeReport(PROSE_SCOPE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).not.toContain('[CONFIRMED]'); // SA4E-451: NO anchor in the gate window ⇒ only the verdict is demoted
    expect(r.text).toContain('[UNVERIFIED]');
    expect(r.text).not.toContain('no file:symbol citation');
    expect(notesOf(r.text)).toEqual([]);
    expect(r.text).not.toMatch(/fabricat/i);
  });
});

describe('SA4E-450 (TA) — the blocks are FENCE-AWARE', () => {
  it('(AC-450-1b) a blank line INSIDE the fence never cuts the evidence in two', () => {
    const v = checkLineContent(F01_BLANK_IN_FENCE, REPO);
    expect(v.some((c) => !c.found && c.reason?.includes(FENCED_QUOTE))).toBe(true);
    expect(v.some((c) => !c.found && c.reason?.includes(INLINE_ANCHOR))).toBe(false);
    // the blank line does NOT split the finding: ONE block ⇒ ONE verdict
    expect(v.length).toBe(1);
  });

  it('(AC-450-1b) an UNCLOSED fence at EOF is evidence too', () => {
    const v = checkLineContent(F01_UNCLOSED_FENCE, REPO);
    expect(v.some((c) => !c.found && c.reason?.includes(FENCED_QUOTE))).toBe(true);
    expect(v.some((c) => !c.found && c.reason?.includes(INLINE_ANCHOR))).toBe(false);
    expect(v.length).toBe(1);
  });

  it('(AC-450-1b) the CONTROL: the same fence without a blank line', () => {
    const v = checkLineContent(F01, REPO);
    expect(v.some((c) => !c.found && c.reason?.includes(FENCED_QUOTE))).toBe(true);
    expect(v.some((c) => !c.found && c.reason?.includes(INLINE_ANCHOR))).toBe(false);
    expect(v.length).toBe(1);
  });
});

describe('SA4E-450 (TA) — the unbacked rule is SUBJECT-aware', () => {
  it('(AC-450-7h) an incidental mention of a second real file never blames a REAL finding', () => {
    for (const text of [INCIDENTAL_PROSE, INCIDENTAL_SOURCE]) {
      expect(checkLineContent(text, REPO)).toEqual([]);
      const r = sanitizeReport(text, REPO);
      expect(r.downgraded).toBe(0);
      expect(notesOf(r.text)).toEqual([]);
      expect(r.text).toContain('[CONFIRMED]');
    }
  });

  it('(AC-450-7h) the MIRROR of the escape stays RED (the subject must be backed)', () => {
    const v = checkLineContent(SUBJECT_SOURCE_MIRROR, REPO);
    expect(v.some((c) => !c.found && c.ref.includes('ExprNodeEvaluator.ts'))).toBe(true);
    const r = sanitizeReport(SUBJECT_SOURCE_MIRROR, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text.split('\n')[headingIndex(r.text)]).not.toContain('[CONFIRMED]');
  });
});
