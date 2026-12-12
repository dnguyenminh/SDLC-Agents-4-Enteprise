/**
 * SA4E-451 — the UNANCHORED VERDICT rule (the I2 / c1 defect class).
 *
 * THE DEFECT (the live r17 report): a verdict tag `[CONFIRMED]` that carries NO
 * citation anchor in the gate's window (the line + the next 2 lines) is a claim
 * the report cannot back. Every deterministic pass of the sanitizer checks the
 * CONTENT of a claim — NONE of them checks the PRESENCE of the anchor ⇒ the
 * tag survived and the frozen I2 gate (c1) charged the DELIVERED report.
 *
 * THE RULE: the tag is DEMOTED to `[UNVERIFIED]` — never deleted, never
 * labelled "fabricated" and never counted as a downgrade (the finding may be
 * perfectly real — only its VERDICT is unbacked).
 *
 * THE MEASUREMENT IS END-TO-END: every case goes through the REAL sanitizer
 * (`sanitizeReport`) and the FROZEN gate (`checkHallucinations`) is the ORACLE
 * — the rule is proven against the very invariant it must satisfy.
 *
 * THE FAIL-SAFE (a legitimate finding is NEVER demoted): the 22 citation forms
 * the gate accepts keep their tag, and the 21 green controls of SA4E-450 stay
 * byte-identical (only the PROSE_SCOPE control changes — it is the RED row).
 */
import { describe, expect, it } from 'vitest';
import { checkHallucinations } from '../../../../scripts/scorecard/invariants.mjs';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { PEGA_SIM, REPO, r15Report } from './helpers/sa4e-450-fixtures.js';
import {
  ABSENCE, MIXED_SCOPE, PROSE_SCOPE, REAL_FENCED, REAL_MARKED, REAL_REGEX, REAL_URL,
} from './helpers/sa4e-450-real-fixtures.js';
import {
  F01_BLANK_IN_FENCE, F01_UNCLOSED_FENCE, HEADING_MISSING_FILE, HEADING_WRONG_RANGE,
  INCIDENTAL_PROSE, INCIDENTAL_SOURCE, SUBJECT_SOURCE_MIRROR,
} from './helpers/sa4e-450-ta-fixtures.js';
import {
  ALL_REFERENCE, CLAIM_AND_NOTE, ESCAPE_CLAIM, NOTE_REAL_QUOTE, REF_AFTER_CLAIM,
  REF_BEFORE_CLAIM, TWO_REAL_CLAIMS,
} from './helpers/sa4e-450-claim-fixtures.js';
import { headingIndex, notesOf } from './helpers/sa4e-450-report-helpers.js';
import {
  CITATION_FORMS, PAREN_ANCHOR_REPORT, R17_LOWERCASE_TAG, R17_REPORT,
} from './helpers/sa4e-451-r17-fixture.js';

/**
 * The 21 GREEN controls of the sanitizer — [fixture, the measured `downgraded`].
 *
 * THE MEASURED VALUES (TA REVIEW v3 §5.1) are pinned here: the new rule must
 * NOT move the counter of ANY existing pass (a silent change of the counter
 * would change the "fabricated citation(s)" header of the report).
 */
const GREEN_CONTROLS: Array<[string, number]> = [
  [MIXED_SCOPE, 2],
  [r15Report(), 5],
  [REAL_FENCED, 0],
  [REAL_MARKED, 0],
  [REAL_URL, 0],
  [REAL_REGEX, 0],
  [ABSENCE, 0],
  [INCIDENTAL_PROSE, 0],
  [INCIDENTAL_SOURCE, 0],
  [HEADING_WRONG_RANGE, 2],
  [HEADING_MISSING_FILE, 2],
  [SUBJECT_SOURCE_MIRROR, 2],
  [F01_BLANK_IN_FENCE, 0],
  [F01_UNCLOSED_FENCE, 0],
  [ESCAPE_CLAIM, 2],
  [REF_AFTER_CLAIM, 0],
  [REF_BEFORE_CLAIM, 0],
  [TWO_REAL_CLAIMS, 0],
  [ALL_REFERENCE, 2],
  [NOTE_REAL_QUOTE, 0],
  [CLAIM_AND_NOTE, 0],
];

