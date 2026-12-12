// SA4E-451 — the MUTATION CASES (the AC-451-9 proof) — ROUND 2 (8 mutations).
//
// WHAT IS PROVED (8 mutations — one per production rule of the fix):
//   the SA4E-451 regression suites really pin the VERIFIER-REFUTED fix —
//   they are NOT suites that stay green whatever the production code does.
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

/** The regression suites of SA4E-451 (relative to the `extension/` workspace). */
export const TARGET_RELS = [
  'src/pi-workflow/__tests__/sa4e-451-verifier-refuted-verdict.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-invariant-rows.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-r16-replay.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-denial-heuristic.test.ts',
  'src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts',
  // AC-451-18 (the prompt contract) lives here — WITHOUT it the M16 mutation
  // cannot be credited (the mutated run would stay green).
  'src/pi-workflow/__tests__/sa4e-445-uat-part19-replay-4a-prompt-summary-index.test.ts',
];

/** EVERY source file of the ticket (the residue table covers all of them). */
export const TICKET_SOURCES = [
  'extension/src/pi-workflow/peer/finding-verify-verdict.ts',
  'extension/src/pi-workflow/peer/report-verdict-marker.ts',
  'extension/src/pi-workflow/peer/report-verdict-denial.ts',
  'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
  'extension/src/pi-workflow/peer/report-sanitize.ts',
  'extension/src/pi-workflow/peer/findings-directive.ts',
  'extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts',
  'extension/src/pi-workflow/peer/worker-findings-status-states.ts',
  'extension/src/pi-workflow/session-host/coordinator-verified-appendix.ts',
  'extension/src/pi-workflow/__tests__/helpers/sa4e-451-c3-equivalent.ts',
  'extension/src/pi-workflow/__tests__/helpers/sa4e-451-denial-cases.ts',
  'extension/src/pi-workflow/__tests__/helpers/sa4e-451-mutation-cases.cjs',
  'extension/src/pi-workflow/__tests__/helpers/sa4e-451-mutation-proof.cjs',
  'extension/src/pi-workflow/__tests__/helpers/sa4e-451-r16-fixtures.ts',
  'extension/src/pi-workflow/__tests__/helpers/sa4e-451-r16-replay.ts',
  'extension/src/pi-workflow/__tests__/helpers/sa4e-451-r17-fixture.ts',
  'extension/src/pi-workflow/__tests__/sa4e-451-denial-heuristic.test.ts',
  'extension/src/pi-workflow/__tests__/sa4e-451-invariant-rows.test.ts',
  'extension/src/pi-workflow/__tests__/sa4e-451-r16-replay.test.ts',
  'extension/src/pi-workflow/__tests__/sa4e-451-verifier-refuted-verdict.test.ts',
  'extension/src/pi-workflow/__tests__/sa4e-451-unanchored-verdict.test.ts',
];

/**
 * The mutations: each one turns a production rule of SA4E-451 back into its
 * PRE-FIX form — the pre-fix form MUST make the regression suites RED.
 *
 * `edits` is a list of [from, to] text pairs; every `from` MUST match EXACTLY
 * once in the file (a non-unique anchor is NOT a proof).
 */
