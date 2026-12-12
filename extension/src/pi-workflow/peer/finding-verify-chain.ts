/**
 * SA4E-445 — the MEMBER-ACCESS CHAIN of a cited symbol (`owner.member.member`).
 *
 * WHY (LIVE EVIDENCE — the live r20 run, the qa worker of
 * `e2e/src/screenplay/interactions`): the worker cited `ability.session.browser`
 * — a REAL access path of the source
 * (`(ability as unknown as AbilityExposingSession).session.browser`) — but the
 * old split accepted EXACTLY ONE dot (`Owner.member`) ⇒ the chain was never
 * checked ⇒ the host stamped the WHOLE report
 * `[SYSTEM-CHECK UNVERIFIED — not found: ability.session.browser]` ⇒ the GOLDEN
 * finding (`WaitForText.ts:21`) was dropped although the worker had really
 * found it (the finding survived the source check — `submit_finding` ACCEPTED
 * it with `start_line: 21`).
 *
 * THE RULE (strict — the negative cases keep failing):
 *   - the chain has 3..4 segments and every segment is an identifier;
 *   - the OWNER (first segment) is at least 3 characters (a class/object name
 *     — the same bar as the 2-segment rule, so `a.pxVal` is still rejected);
 *   - EVERY segment is declared in the cited file;
 *   - the TAIL (`<last>.<before-last>`) really appears in the cited file
 *     (whitespace-insensitive) ⇒ the chain is a real access path, not a pile of
 *     unrelated words that happen to live in the same file.
 *
 * The invented-symbol case stays strict: `FakeCustomError` is a SINGLE segment
 * ⇒ it is never a chain ⇒ it keeps failing the citation check.
 */
import * as fs from 'node:fs';

/** Max segments of a member chain (`owner.member.member`). */
const MAX_CHAIN = 4;

/** The OWNER (first segment) — a class/object-like name (>= 3 characters). */
const OWNER_RE = /^[A-Za-z_$][\w$]{2,}$/;

/** A MEMBER segment — an identifier (>= 2 characters). */
const MEMBER_RE = /^[A-Za-z_$][\w$]{1,}$/;

/** The max size of a file that is read for the chain check. */
const MAX_BYTES = 4_000_000;

/** Split a dotted chain into its segments (null when it is not a chain). */
export function splitMemberChain(symbol: string): string[] | null {
  if (!symbol || symbol.includes('/') || symbol.includes('\\')) return null;
  const parts = symbol.split('.');
  if (parts.length < 2 || parts.length > MAX_CHAIN) return null;
  if (!OWNER_RE.test(parts[0]!)) return null;
  if (!parts.slice(1).every((p) => MEMBER_RE.test(p))) return null;
  return parts;
}

/** Escape a symbol so it can be used inside a RegExp. */
function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when the file DECLARES every segment of the chain. */
function declaresAll(text: string, parts: readonly string[]): boolean {
  return parts.every((p) => new RegExp(`\\b${escapeRegExp(p)}\\b`).test(text));
}

/** True when the TAIL of the chain (`a.b`) really appears in the file. */
function tailPresent(text: string, parts: readonly string[]): boolean {
  const tail = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  return text.replace(/\s+/g, '').includes(tail);
}

/** True when a MEMBER CHAIN of 3+ segments is really declared by the file. */
export function chainDeclaredInFile(abs: string, parts: readonly string[]): boolean {
  try {
    if (fs.statSync(abs).size > MAX_BYTES) return false;
    const text = fs.readFileSync(abs, 'utf8');
    return declaresAll(text, parts) && tailPresent(text, parts);
  } catch { return false; }
}
