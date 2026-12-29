/**
 * SA4E-451 — the PINNED fixture of the live r17 report (the UNANCHORED verdict).
 *
 * WHY A PINNED FIXTURE (and NOT the live artifact): `.code-intel/sessions/` is a RUNTIME
 * folder — it is not in git, so a test that reads it silently changes meaning
 * on a fresh clone. The shape below is the shape of the delivered r17 report
 * (the session `1dc63620-37ae-4a3f-b010-162815009d19`), pinned line by line.
 *
 * THE DEFECT IT REPRODUCES: the verdict tag sits on the section title (line 0)
 * and the ONLY real citation (`analyzer-flow.ts:89-96`) sits on line 4 ⇒ it is
 * OUTSIDE the window of the frozen gate (the line + the next 2 lines) ⇒ the
 * gate (c1) charged the delivered report with "CONFIRMED mà không có trích dẫn
 * file:line" ⇒ I2 was violated (penalty 20, HV=1, verdict CODE FAIL).
 *
 * THE LIVE ARTIFACT wraps `conditions[]` in backticks; the pin below keeps the
 * plain form — the difference is cosmetic and changes NO behaviour (the gate
 * reads the citation, not the prose).
 */

/** The pinned r17 report — the verdict tag on the title, the citation at +4. */
export const R17_REPORT = [
  '## ✅ [CONFIRMED] FINDINGS (đã verify)',
  '',
  '**Không có finding nào được CONFIRMED.**',
  '',
  '- **#656769** (analyzer-flow.ts:89-96 — compound condition bug): **REFUTED** — citation không khớp với code thực tế, conditions[] không tồn at file này (SYSTEM-CHECK UNVERIFIED).',
  '',
  'Tất cả 9 KB entries còn lại đều là **NO FINDINGS** hoặc **UNVERIFIED**.',
].join('\n');

/**
 * The SAME report with a lower-case verdict tag.
 *
 * WHY: the frozen gate matches `/\[CONFIRMED\]/i` — CASE-INSENSITIVE. A rule
 * that only matched the upper-case spelling would let the lower-case variant
 * of the very same defect through ⇒ the case facet is pinned by a fixture.
 */
export const R17_LOWERCASE_TAG = R17_REPORT.replace('[CONFIRMED]', '[confirmed]');

/** The REAL file of the PAREN-anchor fixture (it exists — the gate validates it). */
const DATABASE = 'backend/src/server/routes/database.ts';

/**
 * A report whose ONLY citation uses the PAREN form (`file.ts (dòng 26)`).
 *
 * The frozen gate accepts it (`PAREN_CITE_RE`) but the old `citesOf` parser
 * did NOT ⇒ a rule built on `citesOf` would demote a line the gate accepts
 * (a FALSE demotion of a real finding).
 */
export const PAREN_ANCHOR_REPORT = [
  '## ✅ [CONFIRMED] FINDINGS (đã verify)',
  `- **Source:** \`${DATABASE} (dòng 1)\``,
].join('\n');

/**
 * The 22 citation forms the frozen gate accepts (the detector mirror table).
 *
 * EVERY form cites a REAL file of THIS repo with a REAL line ⇒ the frozen gate
 * accepts the whole table (`checkHallucinations(...).count === 0`) ⇒ a verdict
 * tag that carries one of them must SURVIVE the sanitizer (never a demotion).
 *
 * The forms cover both branches of the gate (COLON + PAREN), the 3 spellings
 * of the line word (`dòng` / `dong` / `line`), the `~` approximation, the
 * line RANGE and the hyphen / en-dash separators.
 */
export const CITATION_FORMS: string[] = [
  `${DATABASE}:1`,
  `${DATABASE}:1-5`,
  `${DATABASE} (dòng 1)`,
  `${DATABASE} (dong 1)`,
  `${DATABASE} (line 1)`,
  `${DATABASE} (dòng ~1)`,
  `${DATABASE} (dòng 1-5)`,
  `${DATABASE} (dong 1-5)`,
  `${DATABASE} (line 1-5)`,
  `${DATABASE} (line ~1)`,
  `${DATABASE} (dòng ~1-5)`,
  'extension/src/config/harness-constants.ts:12',
  'extension/src/config/harness-constants.ts (dòng 12)',
  'extension/src/config/harness-constants.ts (line 12)',
  'scripts/scorecard/invariants.mjs:11',
  'scripts/scorecard/invariants.mjs (dòng 11)',
  'scripts/scorecard/invariants.mjs (line 11)',
  'scripts/uat/tier1/size-scan.cjs:12',
  'scripts/uat/tier1/size-scan.cjs (dòng 12)',
  'scripts/uat/tier1/size-scan.cjs (line 12)',
  'backend/src/modules/pega/semantic/analyzer-flow.ts:89',
  'backend/src/modules/pega/semantic/analyzer-flow.ts (dòng 89)',
];
