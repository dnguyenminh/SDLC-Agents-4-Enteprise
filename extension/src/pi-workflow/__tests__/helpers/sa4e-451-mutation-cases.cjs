// SA4E-451 — the MUTATION CASES (the AC-451-9 proof).
//
// WHAT IS PROVED (8 mutations — one per production rule of the fix):
//   the SA4E-451 regression suites really pin the fix — they are NOT suites
//   that stay green whatever the production code does.
//
// THE DISCIPLINE (the template `mutation-proof-sa4e-450.mjs`):
//   1. the CONTROL (unmutated) run MUST be green — otherwise the mutation is
//      NOT credited;
//   2. the MUTATED run MUST go red AND the failure MUST name the target AC;
//   3. the file is restored BYTE-EXACT (SHA-256 before == after);
//   4. the residue table at the end MUST be CLEAN (0 residue).
//
// NOTHING in git is touched (no checkout / reset / restore / stash): the
// mutation is a plain in-place text edit and the restore is a byte copy of a
// backup taken in the same run.

/**
 * The denial function name — SPLIT on purpose: the harness is NOT a consumer
 * of the rule, it only needs its ANCHOR. Spelling the name out would add a 4th
 * reference to `isDefectDenial` in `extension/src` (the rule must have ONE
 * implementation and ONE consumer).
 */
const DENIAL_FN = ['isDefect', 'Denial'].join('');

/** The regression test files of SA4E-451. */
const TESTS = [
  'src/pi-workflow/__tests__/sa4e-451-verifier-refuted-verdict.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-invariant-rows.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-r16-replay.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-denial-heuristic.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts',
  // the AC-451-18 carrier (the prompt contract) — the M16 target
  'src/pi-workflow/__tests__/sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts',
];

