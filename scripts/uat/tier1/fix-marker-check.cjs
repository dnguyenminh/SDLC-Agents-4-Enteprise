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
  // ('an error CODE that contradicts the condition/message it reports') was
  // REMOVED with the lens clause it pinned — that clause was a 1-1 recipe for
  // one benchmark defect (benchmark-overfitting) and was reverted by user
  // decision. The markers cover the MECHANISM fixes only.
];

const repo = scanBundleMarkers(repoBundlePath(root), 'repo', markers);
console.log('');
const inst = scanBundleMarkers(installedBundlePath(version), 'installed', markers);
console.log('');
console.log(`SUMMARY repo=${repo.found}/${repo.total} installed=${inst.found}/${inst.total}`);
process.exit(repo.found === repo.total && inst.found === inst.total ? 0 : 1);
