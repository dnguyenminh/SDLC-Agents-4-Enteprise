/**
 * SA4E-445 PHẦN 9 (CC2/CC4) — the CONTENT of the compaction block.
 *
 * The block is assembled at ITEM boundaries: a conclusion that does not fit
 * the budget is dropped WHOLE. The old builder cut a string in half
 * (`thinking.slice(0, 200)`), which is how a line ended with `- e`.
 *
 * THE BUDGET (C1 — the user's decision):
 *   `Decisions` gets the priority (it is the worker's own conclusion) and
 *   `Important Context` gets what is left. `Relevant Files` already carries
 *   the file + line-range map, so `Important Context` does NOT repeat raw
 *   citations — it carries the host-verified findings instead.
 *
 * THE FAIL-OPEN CHAIN (C3):
 *   1. the worker's own structured conclusions (grounded) — the primary source;
 *   2. the digest (LLM or heuristic) — the fallback;
 *   3. `(none yet)` — honest emptiness, never a fabricated conclusion.
 *
 * There is NO LLM SIDE-CALL in this module: the digest is computed by the
 * compaction facade (the LLM call is a separate concern).
 */
import type { WorkerConclusion } from './models/worker-conclusion.js';
import type { ConclusionVerdict } from './worker-conclusion-verify.js';
import type { VerifiedFindingRecord } from './models/structured-finding.js';
import { MAX_COMPACTION_CHARS, sectionBudgets } from './worker-compaction-block-budget.js';

/**
 * The default budgets of the sections (the block budget of the default window).
 *
 * SA4E-445 Vòng 6.2.2 (HM6): the two constants come from `sectionBudgets` —
 * they are the shares of the block budget (4.000 chars ⇒ Decisions 1.000,
 * Important Context 800), never a second hard-coded number.
 */
const DEFAULT_SECTION_BUDGETS = sectionBudgets(MAX_COMPACTION_CHARS);

/** The budget of the `Decisions` section (chars). */
export const MAX_DECISIONS_CHARS = DEFAULT_SECTION_BUDGETS['Decisions'] ?? 1000;
/** The budget of the `Important Context` section (chars). */
export const MAX_IMPORTANT_CONTEXT_CHARS = DEFAULT_SECTION_BUDGETS['Important Context'] ?? 800;
/** The budget of ONE rendered conclusion line (chars). */
export const MAX_CONCLUSION_LINE_CHARS = 180;

/** One section of the block (the priority drives the drop order). */
export interface BlockSection {
  title: string;
  lines: string[];
  /** Higher = kept longer when the budget is tight. */
  priority: number;
}

/** One conclusion line, ready to render. */
export interface ConclusionLine {
  kind: 'FINDING' | 'DECISION';
  file_path: string;
  line: number;
  text: string;
}

/** Render ONE conclusion line (`FINDING: path:line — text`). */
export function renderConclusionLine(c: WorkerConclusion | ConclusionLine): string {
  const kind = 'kind' in c ? c.kind : 'FINDING';
  const text = c.text.length > MAX_CONCLUSION_LINE_CHARS
    ? `${c.text.slice(0, MAX_CONCLUSION_LINE_CHARS - 1)}…`
    : c.text;
  return `${kind}: ${c.file_path}:${c.line} — ${text}`;
}

/** Assemble lines until the budget is exhausted (whole items only). */
export function packLines(lines: readonly string[], budget: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (const line of lines) {
    const cost = line.length + 3;
    if (used + cost > budget) break;
    out.push(line);
    used += cost;
  }
  return out;
}

/** The `Decisions` lines of the grounded conclusions (in the worker's order). */
export function decisionLines(verdicts: readonly ConclusionVerdict[]): string[] {
  return verdicts
    .filter((v) => v.grounded)
    .map((v) => renderConclusionLine(v.conclusion));
}

/** The `Important Context` lines of the host-verified findings. */
export function importantContextLines(findings: readonly VerifiedFindingRecord[]): string[] {
  return findings.map((f) => {
    const text = f.symptom.length > MAX_CONCLUSION_LINE_CHARS
      ? `${f.symptom.slice(0, MAX_CONCLUSION_LINE_CHARS - 1)}…`
      : f.symptom;
    return `${f.file_path}:${f.start_line}-${f.end_line} — ${text}`;
  });
}

/** The `Decisions` section of the block (the worker's OWN conclusions). */
export function buildDecisionsSection(
  verdicts: readonly ConclusionVerdict[], budget: number = MAX_DECISIONS_CHARS,
): string {
  const lines = packLines(decisionLines(verdicts), budget);
  return lines.length ? lines.join('\n') : '(none yet)';
}

/** The `Important Context` section of the block (the host-verified findings). */
export function buildImportantContextSection(
  findings: readonly VerifiedFindingRecord[], budget: number = MAX_IMPORTANT_CONTEXT_CHARS,
): string {
  const lines = packLines(importantContextLines(findings), budget);
  return lines.length ? lines.join('\n') : '(none yet)';
}

/** Render ONE section (`Title` + one `- line` per item). */
export function renderSection(section: BlockSection): string {
  const body = section.lines.length > 0 ? section.lines.map((l) => `- ${l}`).join('\n') : '- (none yet)';
  return `${section.title}\n${body}`;
}

/** The size of ONE rendered section (chars). */
function sectionSize(section: BlockSection): number {
  return renderSection(section).length + 2;
}

/**
 * Assemble the sections into a block that fits the budget — at ITEM boundaries.
 *
 * When the block does not fit, the LOWEST-priority lines are dropped WHOLE
 * (never cut in half — the old builder cut a line at `- e`). A section that
 * loses every line is dropped as well, so the block never shows an empty
 * section with a stale title.
 */
export function packSections(sections: readonly BlockSection[], budget: number): string {
  const parts = sections.map((s) => ({ ...s, lines: [...s.lines] }));
  const total = (): number => parts.reduce((sum, s) => sum + sectionSize(s), 0);
  const dropWorst = (): boolean => {
    const worst = [...parts].sort((a, b) => a.priority - b.priority)[0];
    if (!worst) return false;
    if (worst.lines.length > 1) { worst.lines.pop(); return true; }
    parts.splice(parts.indexOf(worst), 1);
    return true;
  };
  let guard = 100;
  while (total() > budget && guard-- > 0) if (!dropWorst()) break;
  return parts.map(renderSection).join('\n\n');
}
