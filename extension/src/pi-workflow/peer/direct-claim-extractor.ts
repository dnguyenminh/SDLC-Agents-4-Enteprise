/**
 * SA4E-454 M2 (bit H2) — the DETERMINISTIC claim extractor of Direct Mode.
 *
 * WHY (RFC §2.3 H2): a Direct-Mode answer has NO independent Checker, so a
 * wrong explanation of a REAL file:line (the UAT `d0090a5e` defect: the Doer
 * misread `definitions.push` in `ModuleRegistry.ts:135`) reached the user
 * unverified. This module is the 0 ms, LLM-FREE detector of the lines that
 * NEED checking: a bug/fix claim that carries a `file:line` citation or a
 * verdict marker.
 *
 * Ordinary Q&A / explanations extract NOTHING (empty list ⇒ the caller skips
 * the checker entirely — zero overhead on the happy path).
 */

import { hasVerdictMarker } from './report-verdict-marker.js';
import { DENIAL_RE } from './report-block-downgrade.js';

/** ONE claim line of a Direct-Mode answer. */
export interface DirectClaim {
  /** Index of the line in the answer (the verdict is applied to THIS line). */
  line: number;
  /** The claim text (trimmed, capped — the checker sees the claim, NOT the monologue). */
  text: string;
  /** The `file:line` citation of the claim (undefined when marker-only). */
  citation?: string;
  /** True when the line carries an explicit verdict marker. */
  confirmed: boolean;
}

/** A `file.ext:NN` citation (the anchor a checker can open on disk). */
const CITATION_RE = /\b[A-Za-z0-9_.\-/\\]+\.(?:tsx?|jsx?|mjs|cjs|mts|cts|py|go|java|cs|svelte|vue|json|sql|ya?ml|sh|ps1|md):\d+\b/;

/**
 * The bug/fix vocabulary — a citation WITHOUT it is an ordinary reference.
 * (Vietnamese branches with a non-ASCII LAST char live in the \b-free branch —
 * JS `\b` treats Vietnamese letters as non-word chars.)
 */
const BUGFIX_RE =
  /\b(?:bugs?|defects?|wrong|incorrectly?|fix(?:ed)?|breaks?|crash(?:es)?|fail(?:ed|s|ure)?|missing|leaks?|regressions?|errors?|sai|sửa|thiếu)\b|(?:lỗi|rò\s+rỉ|vấn\s+đề)/i;

/** A line that already carries a system/checker note is NEVER re-extracted (idempotency). */
const ALREADY_MARKED_RE = /\[SYSTEM-CHECK|\[UNVERIFIED|\[CHECKER|\[VERDICT/i;

/** The claims of ONE answer are capped (the checker prompt stays bounded). */
const MAX_CLAIMS = 6;

/** True when the line is a real claim candidate worth checker time. */
function isClaimLine(line: string): boolean {
  if (!line.trim() || ALREADY_MARKED_RE.test(line)) return false;
  if (DENIAL_RE.test(line)) return false;
  return true;
}

/**
 * Extract the bug/fix claims of a Direct-Mode answer. Deterministic, 0 ms,
 * no LLM. A claim = a line with (a citation AND bug/fix vocabulary) OR a
 * verdict marker (`[CONFIRMED]`, `CÓ THẬT`, `Verified:` … — ONE definition,
 * the sanitizer's own `hasVerdictMarker`).
 * @param text - The FULL visible answer of the Doer (the extractor is
 *   line-local: the model's monologue is never read).
 */
export function extractBugFixClaims(text: string): DirectClaim[] {
  if (!text || !text.trim()) return [];
  const out: DirectClaim[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length && out.length < MAX_CLAIMS; i++) {
    const line = lines[i] ?? '';
    if (!isClaimLine(line)) continue;
    const citation = CITATION_RE.exec(line)?.[0];
    const confirmed = /\[CONFIRMED\]/i.test(line) || hasVerdictMarker(line);
    if (!citation && !confirmed) continue;
    if (!confirmed && !BUGFIX_RE.test(line)) continue;
    out.push({
      line: i,
      text: line.trim().slice(0, 300),
      ...(citation ? { citation } : {}),
      confirmed,
    });
  }
  return out;
}
