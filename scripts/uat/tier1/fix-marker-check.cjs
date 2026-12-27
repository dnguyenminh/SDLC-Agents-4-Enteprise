// SA4E-445 — PHAND-18 FIX marker check (round 2: the 10 audited defects).
// Verifies the repaired code paths actually landed in the built bundle.
// NEVER use Select-String on the 22 MB single-line bundle (false negatives).
// Usage: node scripts/uat/tier1/fix-marker-check.cjs [repoRoot] [version]
const fs = require('node:fs');
const path = require('node:path');
const { REPO_ROOT } = require('./repo-paths.cjs');
const { scanBundleMarkers, installedBundlePath, repoBundlePath } = require('./marker-check-lib.cjs');

const root = process.argv[2] || REPO_ROOT;
// Version = nguồn sự thật: extension/package.json (tránh hardcode stale).
const version = process.argv[3] || process.env.SA4E445_VERSION
  || JSON.parse(fs.readFileSync(path.join(root, 'extension', 'package.json'), 'utf8')).version;

// NOTE: esbuild escapes non-ASCII (charset=ascii): em-dash -> \u2014.
const markers = [
  // K1 (lane A) — incomplete synthesis must NOT overwrite a valid report
  'FILES READ (verified on disk):',
  'INCOMPLETE SYNTHESIS \\u2014 worker stopped before concluding; NOT verified clean',
  // JJ2 / M2 / R5 (lane B) — live context calibration + abort wiring
  'liveContextTokens',
  'TURN_ABORTED',
  // P3 (lane B) — trip reason classification
  'TOKEN_HEADROOM_REACHED',
  // JJ24 (lane C) — line-number prefix + EOF notice + ledger clamp
  'EOF NOT REACHED',
  // JJ28 (lane D) — real digest header must be recognized
  '[TEMP-KB COMPACTED CONTEXT',
  // JJ29 / JJ12 (lane G) — abortOnCap must be READ
  'abortOnCap',
  // K2 (lane F) — raw-thinking fallback must not leak code fences
  'UNSTRUCTURED THINKING FALLBACK \\u2014 not a finding; do NOT cite',
  // Q3 (lane F) — ledger cross-check labels
  'not read this session',
  // JJ30 (lane E) — grounded anchor blocks
  'ACCEPTED FINDINGS',
  'VALID KB IDS',
  // ── SA4E-445 r25 (F1..F3) — the mechanism fixes measured on the live r24 ──
  // Every literal below is a FRESHNESS marker: it does NOT exist in the
  // production source at the pre-fix HEAD (verified with `git grep -F` against
  // HEAD), so its presence in the built bundle PROVES that the fix is really
  // shipped — not merely that the bundle was rebuilt.
  //
  // F1 — the `submit_finding` rejections are SELF-CORRECTING: the too-long
  // message names the ACTION (narrow the RANGE with the quote) and the
  // mismatch message carries the REAL source of the cited range.
  'set start_line/end_line to exactly the lines you quote',
  'Quote a CONTIGUOUS excerpt of these lines',
  // F2 — the FORMAT-REPAIR turn carries the EVIDENCE + the REAL source of the
  // range the worker asked for (it used to carry the file NAMES only ⇒ the
  // model re-emitted the raw tool-call XML and the scope was lost).
  'SOURCE EXCERPT (the exact lines you asked for',
  // F3 — the qa role lens EXCLUDES the false positive ("an await with no
  // timeout/deadline" was a defect by itself).
  'an await with NO timeout/deadline of its own is NOT a defect by itself',
  // NOTE (SA4E-445 r26, 2026-12-12): the former F4 marker
  // (the error-CODE vs. condition/message contradiction marker) was
  // REMOVED with the lens clause it pinned — that clause was a 1-1 recipe for
  // one benchmark defect (benchmark-overfitting) and was reverted by user
  // decision. The markers cover the MECHANISM fixes only.
  //
  // ── SA4E-451 (round 1-3) — the I2/hallucination root-cause fix ──────────
  // Every marker below is a FRESHNESS marker: the literal does NOT exist in
  // the production source at the pre-fix HEAD (verified with `git grep -F`
  // against HEAD), so its presence in the built bundle PROVES that the fix
  // is really shipped — not merely that the bundle was rebuilt.
  //
  // R1 (round 1) — the appendix follows the c3 `mainFileOf` semantics
  // (the body ⇒ the scope ⇒ the localPath), so the appendix and the frozen
  // scorecard answer "is this finding already in the report?" the SAME way.
  '([A-Za-z0-9_@./\\\\-]+\\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh))',
  '\\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|rb|cs|sql|ya?ml|sh)$/i',
  // R2 (round 2) — the DEFECT-DENIAL rule of a verifier verdict line: the
  // defect-noun family and the "no longer" exclusion (a bare "no longer
  // crashes" is a CLAIM, never a denial).
  'bugs?|defects?|errors?|crash(?:es)?|regressions?|failures?|problems?|issues?|violations?|null-safety',
  '\\\\bno\\\\b(?!\\\\s+longer\\\\b)',
  // R3 (round 3) — the UNANCHORED VERDICT rule: the marker mirrors the
  // frozen gate (CASE-INSENSITIVE), the verdict is REPLACED (never deleted)
  // and the prompt contract keeps [CONFIRMED] on a finding line.
  '\\[CONFIRMED\\]/i',
  '[UNVERIFIED]',
  'belongs to a finding line, never to a section title',
  // ── SA4E-445 UAT-7e010c33 (U1..U4) — the INVENTED-GAP root-cause fix ────
  // Every literal below is a FRESHNESS marker: the literal does NOT exist in
  // the production source at the pre-fix HEAD (verified with `git grep -F`
  // against HEAD), so its presence in the built bundle PROVES that the fix is
  // really shipped — not merely that the bundle was rebuilt.
  //
  // U1 — the REAL gaps of a delegation: the UNSCANNED DIRS line tells the
  // coordinator which directories NO worker covered, so it can only name a
  // gap that really exists (the live report invented ~20 of them).
  '[UNSCANNED DIRS \\u2014 REAL WORKSPACE ONLY]',
  ' (list ONLY dirs from this line as uncovered GAPs; NEVER invent service/file/migration names not listed here).',
  // U2 — the path GLOB claim is checked against the DISK (`db/migrations/**`
  // names a directory that does not exist in the workspace).
  '[SYSTEM-CHECK UNVERIFIED \\u2014 path not found: ',
  // U3 — the INVENTED symbols of a GAP section are labelled (the 17 ghost
  // services of the live report sat next to the ONE real one).
  '[SYSTEM-CHECK UNVERIFIED \\u2014 symbol(s) not found in workspace: ',
  // U4 — the REAL gaps survive the thinking cap: the grounded anchor carries
  // the dir list as its LOWEST-priority line.
  'UNSCANNED DIRS (real): ',
  // ── SA4E-454 M2 — the ANTI-HALLUCINATION HARNESS v2 (bits H2/H3/H4) ──────
  // Every literal below is a FRESHNESS marker: it exists ONLY in the M2
  // production files (direct-claim-extractor / direct-turn-checker /
  // report-execution-proof-pass / report-coverage-proof-pass /
  // evidence-ledger models), so its presence in the built bundle PROVES the
  // harness really shipped. (esbuild charset=ascii: em-dash → \u2014.)
  //
  // H2 — the Direct-Mode Adversarial Checker: the claim extractor ships (its
  // unique citation regex tail), the checker spawns and applies verdicts.
  '|ya?ml|sh|ps1|md):\\d+',
  'You are an independent adversarial CHECKER. Workspace: ',
  'C<number> VERDICT: CONFIRMED | REFUTED | CORRECTED',
  '[UNVERIFIED \\u2014 CHECKER REFUTED: ',
  '[SYSTEM-CHECK: independent checker unavailable]',
  // H3 — the Execution Proof Gate: the `command-exec` ledger kind + the two
  // unsupported-execution labels.
  // NOTE: the literal MUST use DOUBLE quotes — esbuild emits the enum as
  // `kind:ct.enum([...,"command-exec"])`; a single-quoted form never appears
  // in the bundle (that was the marker miss in canonical gate #51).
  '"command-exec"',
  '[SYSTEM-CHECK UNVERIFIED \\u2014 no matching build/test command executed in this session]',
  '[SYSTEM-CHECK CONTRADICTION \\u2014 command exited with code ',
  // H4 — the Line-Coverage Gate: the partial-read label.
  '[SYSTEM-CHECK PARTIAL-READ \\u2014 ledger recorded ',
  // Strict-mode spot checker (delegation-strict-spotcheck.ts).
  'strict spot-check: independently re-verify this scope from the source',
];

const repo = scanBundleMarkers(repoBundlePath(root), 'repo', markers);
console.log('');
const inst = scanBundleMarkers(installedBundlePath(version), 'installed', markers);
console.log('');
console.log(`SUMMARY repo=${repo.found}/${repo.total} installed=${inst.found}/${inst.total}`);
process.exit(repo.found === repo.total && inst.found === inst.total ? 0 : 1);