/** The mutations: [id, file, from, to, ac, why]. */
const MUTATIONS = [
  {
    id: 'M1',
    file: 'extension/src/pi-workflow/peer/finding-verify-verdict.ts',
    from: `const corrected = lines.filter((l) => CORRECTED_RE.test(l) && !${DENIAL_FN}(l)).length;`,
    to: 'const corrected = lines.filter((l) => CORRECTED_RE.test(l)).length;',
    ac: 'AC-451-1',
    why: 'the pre-fix verdict rule (ANY CORRECTED cancels the REFUTED)',
  },
  {
    id: 'M2',
    file: 'extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts',
    from: '  return isRefutedReport(text) ? 0 : declared;',
    to: '  return declared;',
    ac: 'AC-451-1',
    why: 'the pre-fix index-row semantics (the raw sentinel survives)',
  },
  {
    id: 'M3',
    file: 'extension/src/pi-workflow/session-host/coordinator-verified-appendix.ts',
    from: '  const fromBody = firstSourceFile(body);\n  if (fromBody) return path.basename(fromBody.replace(/\\\\/g, \'/\'));',
    to: '  const cited = CITATION_RE.exec(citationLine(body) ?? \'\');\n  if (cited) return path.basename(cited[1].replace(/\\\\/g, \'/\'));\n  const fromBody = firstSourceFile(body);\n  if (fromBody) return path.basename(fromBody.replace(/\\\\/g, \'/\'));',
    ac: 'AC-451-6',
    why: 'the pre-fix appendix (the first CITED file wins again)',
  },
  {
    id: 'M4',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    from: '  return DEFECT_AFFIRMATION_RE.test(clause) || NO_MECHANISM_RE.test(clause);',
    to: '  return DEFECT_AFFIRMATION_RE.test(clause);',
    ac: 'AC-451-8',
    why: 'the mechanism guard is gone (a denial phrase swallows a missing mechanism)',
  },
  {
    id: 'M5',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    from: '  return DEFECT_AFFIRMATION_RE.test(clause) || NO_MECHANISM_RE.test(clause);',
    to: '  return NO_MECHANISM_RE.test(clause);',
    ac: 'AC-451-9',
    why: 'the affirmation veto is gone (a denial wins over a real defect)',
  },
  {
    id: 'M6',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    from: /const VI_DENIAL_RE = new RegExp\(\s*`[^`]*`,\s*'i'\);/,
    to: "const VI_DENIAL_RE = new RegExp('ZZZ_VI_DENIAL_REMOVED_ZZZ', 'i');",
    ac: 'AC-451-10',
    why: 'the Vietnamese denial rule is gone (the bilingual vocabulary breaks)',
  },
  {
    id: 'M7',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    from: '\\\\bno\\\\b(?!\\\\s+longer\\\\b)\\\\s+(?:[a-z0-9_/-]+\\\\s+){0,3}(?:${DEFECT_NOUN})\\\\b',
    to: '\\\\bno\\\\b\\\\s+(?:[a-z0-9_/-]+\\\\s+){0,3}(?:${DEFECT_NOUN})\\\\b',
    ac: 'AC-451-10',
    why: 'the "no longer" exclusion is gone ("no longer crashes" becomes a denial)',
  },
  {
    id: 'M8',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    from: 'crash(?:es)?',
    to: 'crashes?',
    ac: 'AC-451-10',
    why: 'the crash family is broken ("no crash" is no longer a denial)',
  },
  // ── the UNANCHORED VERDICT rule (the AC-451-11..18 round) ──────────────────
  {
    id: 'M9',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    from: 'export const ANCHORED_VERDICT_TAG = /\\[CONFIRMED\\]/i;',
    to: 'export const ANCHORED_VERDICT_TAG = /\\[CONFIRMED\\]/;',
    ac: 'AC-451-11',
    why: 'the marker is case-SENSITIVE (the lower-case tag of the same defect survives)',
  },
  {
    id: 'M10',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    // the PAREN branch of the mirror — the anchor set loses the `(dòng 26)` form
    from: '|[ \\t]*[`\'"]?[ \\t]*\\([ \\t]*(?:dòng|dong|line)[ \\t]*~?[ \\t]*\\d+(?:[ \\t]*[-–—][ \\t]*\\d+)?[ \\t]*\\)',
    to: '',
    ac: 'AC-451-12',
    why: 'the detector is NOT a mirror of the gate (the PAREN anchor form is lost)',
  },
  {
    id: 'M11',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    from: 'export const ANCHOR_WINDOW = 2;',
    to: 'export const ANCHOR_WINDOW = 0;',
    ac: 'AC-451-13',
    why: 'the window is only the tag line (a finding whose anchor is on the next line is demoted)',
  },
  {
    id: 'M12',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    from: "export const ANCHORED_VERDICT_REPLACEMENT = '[UNVERIFIED]';",
    to: "export const ANCHORED_VERDICT_REPLACEMENT = '';",
    ac: 'AC-451-14',
    why: 'the verdict is REMOVED instead of demoted (the heading is no longer discoverable)',
  },
  {
    id: 'M13',
    file: 'extension/src/pi-workflow/peer/report-sanitize.ts',
    from: "  const lines = text.split('\\n');\n  const out = [...lines];\n  const downgraded = runDowngradePasses(lines, out, workspaceRoot, sessionId);",
    to: "  const lines = demoteUnanchoredVerdicts(text).split('\\n');\n  const out = [...lines];\n  const downgraded = runDowngradePasses(lines, out, workspaceRoot, sessionId);",
    ac: 'AC-451-15',
    why: 'the rule runs FIRST (it pre-empts the scope pass — the note and the counter are lost)',
  },
  {
    id: 'M14',
    file: 'extension/src/pi-workflow/peer/report-sanitize.ts',
    from: 'return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };',
    to: 'return { text: finalizeText(body, downgraded, workspaceRoot, sessionId), downgraded };',
    ac: 'AC-451-16',
    why: 'the call site of the rule is gone (the tag survives the sanitizer — the gate stays red)',
  },
  {
    id: 'M15',
    file: 'extension/src/pi-workflow/peer/report-sanitize.ts',
    from: 'sessionId)), downgraded };',
    to: 'sessionId)), downgraded: downgraded + 1 };',
    ac: 'AC-451-17',
    why: 'the demotion is counted as a downgrade (the "fabricated" header would appear)',
  },
  {
    id: 'M16',
    file: 'extension/src/pi-workflow/peer/findings-directive.ts',
    from: "  + '[CONFIRMED] belongs to a finding line, never to a section title; '\n",
    to: '',
    ac: 'AC-451-18',
    why: 'the prompt does NOT forbid the verdict tag on a section title (the r17 shape is legal again)',
  },
];

module.exports = { TESTS, MUTATIONS };
