/**
 * SA4E-450 — the SANITIZER DRIFT FAIL-SAFE.
 *
 * THE LIVE DEFECT (r15, 2026-12-09): the coordinator shipped FOUR fabricated
 * findings (F-01..F-04) under ONE `### ✅ [CONFIRMED]` heading. Three holes
 * let them through:
 *
 *   S1 — the worker pasted the cited lines into a FENCED block and mentioned a
 *        REAL symbol in the prose (`evaluateExpression`). The old scanner read
 *        the union of both anchors ⇒ the prose cancelled the verdict of the
 *        pasted code ⇒ a fabricated quote looked supported;
 *   S2 — the ABSENCE wording ("thiếu null guard") switched the whole check off;
 *   S3 — only the FIRST block of the verdict heading was verified ⇒ F-02..F-04
 *        were never checked at all (and PURE PROSE under the heading must never
 *        be failed with "no file:symbol citation");
 *   S4 — the shared `[CONFIRMED]` heading survived ⇒ the whole scope shipped
 *        as verified.
 *
 * THE FAIL-SAFE: the FENCED code is the evidence and is judged on its own;
 * every block of a verdict scope is verified; a failing block is labelled
 * IN-BAND (never deleted) and its verdict ancestors are downgraded.
 */
import { describe, it, expect } from 'vitest';
import { checkLineContent } from '../peer/finding-line-content.js';
import { sanitizeReport } from '../peer/report-sanitize.js';
import { checkHallucinations } from '../../../../scripts/scorecard/invariants.mjs';
import { F01, F02, F03, F04, PEGA_SIM, REPO, r15Report } from './helpers/sa4e-450-fixtures.js';
import {
  ABSENCE, MIXED_SCOPE, PROSE_SCOPE, REAL_FENCED, REAL_MARKED, REAL_REGEX, REAL_URL,
} from './helpers/sa4e-450-real-fixtures.js';
import {
  ALL_REFERENCE, CLAIM_AND_NOTE, ESCAPE_CLAIM, NOTE_REAL_QUOTE, REF_AFTER_CLAIM,
  REF_BEFORE_CLAIM, TWO_REAL_CLAIMS,
} from './helpers/sa4e-450-claim-fixtures.js';
import { headingIndex, notesOf, NOTE } from './helpers/sa4e-450-report-helpers.js';

