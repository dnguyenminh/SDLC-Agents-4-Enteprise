// SA4E-450 — the MUTATION CASES of the sanitizer drift fail-safe.
//
// WHY a separate module: the size gate caps every file at 200 lines — the
// runner (the discipline: control → mutate → restore → residue) and the case
// table (WHAT is mutated) are two concerns.
//
// WHAT IS PROVED (21 mutations, one per rule of the fail-safe):
//   the NEW suite `sa4e-450-sanitizer-drift-failsafe.test.ts` really pins the
//   SANITIZER DRIFT FAIL-SAFE — it is NOT a suite that stays green whatever
//   the production code does.
//
//   M1 — S1: the FENCED code is the evidence (it is judged on its own);
//   M2 — S1: the worker's own trailing `// L86` marker is stripped;
//   M3 — S1: the stripper is LITERAL-AWARE (the `//` of a URL is not a comment);
//   M4 — S2: the ABSENCE wording only skips a block that quotes NO fenced code;
//   M5 — S2: the ABSENCE wording can never skip the check at all;
//   M6 — S3: EVERY block of a verdict-marker scope is verified;
//   M7 — S4: the verdict-carrying ancestors are downgraded too;
//   M8 — the quoted code belongs to the NEAREST citation (no false labelling);
//   M9 — a quote that exists NOWHERE is a fabrication (never inconclusive);
//   M10 — the scope is split into sub-blocks (one label per finding);
//   M11 — the in-band note is idempotent (never written twice);
//   M12 — the in-band note keeps the bracket the gate reads;
//   M13 — S5: the UNBACKED CLAIM rule is off (a claim that owns no anchor is
//     skipped in silence again ⇒ the escape is open);
//   M14 — the char-class fix is reverted (`endOfClass` returns the index AFTER
//     the `]` ⇒ the closing `/` of a regex is swallowed ⇒ a REAL quote looks
//     fabricated);
//   M15 — S6: the FAIL-CLOSED FALLBACK is off (a block whose citations are all
//     notes has NO subject ⇒ nobody owns the anchor ⇒ skipped in silence).
//
// THE TA REVIEW (F1–F4 — the mutations the review asked for):
//   M16 — F1: the heading's OWN claim is not verified (a heading that cites a
//     real file with a WRONG range stays CONFIRMED);
//   M17 — F2: a blank line INSIDE a fence cuts the evidence in two (the
//     broken fence falls back to the inline anchor of the prose);
//   M18 — F2: an UNCLOSED fence at EOF is not evidence (the pasted code is
//     never judged);
//   M19 — F3: the SUBJECT rule is off (the escape opens again);
//   M20 — F3: the EVIDENCE ownership is off (an incidental mention of a second
//     real file steals the quote ⇒ a REAL finding is downgraded);
//   M21 — F4: the `--ctx-size` launch arg is parsed with `Number` instead of
//     `parseInt` (the probe drifts from the extension).
//
// EVERY case names the AC it targets: the mutated run MUST fail a test whose
// title carries that AC (the proof is TARGET-SCOPED, not "something broke").
/** The suites under proof (the acceptance criteria of SA4E-450). */
export const TARGET_RELS = [
  'src/pi-workflow/__tests__/sa4e-450-sanitizer-drift-failsafe.test.ts',
  'src/pi-workflow/__tests__/sa4e-450-sanitizer-scope-failsafe.test.ts',
  'src/pi-workflow/__tests__/sa4e-450-uat-preflight-probe-window.test.ts',
];

const CONTENT = 'extension/src/pi-workflow/peer/finding-line-content.ts';
const DRIFT = 'extension/src/pi-workflow/peer/finding-line-drift.ts';
const STRIP = 'extension/src/pi-workflow/peer/anchor-comment-strip.ts';
const PASS = 'extension/src/pi-workflow/peer/report-confirmed-pass.ts';
const SCOPE = 'extension/src/pi-workflow/peer/report-confirmed-scope.ts';
const MISSING = 'extension/src/pi-workflow/peer/report-missing-citations-pass.ts';
const OWNERSHIP = 'extension/src/pi-workflow/peer/finding-claim-ownership.ts';
const FALLBACK = 'extension/src/pi-workflow/peer/finding-claim-fallback.ts';
const HEADING = 'extension/src/pi-workflow/peer/report-heading-claim.ts';
const SPLIT = 'extension/src/pi-workflow/peer/finding-block-split.ts';
const FENCES = 'extension/src/pi-workflow/peer/source-matcher-fences.ts';
const SUBJECT = 'extension/src/pi-workflow/peer/finding-claim-subject.ts';
const CTXSIZE = 'scripts/uat/live-e2e-ctx-size.mjs';

