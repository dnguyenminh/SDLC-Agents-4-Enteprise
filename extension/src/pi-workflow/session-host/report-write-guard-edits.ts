/**
 * SA4E-445 D5 — the EDIT guard (every replaced fragment is verified first).
 *
 * Extracted from `report-write-guard.ts` (one concern per file) so that the
 * `write` wrapper and the `edit` wrapper both stay ≤ 20 logical SLOC.
 *
 * SA4E-445 Vòng 6.2 (HM3): the sanitizer may change the content WITHOUT
 * downgrading a verdict (a bare file / an unknown KB id) ⇒ the guard must
 * write the SANITIZED fragment, never the raw one. The `changed` flag tells
 * the wrapper that the content really differs (the raw one must NOT be
 * written).
 */
import { guardReportContent } from './report-write-guard-content.js';

/** The `edit` payload this guard rewrites. */
export interface EditPayload {
  path?: unknown;
  edits?: Array<{ newText?: unknown }>;
  newText?: unknown;
}

/** The outcome of the guard of ONE edit call (the notes + the change flag). */
export interface GuardedEdits {
  /** The notes the model must read (empty when nothing was downgraded). */
  notes: string[];
  /** True when the sanitizer CHANGED the content (it must be written). */
  changed: boolean;
}

/** The guard of ONE text fragment (undefined when it is not a string). */
function guardFragment(
  fragment: { newText?: unknown }, filePath: string, workspaceRoot: string, sessionId?: string,
): { text: string; note: string; changed: boolean } | undefined {
  if (typeof fragment?.newText !== 'string') return undefined;
  const guard = guardReportContent(filePath, fragment.newText, workspaceRoot, sessionId);
  const changed = guard.downgraded > 0 || guard.content !== fragment.newText;
  return { text: guard.content, note: guard.note, changed };
}

/** Guard every replaced fragment of ONE edit call. */
export function guardEdits(
  next: EditPayload, filePath: string, workspaceRoot: string, sessionId?: string,
): GuardedEdits {
  const notes: string[] = [];
  let changed = false;
  if (Array.isArray(next.edits)) {
    next.edits = next.edits.map((e) => {
      const g = guardFragment(e, filePath, workspaceRoot, sessionId);
      if (!g?.changed) return e;
      changed = true;
      if (g.note) notes.push(g.note);
      return { ...e, newText: g.text };
    });
  }
  const whole = guardFragment({ newText: next.newText }, filePath, workspaceRoot, sessionId);
  if (whole?.changed) {
    changed = true;
    if (whole.note) notes.push(whole.note);
    (next as { newText?: string }).newText = whole.text;
  }
  return { notes, changed };
}