describe('SA4E-450 — the sanitizer drift fail-safe', () => {
  it('(AC-450-1) the fenced code is judged alone: an inline anchor cannot cancel the drift', () => {
    const v = checkLineContent(F01, REPO);
    expect(v.length).toBe(1);
    expect(v[0]!.found).toBe(false);
    expect(v[0]!.ref).toContain('PegaRuleSimulator.ts:84-87');
    expect(v[0]!.reason).toContain('does not exist anywhere');
  });

  it('(AC-450-2) the absence wording no longer suppresses a fenced drift', () => {
    expect(checkLineContent(F02, REPO).some((c) => !c.found && c.ref.includes('ExprNodeEvaluator.ts:101-106'))).toBe(true);
    expect(checkLineContent(F04, REPO).some((c) => !c.found && c.ref.includes('analyzer-activity.ts:89-95'))).toBe(true);
    // an absence claim WITHOUT fenced code stays skipped (never a verdict)
    expect(checkLineContent(ABSENCE, REPO)).toEqual([]);
  });

  it('(AC-450-3) every block of the confirmed scope is verified and labelled', () => {
    const report = r15Report();
    const r = sanitizeReport(report, REPO);
    const l = r.text.split('\n');
    expect(r.downgraded).toBeGreaterThan(0);
    expect(l[headingIndex(r.text)]).not.toContain('[CONFIRMED]');
    // the FOUR fabricated findings are marked IN-BAND (F-01/F-03 share a ref)
    const notes = notesOf(r.text);
    expect(notes.length).toBeGreaterThanOrEqual(4);
    expect(notes.some((x) => x.includes(`${PEGA_SIM}:84-87`))).toBe(true);
    expect(notes.some((x) => x.includes('ExprNodeEvaluator.ts:101-106'))).toBe(true);
    expect(notes.some((x) => x.includes('analyzer-activity.ts:89-95'))).toBe(true);
    // the untouched sections stay byte-identical
    const before = report.split('\n');
    expect(l.find((x) => x.includes('[REFUTED]'))).toBe(before.find((x) => x.includes('[REFUTED]')));
    expect(l.find((x) => x.includes('GAPS'))).toBe(before.find((x) => x.includes('GAPS')));
  });

  it('(AC-450-3) a drift in a sub-block downgrades the shared heading, never a sibling', () => {
    const mixed = sanitizeReport(MIXED_SCOPE, REPO);
    const ml = mixed.text.split('\n');
    expect(ml[0]).not.toContain('[CONFIRMED]');
    expect(ml.find((x) => x.includes('database.ts:1-5'))).not.toContain(NOTE);
    expect(notesOf(mixed.text).some((x) => x.includes(`${PEGA_SIM}:84-87`))).toBe(true);
  });

  it('(AC-450-3) pure prose under a confirmed heading is never failed', () => {
    const r = sanitizeReport(PROSE_SCOPE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).not.toContain('no file:symbol citation');
    expect(r.text).not.toContain('[CONFIRMED]'); // SA4E-451: NO anchor in the gate window ⇒ only the verdict is demoted
    expect(r.text).toContain('[UNVERIFIED]');
    expect(notesOf(r.text)).toEqual([]);
    expect(r.text).not.toMatch(/fabricat/i);
  });

  it('(AC-450-4) the sanitizer is idempotent (a second run changes nothing)', () => {
    const r1 = sanitizeReport(r15Report(), REPO);
    const r2 = sanitizeReport(r1.text, REPO);
    expect(r2.text).toBe(r1.text);
    // the canonical missing-file note is idempotent too (it is never doubled)
    const m1 = sanitizeReport('[CONFIRMED] see backend/src/ghost.ts:10-20', REPO);
    const m2 = sanitizeReport(m1.text, REPO);
    expect(m2.text).toBe(m1.text);
  });

  it('(AC-450-5) a REAL finding is never downgraded', () => {
    const r = sanitizeReport(REAL_FENCED, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
    // the worker's own `// L86` marker is NOT part of the quote
    const m = sanitizeReport(REAL_MARKED, REPO);
    expect(m.downgraded).toBe(0);
    expect(m.text).toContain('[CONFIRMED]');
    const u = sanitizeReport(REAL_URL, REPO);
    expect(u.downgraded).toBe(0);
    expect(u.text).toContain('[CONFIRMED]');
    // a quote whose regex holds a character class (`[\\/\\]`) is REAL too
    const x = sanitizeReport(REAL_REGEX, REPO);
    expect(x.downgraded).toBe(0);
    expect(x.text).toContain('[CONFIRMED]');
    expect(sanitizeReport(ABSENCE, REPO).downgraded).toBe(0);
  });

  it('(AC-450-6) a real citation that shares the scope is never labelled', () => {
    const report = r15Report();
    const lines = report.split('\n');
    lines.splice(19, 0, '- **Ghi chú:** `extension/src/config/backend-url.ts:11`');
    const r = sanitizeReport(lines.join('\n'), REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text.split('\n')[headingIndex(r.text)]).not.toContain('[CONFIRMED]');
    // the inserted REAL citation is not drift-failed ...
    const v = checkLineContent(`${F01}\n- **Ghi chú:** \`extension/src/config/backend-url.ts:11\``, REPO);
    expect(v.some((c) => !c.found && c.ref.includes('backend-url.ts'))).toBe(false);
    // ... and it is never labelled
    const notes = notesOf(r.text);
    expect(notes.length).toBeGreaterThanOrEqual(4);
    expect(notes.every((x) => !x.includes('backend-url.ts'))).toBe(true);
    // the I2 invariant (no hallucinated CONFIRMED citation) is clean
    expect(checkHallucinations(r.text, REPO).count).toBe(0);
  });

  it('(AC-450-1) F-03 is verified too (it repeats the F-01 quote)', () => {
    expect(checkLineContent(F03, REPO).some((c) => !c.found && c.ref.includes('PegaRuleSimulator.ts:84-87'))).toBe(true);
  });

  it('(AC-450-7) the escape is closed: a claim that owns no anchor is never skipped in silence', () => {
    const v = checkLineContent(ESCAPE_CLAIM, REPO);
    expect(v.length).toBeGreaterThan(0);
    expect(v.some((c) => !c.found && c.ref.includes('ExprNodeEvaluator.ts'))).toBe(true);
    const r = sanitizeReport(ESCAPE_CLAIM, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text.split('\n')[headingIndex(r.text)]).not.toContain('[CONFIRMED]');
    // the in-band label lands on the citation line of the SECOND claim
    const note = r.text.split('\n').find((l) => l.includes(NOTE));
    expect(note).toContain('File/line');
    expect(note).toContain('ExprNodeEvaluator.ts');
  });

  it('(AC-450-7b) a reference citation is never blamed (no false downgrade)', () => {
    expect(checkLineContent(REF_AFTER_CLAIM, REPO)).toEqual([]);
    const r = sanitizeReport(REF_AFTER_CLAIM, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
    expect(notesOf(r.text).some((l) => l.includes('Ghi chú'))).toBe(false);
  });

  it('(AC-450-7c) two claims with two real quotes are never downgraded', () => {
    expect(checkLineContent(TWO_REAL_CLAIMS, REPO)).toEqual([]);
    const r = sanitizeReport(TWO_REAL_CLAIMS, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
  });

  it('(AC-450-7d) a reference never steals the anchor of the claim it follows', () => {
    expect(checkLineContent(REF_BEFORE_CLAIM, REPO)).toEqual([]);
    const r = sanitizeReport(REF_BEFORE_CLAIM, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
  });

  it('(AC-450-7e) the escape is closed: a block whose citations are all notes is never skipped', () => {
    expect(checkLineContent(ALL_REFERENCE, REPO).some((c) => !c.found)).toBe(true);
    const r = sanitizeReport(ALL_REFERENCE, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text.split('\n')[headingIndex(r.text)]).not.toContain('[CONFIRMED]');
    // the in-band label lands on a CITATION line (never on the fence)
    const note = notesOf(r.text)[0]!;
    expect(note).toContain('Ghi chú');
    expect(note).not.toContain('```');
  });

  it('(AC-450-7f) a note whose file holds the real quote is never failed', () => {
    expect(checkLineContent(NOTE_REAL_QUOTE, REPO)).toEqual([]);
    const r = sanitizeReport(NOTE_REAL_QUOTE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
  });

  it('(AC-450-7g) a block that has a claim keeps its note unblamed', () => {
    expect(checkLineContent(CLAIM_AND_NOTE, REPO)).toEqual([]);
    const r = sanitizeReport(CLAIM_AND_NOTE, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
    expect(notesOf(r.text).some((l) => l.includes('Ghi chú'))).toBe(false);
  });
});
