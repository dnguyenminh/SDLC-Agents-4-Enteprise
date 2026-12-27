/**
 * SA4E-445 — which report lines sit in a PLAN / PROPOSAL section.
 *
 * LIVE EVIDENCE (Antigravity session 01a2a83a, OBPM, 2026-12-24): the user
 * asked for a refactor plan. Section "## 3. Kế hoạch Refactor" listed the
 * files TO CREATE (`├── ExpressionParser.java`, `AuditDeltaCalculator.java`,
 * "Rút logic … vào service `connectors-api.ts`"). The bare-name pass labelled
 * all 11 as "[SYSTEM-CHECK UNVERIFIED — file not found] (FALSE worker claim)":
 * a proposed file never exists yet. The line-local PROPOSAL_RE could not see
 * it — the proposal context lives in the section HEADING, not on the line.
 */

/** A heading that announces a plan / proposal / target structure. */
const PLAN_HEADING_RE =
  /(?<![\p{L}\p{N}])(?:kế hoạch|plan|refactor(?:ing)?|đề xuất|proposed?|proposal|roadmap|chiến lược|strategy|target structure|cấu trúc (?:mới|đề xuất)|thiết kế mới)(?![\p{L}\p{N}])/iu;

/** A markdown heading: captures its level (`#` count) and its text. */
const HEADING_RE = /^(#{1,6})\s+(.*)$/;

/** A code-fence delimiter line (``` or ~~~). */
const FENCE_RE = /^\s*(?:```|~~~)/;

/**
 * Mark every line whose heading chain contains a PLAN heading.
 *
 * A heading opens a section that lasts until the next heading of the same or
 * a higher level; a `#` inside a code fence is NOT a heading.
 * @param lines - the report lines
 * @returns one flag per line (true = the line is inside a plan section)
 */
export function planSectionMask(lines: readonly string[]): boolean[] {
  const stack: Array<{ level: number; plan: boolean }> = [];
  let inFence = false;
  return lines.map((line) => {
    if (FENCE_RE.test(line)) inFence = !inFence;
    const h = inFence ? null : HEADING_RE.exec(line);
    if (h) {
      const level = h[1]!.length;
      while (stack.length > 0 && stack[stack.length - 1]!.level >= level) stack.pop();
      stack.push({ level, plan: PLAN_HEADING_RE.test(h[2]!) });
    }
    return stack.some((s) => s.plan);
  });
}
