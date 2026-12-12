/**
 * SA4E-445 vá 4 (P2) — REPLAY of the SIBLING RESOLUTION of the line checks.
 *
 * THE MEASURED DEFECT: the finding verification resolved a BARE file name in a
 * second pass (`resolveSiblingFile` — the folder of the files that DID
 * resolve), but the LINE checks (`checkLineBounds` / `checkLineContent`) did
 * not know about that resolution ⇒ they skipped the citation ⇒
 * `types.ts:9999` (the file has 57 lines) passed as VERIFIED.
 *
 * THE FIX: the line checks resolve the citation through the same helper
 * (`resolveCiteAbs`) — the direct resolution first, the sibling fallback
 * second.
 *
 * The fixtures are the REAL files of this repository.
 */
import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { checkLineBounds } from '../peer/finding-line-content.js';
import { verifyFinding } from '../peer/finding-verify.js';

/** The repo root — the fixtures are the REAL files. */
const REPO = path.resolve(__dirname, '../../../../');

/** The file that resolved (its folder disambiguates the bare name). */
const RESOLVED = 'backend/src/modules/pega/semantic/analyzer-flow.ts';
/** The sibling of the resolved file (57 lines). */
const SIBLING = 'backend/src/modules/pega/semantic/types.ts';

/** A report that cites the resolved file + a bare name with a bogus line. */
function reportWith(line: string): string {
  return [
    `FINDING: ${RESOLVED}:98`,
    `FINDING: types.ts:${line} — the result type does not model the empty case.`,
  ].join('\n');
}

describe('bug 4 — the line checks know the sibling resolution', () => {
  it('a bare name with a bogus line is caught (found: false)', () => {
    const checks = checkLineBounds(reportWith('9999'), REPO, [RESOLVED, SIBLING]);
    const bogus = checks.find((c) => c.ref === 'types.ts:9999');
    expect(bogus?.found).toBe(false);
  });

  it('verifyFinding returns verified: false for the bogus line', () => {
    const v = verifyFinding(reportWith('9999'), REPO);
    expect(v.verified).toBe(false);
    expect(v.checks.find((c) => c.ref === 'types.ts:9999')?.found).toBe(false);
  });

  it('the real range of the same file stays verified (no false negative)', () => {
    const v = verifyFinding(reportWith('21-25'), REPO);
    expect(v.checks.find((c) => c.ref === 'types.ts:25')?.found).toBe(true);
    expect(v.verified).toBe(true);
  });
});
