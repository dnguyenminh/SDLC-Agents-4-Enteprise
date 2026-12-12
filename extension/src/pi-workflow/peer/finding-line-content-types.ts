/**
 * SA4E-450 — the TYPES of the line-content check.
 *
 * WHY a separate module: the check is computed by two modules (the verdict of
 * a block and the UNBACKED-claim verdict). The shared type lives here so
 * neither module has to import the other (no cycle, one definition).
 */

/** The drift verdict of one cited file. */
export interface LineContentCheck {
  /** `path:start-end` — the citation that drifted. */
  ref: string;
  /** False when the cited range does not contain the quoted evidence. */
  found: boolean;
  /** Why it drifted (undefined = the citation is fine). */
  reason?: string;
}
