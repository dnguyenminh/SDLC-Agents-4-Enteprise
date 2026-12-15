/**
 * SA4E-454 dot 8.2 Muc 3 (P1, Dogfood #3 chat-state.json): the sanitizer must
 * be PRECISE — a Vietnamese example intro (`như \`a\`, \`b\`, \`c\``), a
 * package subpath inside require() and an absence mention ("không cleanup
 * trong `afterEach`") are NOT citations; and ONE fabricated TABLE ROW must
 * never downgrade the real finding of ANOTHER row (the F-29 → F-35 infection).
 *
 * The SA4E-450 anti-fabrication discipline (AC-450-1..6) is kept INTACT: a
 * fabricated file/symbol is still caught everywhere else.
 */
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { sanitizeReport } from '../report-sanitize.js';
import { extractCitations } from '../finding-citations.js';

const REPO = path.resolve(__dirname, '../../../../..');

/** Case 1 replay: BOTH table rows are real (F-29's examples + F-35). */
const TABLE_BOTH_REAL = [
  '### 7. Chi tiết findings đã xác minh — 2 CONFIRMED',
  '| # | Finding | Vị trí |',
  '|---|---|---|',
  '| F-29 | [CONFIRMED] section builder incorrectly include fields như `javascriptCode`, `javaVersion`, `myJavaProperty` | backend/src/modules/pega/PegaContentSections.ts:173 |',
  '| F-35 | [CONFIRMED] extractor misses nested sections when the parent node closes early | backend/src/modules/pega/PegaContentExtractor.ts:60-76 |',
].join('\n');

/** Case 2: row 1 fabricates a ghost file, row 2 is the REAL F-35. */
const TABLE_ONE_FAKE = [
  '### 7. [CONFIRMED] Chi tiết findings — 2 findings',
  '| # | Finding | Vị trí |',
  '|---|---|---|',
  '| F-40 | [CONFIRMED] ghost module rewrites the manifest at import time | backend/src/ghost-fake.ts:10 |',
  '| F-35 | [CONFIRMED] extractor misses nested sections when the parent node closes early | backend/src/modules/pega/PegaContentExtractor.ts:60-76 |',
].join('\n');

describe('SA4E-454 dot 8.2 Muc 3 — sanitizer precision (examples / require / absence / table rows)', () => {
  it('Case 1 (F-29 + F-35 table replay): both rows keep [CONFIRMED], 0 downgrade, heading intact', () => {
    const r = sanitizeReport(TABLE_BOTH_REAL, REPO);
    expect(r.downgraded).toBe(0);
    expect(r.text).not.toContain('UNVERIFIED');
    // both rows keep their verdict
    expect(r.text).toContain('| F-29 | [CONFIRMED]');
    expect(r.text).toContain('| F-35 | [CONFIRMED]');
    // the heading is untouched
    expect(r.text.split('\n')[0]).toContain('2 CONFIRMED');
  });

  it('Case 2 (table isolation): ghost row downgraded + heading downgraded, real row F-35 SURVIVES', () => {
    const r = sanitizeReport(TABLE_ONE_FAKE, REPO);
    expect(r.downgraded).toBeGreaterThan(0);
    // the fabricated row is labelled + downgraded
    expect(r.text).toContain('UNVERIFIED');
    expect(r.text).toContain('ghost-fake.ts');
    expect(r.text).not.toContain('| F-40 | [CONFIRMED]');
    // AC-450-5/6: the REAL row on the NEXT table line is NEVER infected
    expect(r.text).toContain('| F-35 | [CONFIRMED]');
  });

  it('Case 3: require("zod/package.json") is a module path; a fake pkg/package.json is STILL caught', () => {
    const ok = extractCitations(
      "the guard lives at backend/src/zod-version-guard.test.ts:34-36 — it asserts require('zod/package.json')",
    );
    expect(ok.files).toContain('backend/src/zod-version-guard.test.ts');
    expect(ok.files).not.toContain('zod/package.json');

    const bad = extractCitations(
      'the manifest is backend/src/fake-pkg/package.json and it drifts from the lockfile',
    );
    expect(bad.files).toContain('backend/src/fake-pkg/package.json');

    // a workspace package.json cited as PROSE (not inside require) still verifies
    const prose = extractCitations('extension/package.json misses the new command entry');
    expect(prose.files).toContain('extension/package.json');
  });

  it('Case 4: an absence mention ("không cleanup trong `afterEach`") is not a required symbol', () => {
    const ok = extractCitations(
      'e2e/src/__tests__/cast.test.ts:55-57 — the suite lacks a teardown: không cleanup trong `afterEach`',
    );
    expect(ok.files).toContain('e2e/src/__tests__/cast.test.ts');
    expect(ok.symbols).not.toContain('afterEach');

    // anti-loosening: a fabricated REAL symbol mention is STILL caught
    const bad = extractCitations(
      'e2e/src/__tests__/cast.test.ts:55-57 — hàm `nonExistentHelper()` gọi mà không tồn tại',
    );
    expect(bad.symbols).toContain('nonExistentHelper');
  });

  it('Case 3a/3b unit: example lists + VN intros never leak into the symbol list', () => {
    const c = extractCitations(
      'backend/src/modules/pega/PegaContentSections.ts:173 — fields như `javascriptCode`, `javaVersion`, `myJavaProperty`',
    );
    expect(c.files).toContain('backend/src/modules/pega/PegaContentSections.ts');
    expect(c.symbols).not.toContain('javascriptCode');
    expect(c.symbols).not.toContain('javaVersion');
    expect(c.symbols).not.toContain('myJavaProperty');
  });
});
