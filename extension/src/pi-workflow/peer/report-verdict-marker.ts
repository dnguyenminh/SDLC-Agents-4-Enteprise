/**
 * SA4E-445 U6 — the VERDICT MARKERS of a report, in BOTH languages.
 *
 * Extracted from report-sanitize.ts so the citation pass uses the SAME marker
 * definition (one definition, one downgrade rule, no drift).
 *
 * UAT 2026-11-28 (msg[233]): the coordinator published
 * `→ **CÓ THẬT (module code-intel xác nhận tồn tại).**` — a Vietnamese
 * assertion the English-only sanitizer never recognised, so two fabricated
 * files reached the user tagged as REAL.
 */

/** A CONFIRMED marker (uppercase token, case-SENSITIVE by design). */
export const CONFIRMED_TOKEN = /\bCONFIRMED\b/;
/** The same token, for the replacement. */
export const CONFIRMED_TOKEN_G = /\bCONFIRMED\b/g;
/**
 * The title-case verdict marker: `**Confirmed finding…**`, `### Confirmed issue #3`.
 * The lookahead keeps "Confirmed as intended / not a bug" OUT — that phrase
 * denies a defect and must never be downgraded as a claim.
 */
export const CONFIRMED_TITLE_RE =
  /(^|[\s*#\-—])(Confirmed)(?=\s*(?:finding|issue|bug|problem|#\d|\d+[.)]|[:—\-–]|\())/;
export const CONFIRMED_TITLE_G =
  /(^|[\s*#\-—])(Confirmed)(?=\s*(?:finding|issue|bug|problem|#\d|\d+[.)]|[:—\-–]|\())/g;
/** The explicit bracketed tag form (`[CONFIRMED]`). */
export const BRACKET_TAG = /\[CONFIRMED\]/;
/** The heading verdict form (`### CONFIRMED — #3: …`). */
export const HEADING_VERDICT_RE = /^[ \t]{0,3}#{1,6}\s+(?:\*\*)?CONFIRMED\b/m;
/**
 * The Vietnamese verdict forms. The negative lookbehind keeps
 * "KHÔNG CÓ THẬT" (a denial) out of the claim set — a denial must never be
 * rewritten as a failed claim.
 */
export const VI_CONFIRMED_RE = /(?<!KHÔNG\s)(?:CÓ THẬT|ĐÃ XÁC NHẬN|\[\s*đã xác nhận\s*\]|\*\*\s*đã xác nhận\s*\*\*)/;
export const VI_CONFIRMED_G = /(?<!KHÔNG\s)(?:CÓ THẬT|ĐÃ XÁC NHẬN|\[\s*đã xác nhận\s*\]|\*\*\s*đã xác nhận\s*\*\*)/g;

/**
 * SA4E-445 Q2 — the `Verified:` / `VERIFIED` claim marker.
 *
 * The worker prompt tells the model to write `Verified:` / `Unverified:` /
 * `Out of scope / design:`. The sanitizer knew only `CONFIRMED`, so a
 * fabricated `Verified: **x.ts:1-2**` line was never downgraded. The marker is
 * recognised ONLY at the START of a line (an optional bullet / bold prefix is
 * allowed); `Unverified` never matches because of the leading anchor.
 */
export const VERIFIED_CLAIM_RE = /^\s*(?:[-*]\s*)?(?:\*\*)?Verified\b/im;
/** The same marker, for the replacement (keeps the bullet / bold prefix). */
export const VERIFIED_CLAIM_G = /^(\s*(?:[-*]\s*)?(?:\*\*)?)(Verified)\b/gim;
/** A line that explicitly DENIES a claim (`Unverified:`) — never a claim. */
export const UNVERIFIED_CLAIM_RE = /^\s*(?:[-*]\s*)?(?:\*\*)?Unverified\b/im;

/**
 * Y4: a line that counts by ZERO or explicitly negates a claim
 * (`Confirmed bugs: 0`, `no confirmed findings`, `Confirmed: … unverified`).
 * Such a line is HONEST, never a fabricated claim — it must never be downgraded.
 *
 * SA4E-445 Q2: the same rule covers the `verified` family of the prompt
 * vocabulary (`0 verified`, `no verified findings`, `verified: … unverified`).
 *
 * The "same sentence" window is `[^\n.]` plus a dot that belongs to a PATH
 * (`\.(?=\w)`) — a sentence-ending dot still stops the window, a file path
 * (`x.ts:1-2`) never does.
 */
const ZERO_OR_NEGATED_CLAIM_RE =
  /\b(?:0|zero|no|none)\s+(?:confirmed|verified)\b|\b(?:confirmed|verified)\s+(?:bugs?|findings?|issues?|defects?|anti-patterns?)(?:[^\n.]|\.(?=\w)){0,40}:\s*0\b|\b(?:confirmed|verified)\s*:\s*(?:[^\n.]|\.(?=\w)){0,80}\b(?:unverified|not\s+verified|no\s+(?:confirmed|verified)|0\s+(?:confirmed|verified)|insufficient)\b/i;

/** True when the line states a zero / negated claim (never a verdict to downgrade). */
export function isZeroOrNegatedClaim(line: string): boolean {
  return ZERO_OR_NEGATED_CLAIM_RE.test(line);
}

/**
 * Y5 (SA4E-451) — a line that DENIES a defect.
 *
 * The rule now lives in its OWN module (`report-verdict-denial.ts`): the
 * denial vocabulary is the ONE rule that decides whether a `[CORRECTED]` line
 * leaves a SURVIVING claim, and it has its own failure modes (a false positive
 * silently DELETES a real finding) ⇒ it is measured on its own, with its own
 * flip table, in `sa4e-451-denial-heuristic.test.ts`.
 *
 * The re-export keeps the 2 existing import paths working — ONE implementation.
 */
export * from './report-verdict-denial.js';

/** True when the line carries a CONFIRMED / Verified verdict marker of any form. */
export function hasVerdictMarker(line: string): boolean {
  if (isZeroOrNegatedClaim(line)) return false;
  if (UNVERIFIED_CLAIM_RE.test(line)) return false; // Q2: a denial is never a claim
  return CONFIRMED_TOKEN.test(line) || CONFIRMED_TITLE_RE.test(line)
    || VI_CONFIRMED_RE.test(line) || VERIFIED_CLAIM_RE.test(line);
}

/** True when the block states an explicit verdict (bracket, title-case, heading, VI, Verified). */
export function hasExplicitVerdict(block: string): boolean {
  return BRACKET_TAG.test(block) || CONFIRMED_TITLE_RE.test(block)
    || HEADING_VERDICT_RE.test(block) || VI_CONFIRMED_RE.test(block)
    || VERIFIED_CLAIM_RE.test(block);
}

/** Replace every CONFIRMED / Verified marker of one line with the downgrade reason. */
export function downgradeLine(line: string, reason: string): string {
  if (isZeroOrNegatedClaim(line)) return line;
  const tag = `UNVERIFIED (system-check failed: ${reason})`;
  return line
    .replace(CONFIRMED_TOKEN_G, () => tag)
    .replace(CONFIRMED_TITLE_G, (_m, prefix: string) => `${prefix}${tag}`)
    .replace(VI_CONFIRMED_G, () => tag)
    .replace(VERIFIED_CLAIM_G, (_m, prefix: string) => `${prefix}${tag}`);
}