export const MUTATIONS = [
  {
    id: 'M1',
    ac: 'AC-451-1',
    what: 'the verdict rule — a CORRECTED line cancels the REFUTED (the denial filter removed)',
    file: 'extension/src/pi-workflow/peer/finding-verify-verdict.ts',
    edits: [[
      'const corrected = lines.filter((l) => CORRECTED_RE.test(l) && !isDefectDenial(l)).length;',
      'const corrected = lines.filter((l) => CORRECTED_RE.test(l)).length;',
    ]],
  },
  {
    id: 'M2',
    ac: 'AC-451-2',
    what: 'the index-row semantics — the DECLARED count of a refuted verifier stays the raw sentinel',
    file: 'extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts',
    edits: [[
      '  return isRefutedReport(text) ? 0 : declared;',
      '  return declared;',
    ]],
  },
  {
    id: 'M3',
    ac: 'AC-451-6',
    what: 'the appendix main file — the first CITED file wins again (the c3 order broken)',
    file: 'extension/src/pi-workflow/session-host/coordinator-verified-appendix.ts',
    edits: [[
      "  const fromBody = firstSourceFile(body);\n  if (fromBody) return path.basename(fromBody.replace(/\\\\/g, '/'));",
      "  const cited = CITATION_RE.exec(citationLine(body) ?? '');\n  if (cited) return path.basename(cited[1].replace(/\\\\/g, '/'));\n  const fromBody = firstSourceFile(body);\n  if (fromBody) return path.basename(fromBody.replace(/\\\\/g, '/'));",
    ]],
  },
  {
    id: 'M4',
    ac: 'AC-451-8',
    what: 'the mechanism guard — "no <mechanism>" (a MISSING mechanism = a real defect) is no longer a claim',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    edits: [[
      '  return DEFECT_AFFIRMATION_RE.test(clause) || NO_MECHANISM_RE.test(clause);',
      '  return DEFECT_AFFIRMATION_RE.test(clause);',
    ]],
  },
  {
    id: 'M5',
    ac: 'AC-451-9',
    what: 'the affirmation veto — "the defect is real" no longer wins over a denial phrase',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    edits: [[
      '  return DEFECT_AFFIRMATION_RE.test(clause) || NO_MECHANISM_RE.test(clause);',
      '  return NO_MECHANISM_RE.test(clause);',
    ]],
  },
  {
    id: 'M6',
    ac: 'AC-451-10',
    what: 'the Vietnamese denial family — the VI vocabulary is gone (the bilingual contract breaks)',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    edits: [[
      'không\\\\s+(?:có\\\\s+)?(?:bất\\\\s+kỳ\\\\s+)?lỗi',
      'ZZZ_NO_VI\\\\s+(?:có\\\\s+)?(?:bất\\\\s+kỳ\\\\s+)?lỗi',
    ]],
  },
  {
    id: 'M7',
    ac: 'AC-451-10',
    what: 'the "no longer" exclusion — "no longer crashes" becomes a denial again',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    edits: [[
      '\\\\bno\\\\b(?!\\\\s+longer\\\\b)\\\\s+(?:[a-z0-9_/-]+\\\\s+){0,3}(?:${DEFECT_NOUN})\\\\b',
      '\\\\bno\\\\b\\\\s+(?:[a-z0-9_/-]+\\\\s+){0,3}(?:${DEFECT_NOUN})\\\\b',
    ]],
  },
  {
    id: 'M8',
    ac: 'AC-451-10',
    what: 'the crash family — the bare singular "no crash" is no longer a denial',
    file: 'extension/src/pi-workflow/peer/report-verdict-denial.ts',
    edits: [[
      'crash(?:es)?',
      'crashes?',
    ]],
  },
  // ───────────────────────────────────────────────────────────────────────────
  // ROUND 3 — the UNANCHORED VERDICT rule (lớp I2 `c1`).
  // ONE mutation / ONE production rule (R1…R7 + R8 prompt) — see
  // `documents/SA4E-451/TA-REVIEW-v3.md` §4.2-§4.3.
  //
  // SM NOTE — the TA §4.3 anchor of M10 is INACCURATE in two places: it lost the
  // backslashes of `\d+` (shown as `d+`) and wrote a capture `(` where the source
  // has the escaped literal `\(` (the form of the citation `(dòng 26)`). The
  // anchor below is taken from the VERBATIM code of TA §2.2 (line 201) instead.
  // ───────────────────────────────────────────────────────────────────────────
  {
    id: 'M9',
    ac: 'AC-451-11',
    what: 'R1 — the verdict marker becomes case-SENSITIVE (the gate\'s marker is /i)',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    edits: [[
      'export const ANCHORED_VERDICT_TAG = /\\[CONFIRMED\\]/i;',
      'export const ANCHORED_VERDICT_TAG = /\\[CONFIRMED\\]/;',
    ]],
  },
  {
    id: 'M10',
    ac: 'AC-451-12',
    what: 'R2 — the anchor detector loses its PAREN branch (no longer a mirror of the gate)',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    // SM NOTE — the `to` is the EMPTY STRING, NOT `|`. MEASURED: with `to = "|"`
    // the mutated regex becomes `(?::\d+(?:…)?|)` ⇒ the EMPTY alternative matches
    // EVERY file name ⇒ the PAREN anchor form is STILL detected ⇒ AC-451-12
    // stays GREEN ⇒ M10 would be NOT-PROVEN. With `to = ""` the detector keeps
    // ONLY the COLON branch (exactly the intent of TA §4.3) and M10 is PROVEN.
    // (Same deviation the DEV measured — see KB entry 656700, "The ONE deviation".)
    edits: [[
      '|[ \\t]*[`\'"]?[ \\t]*\\([ \\t]*(?:dòng|dong|line)[ \\t]*~?[ \\t]*\\d+(?:[ \\t]*[-–—][ \\t]*\\d+)?[ \\t]*\\)',
      '',
    ]],
  },
  {
    id: 'M11',
    ac: 'AC-451-13',
    what: 'R3 — the citation window shrinks to the line itself (the gate allows +2)',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    edits: [[
      'export const ANCHOR_WINDOW = 2;',
      'export const ANCHOR_WINDOW = 0;',
    ]],
  },
  {
    id: 'M12',
    ac: 'AC-451-14',
    what: 'R4 — the verdict tag is DELETED instead of replaced (the heading disappears)',
    file: 'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
    edits: [[
      "export const ANCHORED_VERDICT_REPLACEMENT = '[UNVERIFIED]';",
      "export const ANCHORED_VERDICT_REPLACEMENT = '';",
    ]],
  },
  {
    id: 'M13',
    ac: 'AC-451-15',
    what: 'R5 — the rule runs BEFORE the downgrade passes (the scope pass loses its scope)',
    file: 'extension/src/pi-workflow/peer/report-sanitize.ts',
    edits: [[
      "  const lines = text.split('\\n');\n  const out = [...lines];\n  const downgraded = runDowngradePasses(lines, out, workspaceRoot, sessionId);",
      "  const lines = demoteUnanchoredVerdicts(text).split('\\n');\n  const out = [...lines];\n  const downgraded = runDowngradePasses(lines, out, workspaceRoot, sessionId);",
    ]],
  },
  {
    id: 'M14',
    ac: 'AC-451-16',
    what: 'R6 — the call site is removed (the rule never runs)',
    file: 'extension/src/pi-workflow/peer/report-sanitize.ts',
    edits: [[
      '  return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };',
      '  return { text: finalizeText(body, downgraded, workspaceRoot, sessionId), downgraded };',
    ]],
  },
  {
    id: 'M15',
    ac: 'AC-451-17',
    what: 'R7 — the rule increments the `downgraded` counter (the report gets the "fabricated" label)',
    file: 'extension/src/pi-workflow/peer/report-sanitize.ts',
    edits: [[
      '  return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded };',
      '  return { text: demoteUnanchoredVerdicts(finalizeText(body, downgraded, workspaceRoot, sessionId)), downgraded: downgraded + 1 };',
    ]],
  },
  {
    id: 'M16',
    ac: 'AC-451-18',
    what: 'R8 — the prompt contract loses the sentence that keeps [CONFIRMED] on a finding line',
    file: 'extension/src/pi-workflow/peer/findings-directive.ts',
    edits: [[
      '[CONFIRMED] belongs to a finding line, never to a section title; ',
      '',
    ]],
  },
];
