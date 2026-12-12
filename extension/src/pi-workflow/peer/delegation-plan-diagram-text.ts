/**
 * SA4E-445 — the text clipping of the delegation plan diagrams.
 */

/** Clip a plan text to `n` characters (ellipsis when longer). */
export function clipPlanText(s: string, n = 60): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}
