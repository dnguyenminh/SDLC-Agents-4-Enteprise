/**
 * SA4E-454 dot 8 — Mục 1 (P0): the sanitizer must NOT downgrade a REAL finding
 * whose `file:line` sits on the NON-verdict heading directly ABOVE the marker
 * line (the live dogfood #2 shape: `### #658566 | … | checksum.ts:77-81` then
 * `**[CONFIRMED] F-01 …**` — all 36 real findings were wrongly UNVERIFIED).
 *
 * The fix: the heading is included in the verified block text; when the block
 * passes ONLY thanks to the heading's citation, the citation is attached
 * INLINE to the marker line so the frozen I2 window (line + next 2) sees it —
 * verified here against the REAL `checkHallucinations` gate.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { sanitizeReport } from '../report-sanitize.js';
// @ts-ignore — the frozen gate is a plain .mjs scorecard module (not in scope to edit)
import { checkHallucinations } from '../../../../../scripts/scorecard/invariants.mjs';

const REPO = path.resolve(__dirname, '../../../../..');

/** The live dogfood #2 F-01 shape (real file, real symbol, real range). */
const F01 = [
  '### #658566 | security | extension/src/checksum.ts:77-81',
  '**[CONFIRMED] F-01 HIGH** — saveWorkspaceManifest writes the manifest synchronously without guarding a missing dir',
].join('\n');

/** The live dogfood #2 F-12 shape. */
const F12 = [
  '### #658570 | e2e | e2e/src/screenplay/interactions/WaitForText.ts:21-27',
  '**[CONFIRMED] F-12 MEDIUM** — the polling loop re-answers the question after the deadline check instead of before',
].join('\n');

describe('SA4E-454 dot 8 — heading-above-body citation keeps [CONFIRMED] + passes frozen I2', () => {
  it('F-01 fixture: kept CONFIRMED, inline anchor attached, checkHallucinations count === 0', () => {
    const r = sanitizeReport(F01, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
    expect(r.text).not.toContain('[UNVERIFIED');
    // the verified heading citation is attached inline to the marker line
    expect(r.text).toContain('(`extension/src/checksum.ts:77-81`)');
    // the FROZEN gate (scripts/scorecard/invariants.mjs) sees the anchor in-window
    expect(checkHallucinations(r.text, REPO).count).toBe(0);
  });

  it('F-12 fixture: kept CONFIRMED and passes the frozen gate', () => {
    const r = sanitizeReport(F12, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
    expect(checkHallucinations(r.text, REPO).count).toBe(0);
  });

  it('negative: heading points at a GHOST file → still downgraded [UNVERIFIED]', () => {
    const r = sanitizeReport([
      '### #1 | security | backend/src/ghost-file.ts:10-20',
      '**[CONFIRMED] F-02 HIGH** — fabricated citation on the heading',
    ].join('\n'), REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    // the marker line becomes SYSTEM-CHECK UNVERIFIED (heading-aware downgrade)
    expect(r.text).toContain('UNVERIFIED');
    expect(r.text).not.toContain('[CONFIRMED]');
  });

  it('negative: NO file:line in heading OR body → downgraded (no citation at all)', () => {
    const r = sanitizeReport([
      '### Findings of round 2',
      '**[CONFIRMED] F-03** — a claim with no citation anywhere',
    ].join('\n'), REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    expect(r.text).toContain('[UNVERIFIED');
  });

  it('body citation still works when there is NO heading above (old behavior intact)', () => {
    const r = sanitizeReport('[CONFIRMED] see backend/src/server/routes/database.ts:1-5', REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).toContain('[CONFIRMED]');
  });
});
