/**
 * SA4E-445 PHẦN 12 (FF3) — the ONE canonical shape of a workspace path.
 *
 * THE DEFECT:
 *   the path shape was normalized in FIVE places with the SAME bug — the
 *   `./` prefix was stripped BEFORE the backslashes were unified, so a
 *   Windows path (`.\src\a.ts`) kept its prefix (`.\src/a.ts`) and never
 *   matched the shape the worker wrote in its conclusion (`src/a.ts`).
 *   The grounding then rejected a REAL citation as `not-read`.
 *
 * THE RULE (one function, one shape):
 *   1. the backslashes become forward slashes;
 *   2. the leading `./` (repeated) is stripped;
 *   3. the comparison key is lower-cased.
 */

/**
 * The canonical path of a workspace file (slashes unified, the `./` prefix
 * stripped, the original case kept — the ledger stores the real path).
 */
export function canonicalPath(file: string): string {
  return (file ?? '').trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
}

/**
 * The comparison key of a path (the canonical path, lower-cased).
 *
 * The key is what the ledger and the worker's conclusion are compared by —
 * two spellings of the same file MUST produce the same key.
 */
export function pathKey(file: string): string {
  return canonicalPath(file).toLowerCase();
}