/** The 21 mutations (each one targets ONE rule of the fail-safe). */
export const MUTATIONS = [
  {
    id: 'M1', ac: '(AC-450-1)', file: CONTENT,
    what: 'S1 is reverted: the fenced code is no longer the evidence (the inline anchor wins)',
    edits: [['  const anchors = fenced.length > 0 ? fenced : inlineAnchorsAt(block);',
      '  const anchors = inlineAnchorsAt(block);']],
  },
  {
    id: 'M2', ac: '(AC-450-5)', file: STRIP,
    what: 'S1 is reverted: the trailing `// L86` marker of the worker is NOT stripped',
    edits: [['export function stripTrailingComment(line: string): string {\n  const at = findCommentStart(line);',
      'export function stripTrailingComment(line: string): string {\n  if (line) return line;\n  const at = findCommentStart(line);']],
  },
  {
    id: 'M3', ac: '(AC-450-5)', file: STRIP,
    what: 'S1 is reverted: the stripper is not literal-aware (the `//` of a URL is cut as a comment)',
    edits: [['export function stripTrailingComment(line: string): string {\n  const at = findCommentStart(line);',
      'export function stripTrailingComment(line: string): string {\n  const at = line.indexOf(\'//\');']],
  },
  {
    id: 'M4', ac: '(AC-450-2)', file: CONTENT,
    what: 'S2 is reverted: the ABSENCE wording switches the check off even with fenced code',
    edits: [['  if (fenced.length === 0 && ABSENCE_RE.test(block)) return [];',
      '  if (ABSENCE_RE.test(block)) return [];']],
  },
  {
    id: 'M5', ac: '(AC-450-2)', file: CONTENT,
    what: 'S2 is reverted: the ABSENCE wording is switched off entirely (it never skips the check)',
    edits: [['  if (fenced.length === 0 && ABSENCE_RE.test(block)) return [];',
      '  if (fenced.length === 0 && ABSENCE_RE.test(block)) { /* M5: the absence suppression is OFF */ }']],
  },
  {
    id: 'M6', ac: '(AC-450-3)', file: PASS,
    what: 'S3 is reverted: only the FIRST block of the confirmed scope is verified',
    edits: [['    for (const block of scope.blocks) {', '    for (const block of scope.blocks.slice(0, 1)) {']],
  },
  {
    id: 'M7', ac: '(AC-450-3)', file: PASS,
    what: 'S4 is reverted: the verdict-carrying ANCESTORS of a failing block are not downgraded',
    edits: [['  changed += downgradeAncestors(lines, out, block.start, failure.reason);', '  changed += 0;']],
  },
  {
    id: 'M8', ac: '(AC-450-6)', file: CONTENT,
    what: 'the PROXIMITY fallback is off: an anchor that exists NOWHERE falls back to the FIRST citation',
    edits: [['    if (distance < bestDistance) { best = mark; bestDistance = distance; }\n  }\n  return best?.rel;',
      '    if (distance < bestDistance) { best = mark; bestDistance = distance; }\n  }\n  return marks[0]?.rel;']],
  },
  {
    id: 'M9', ac: '(AC-450-1)', file: DRIFT,
    what: 'the FABRICATION verdict is suppressed: a quote that exists nowhere is inconclusive',
    edits: [['  if (anchors.length === 0 || totalHits > 0) return undefined;',
      '  if (anchors.length === 0 || totalHits >= 0) return undefined;']],
  },
  {
    id: 'M10', ac: '(AC-450-3)', file: SCOPE,
    what: 'S3 is weakened: the scope is not split into sub-blocks (one label for four findings)',
    edits: [['    if (!isRule && !deeper) continue;', '    if (!deeper) continue;']],
  },
  {
    id: 'M11', ac: '(AC-450-4)', file: MISSING,
    what: 'the idempotency guard is removed: the canonical note is written twice',
    edits: [['    if (ALREADY_NOTED_RE.test(out[i]!)) continue; // X4: never double-note\n', '']],
  },
  {
    id: 'M12', ac: '(AC-450-3)', file: PASS,
    what: 'the in-band note loses its bracket (the gate can no longer read it)',
    edits: [['  return `[SYSTEM-CHECK UNVERIFIED — ${reason}]`;', '  return `[SYSTEM-CHECK NOTE — ${reason}]`;']],
  },
  {
    id: 'M13', ac: '(AC-450-7)', file: OWNERSHIP,
    what: 'S5 is reverted: the UNBACKED CLAIM rule is off (a claim that owns no anchor is skipped in silence)',
    edits: [['  if (anchors.some((a) => matchLines(src, a.anchor).length > 0)) return undefined;',
      '  if (anchors.length >= 0) return undefined;']],
  },
  {
    id: 'M14', ac: '(AC-450-5)', file: STRIP,
    what: 'the char-class fix is reverted: `endOfClass` returns the index AFTER the `]` (the closing `/` is swallowed)',
    edits: [["    if (line[j] === ']') return j;", "    if (line[j] === ']') return j + 1;"]],
  },
  {
    id: 'M15', ac: '(AC-450-7e)', file: FALLBACK,
    what: 'S6 is reverted: the FAIL-CLOSED FALLBACK is off (a block whose citations are all notes has no subject ⇒ nobody owns the anchor)',
    edits: [['  if (claims.length > 0) return [...marks];', '  if (claims.length >= 0) return [...marks];']],
  },
  {
    id: 'M16', ac: '(AC-450-8)', file: HEADING,
    what: 'F1 is reverted: the heading\'s OWN claim is not verified (a heading that cites a real file with a WRONG range stays CONFIRMED)',
    edits: [['  if (cites.length === 0) return undefined; // the heading states no claim of its own',
      '  if (cites.length >= 0) return undefined; // M16: the heading claim is OFF']],
  },
  {
    id: 'M17', ac: '(AC-450-1b)', file: SPLIT,
    what: 'F2 is reverted: a blank line INSIDE a fence cuts the evidence in two (the broken fence falls back to the inline anchor)',
    edits: [["    if (!fenced.has(i) && lines[i]!.trim() === '') {", "    if (lines[i]!.trim() === '') {"]],
  },
  {
    id: 'M18', ac: '(AC-450-1b)', file: FENCES,
    what: 'F2 is reverted: an UNCLOSED fence at EOF is not an evidence region (the pasted code is never judged)',
    edits: [['  if (open >= 0) out.push({ start: open, end: lines.length });',
      '  if (open >= 0 && false) out.push({ start: open, end: lines.length });']],
  },
  {
    id: 'M19', ac: '(AC-450-7h)', file: SUBJECT,
    what: 'F3 is reverted: the SUBJECT rule is off (the escape opens again — a claim that owns no anchor is skipped in silence)',
    edits: [['  return subjectNames(rel).some((n) => prose.includes(n));', '  return false; // M19: the SUBJECT rule is OFF']],
  },
  {
    id: 'M20', ac: '(AC-450-7h)', file: CONTENT,
    what: 'F3 is reverted: the EVIDENCE ownership is off (an incidental mention of a second real file steals the quote ⇒ a REAL finding is downgraded)',
    edits: [['  const holder = holderOf(anchor, marks, root, siblings);', '  const holder = undefined; // M20: the EVIDENCE ownership is OFF']],
  },
  {
    id: 'M21', ac: '(AC-11)', file: CTXSIZE,
    what: 'F4 is reverted: the `--ctx-size` launch arg is parsed with `Number` (the probe drifts from the extension)',
    edits: [['    const parsed = Number.parseInt(raw, 10);', '    const parsed = Number(raw);']],
  },
];
