/**
 * SA4E-445 (live r21) — the FILE LIST of one worker scope.
 *
 * WHY: the scope string of a worker is `role → path#files=a.ts,b.ts` (+ the
 * optional ` (verify)` suffix of the verification round). The host verify needs
 * those files as the GROUNDING CONTEXT of a report that cites NO file — a
 * verifier that REFUTES a finding usually names the SYMBOL and the LINE but
 * not the path (live evidence — the r21 verifier `2cda1669`:
 * "Constants are coerced via `PegValue.number(Number(node.value))` (line 67)"
 * — no path at all ⇒ the host stamped
 * `[SYSTEM-CHECK UNVERIFIED — not found: PegValue.number, equals]` on a
 * CORRECT refutation ⇒ the worker row was counted as DIRTY (G4)).
 *
 * The list is a CONTEXT, never a claim: the files are the ones the worker was
 * ASSIGNED (they exist by construction) — the report still has to name a real
 * one of them for the refutation to be grounded.
 */
const SCOPE_FILES_RE = /#files=(.+)$/;

/** A source file token (a path with an extension — never the ` (verify)` tail). */
const FILE_TOKEN_RE = /^[^\s,()]+\.[A-Za-z0-9]+$/;

/**
 * The file list of a worker scope.
 *
 * @param scope - The scope string (`role → path#files=a.ts,b.ts (verify)`)
 * @returns The workspace-relative file paths (empty when the scope has none)
 */
export function scopeFilesOf(scope: string | undefined): string[] {
  const match = SCOPE_FILES_RE.exec(scope ?? '');
  if (!match) return [];
  return (match[1] ?? '')
    .split(',')
    .map((token) => token.trim().split(/\s+/)[0] ?? '')
    .filter((token) => FILE_TOKEN_RE.test(token));
}
