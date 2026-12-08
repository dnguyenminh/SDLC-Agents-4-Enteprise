/**
 * SA4E-445 VÒNG 6.2 (TA fix F7 + F8) — THE GROUNDING NEVER DEMOTES A VALID
 * CITATION.
 *
 * THE DEFECT IT FIXES (measured by the SM): the allow-list holds the RELATIVE
 * paths of the evidence ledger (`src/a.ts`) but the model often writes the
 * ABSOLUTE path of the SAME file (`C:\projects\...\src\a.ts:12`) ⇒ the
 * citation did NOT match ⇒ a citation the worker REALLY read was demoted to
 * "Open questions — NOT verified" ⇒ a VERIFIED conclusion was lost.
 *
 * THE RULES THIS SUITE PINS
 *   F7-1 — a RELATIVE citation of a file the worker read is KEPT;
 *   F7-2 — an ABSOLUTE citation of the same file is KEPT (the suffix match);
 *   F7-3 — a file the worker did NOT read is DEMOTED (the guard still works);
 *   F7-4 — an EMPTY allow-list keeps the demote behaviour (nothing verified);
 *   F7-5 — a `Dockerfile` + an `.mts` file the worker read are KEPT (the
 *           extension list is open + the files without an extension);
 *   F7-6 — the same files that were NOT read are DEMOTED (checked, never
 *           silently kept).
 */
import { describe, it, expect } from 'vitest';
import { enforceGrounding } from '../peer/worker-compaction-fold-text.js';

/** The header of the demoted (unverified) lines of a folded text. */
const OPEN_QUESTIONS = 'Open questions — NOT verified';

describe('SA4E-445 Vòng 6.2 (TA fix F7) — the grounding keeps the VALID citations', () => {
  it('(F7-1) a RELATIVE citation of a file the worker read is KEPT', () => {
    const grounded = enforceGrounding('- src/a.ts:12 the null deref is real', ['src/a.ts']);
    expect(grounded).not.toContain(OPEN_QUESTIONS);
    expect(grounded).toContain('src/a.ts:12');
  });

  it('(F7-2) an ABSOLUTE citation of the same file is KEPT', () => {
    const grounded = enforceGrounding('- C:\\projects\\x\\src\\a.ts:12 the null deref is real', ['src/a.ts']);
    expect(grounded).not.toContain(OPEN_QUESTIONS);
    expect(grounded).toContain('a.ts:12');
  });

  it('(F7-3) a file the worker did NOT read is DEMOTED', () => {
    const grounded = enforceGrounding('- src/ghost.ts:99 the worker invented this file', ['src/a.ts']);
    expect(grounded).toContain(OPEN_QUESTIONS);
    expect(grounded).toContain('- src/ghost.ts:99 the worker invented this file');
  });

  it('(F7-4) an EMPTY allow-list keeps the demote behaviour (nothing verified)', () => {
    const grounded = enforceGrounding('- src/a.ts:12 the null deref is real', []);
    expect(grounded).toContain(OPEN_QUESTIONS);
  });

  it('(F7-5) a Dockerfile + an .mts file the worker read are KEPT', () => {
    const grounded = enforceGrounding('- Dockerfile:12 the image\n- src/x.mts:12 the module', ['Dockerfile', 'src/x.mts']);
    expect(grounded).not.toContain(OPEN_QUESTIONS);
    expect(grounded).toContain('Dockerfile:12');
    expect(grounded).toContain('src/x.mts:12');
  });

  it('(F7-6) the same files that were NOT read are DEMOTED (checked, never kept)', () => {
    const grounded = enforceGrounding('- Dockerfile:12 the image\n- src/x.mts:12 the module', ['src/a.ts']);
    expect(grounded).toContain(OPEN_QUESTIONS);
    expect(grounded).toContain('- Dockerfile:12 the image');
    expect(grounded).toContain('- src/x.mts:12 the module');
  });
});