describe('SA4E-451 — the UNANCHORED verdict rule', () => {
  it('(AC-451-11) an UNANCHORED verdict tag is demoted to [UNVERIFIED]', () => {
    const r = sanitizeReport(R17_REPORT, REPO);
    expect(r.text).not.toContain('[CONFIRMED]');
    expect(r.text).toContain('[UNVERIFIED]');
    expect(r.downgraded).toBe(0); // the counter does NOT move
    expect(notesOf(r.text)).toEqual([]); // NO in-band note
    expect(r.text).not.toMatch(/fabricat/i); // NO "fabricated" label
    expect(r.text).toContain('#656769'); // the finding itself is NEVER deleted
    // the marker is CASE-INSENSITIVE (the frozen gate uses /\[CONFIRMED\]/i)
    const lower = sanitizeReport(R17_LOWERCASE_TAG, REPO);
    expect(lower.text).not.toMatch(/\[confirmed\]/i);
    expect(lower.text).toContain('[UNVERIFIED]');
    expect(lower.downgraded).toBe(0);
  });

  it('(AC-451-12) a line the frozen gate accepts is NEVER demoted', () => {
    // 1) the PAREN anchor — the gate accepts it, the old `citesOf` did NOT
    const r = sanitizeReport(PAREN_ANCHOR_REPORT, REPO);
    expect(r.text).toContain('[CONFIRMED]');
    expect(checkHallucinations(r.text, REPO).count).toBe(0);
    // 2) the 22-form table — every form the gate accepts keeps its tag
    for (const form of CITATION_FORMS) {
      const out = sanitizeReport(`## ✅ [CONFIRMED] FINDINGS\n- Source: ${form}\n`, REPO);
      expect(out.text).toContain('[CONFIRMED]');
      expect(out.downgraded).toBe(0);
    }
  });

  it('(AC-451-13) every green control is byte-identical and the pass is idempotent', () => {
    for (const [text, downgraded] of GREEN_CONTROLS) {
      const r = sanitizeReport(text, REPO);
      // the counter of the EXISTING passes is untouched
      expect(r.downgraded).toBe(downgraded);
      // the new rule did NOT intervene — the bare `[UNVERIFIED]` token is ITS
      // own rendering (the existing passes write `UNVERIFIED (system-check …)`)
      expect(r.text).not.toContain('[UNVERIFIED]');
      // a control the existing passes keep green keeps its verdict tag
      if (downgraded === 0 && /\[CONFIRMED\]/i.test(text)) expect(r.text).toContain('[CONFIRMED]');
      // a control nobody downgrades is byte-identical to its input
      if (downgraded === 0) expect(r.text).toBe(text);
    }
    // the pass is IDEMPOTENT
    const once = sanitizeReport(R17_REPORT, REPO).text;
    expect(sanitizeReport(once, REPO).text).toBe(once);
  });

  it('(AC-451-14) the verdict heading stays discoverable after the demotion', () => {
    const r = sanitizeReport(R17_REPORT, REPO);
    const i = headingIndex(r.text);
    expect(i).toBeGreaterThanOrEqual(0); // a REMOVE would give -1
    expect(r.text.split('\n')[i]).toContain('[UNVERIFIED]');
    expect(r.text.split('\n')[i]).toContain('FINDINGS'); // the title survives
  });

  it('(AC-451-15) the existing passes keep their behaviour (the rule never pre-empts them)', () => {
    const r = sanitizeReport(MIXED_SCOPE, REPO);
    expect(r.downgraded).toBe(2); // the scope pass still downgrades
    expect(notesOf(r.text).some((l) => l.includes(`${PEGA_SIM}:84-87`))).toBe(true); // the note survives
  });

  it('(AC-451-16) the frozen I2 gate is clean on the sanitized report', () => {
    expect(checkHallucinations(sanitizeReport(R17_REPORT, REPO).text, REPO).count).toBe(0);
    expect(checkHallucinations(sanitizeReport(PROSE_SCOPE, REPO).text, REPO).count).toBe(0);
  });

  it('(AC-451-17) the demotion is NOT counted as a downgrade and writes NO label', () => {
    const r = sanitizeReport(R17_REPORT, REPO);
    expect(r.downgraded).toBe(0);
    expect(notesOf(r.text)).toEqual([]); // the canonical in-band note
    expect(r.text).not.toContain('[SYSTEM-CHECK:'); // the "fabricated" header
    expect(r.text).not.toMatch(/fabricat/i);
  });
});
