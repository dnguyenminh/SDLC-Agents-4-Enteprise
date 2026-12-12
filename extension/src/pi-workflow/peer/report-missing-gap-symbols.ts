/**
 * SA4E-445 UAT-7e010c33 (U3) — the INVENTED symbols of a GAP section.
 *
 * LIVE EVIDENCE (session `7e010c33`): the `## 3. Gaps (chưa kiểm tra)`
 * section named 17 services that exist NOWHERE (`PegaContentService`,
 * `PegaCaseService`, …) right next to the ONE real one (`PegaService`). The
 * sanitizer saw nothing ⇒ the user got a list of ghosts.
 *
 * TWO TIERS, BOTH must fail before a name is flagged:
 *   (a) the name (without extension, case-insensitive) matches a workspace
 *       file basename ⇒ REAL (`PegaService` matches `PegaService.ts`);
 *   (b) the declaration cache finds `class|interface|type|const|function
 *       <Name>` in the workspace ⇒ REAL.
 *
 * THE SCOPE OF THE PASS (AC-450-5): ONLY the lines of a GAP section are
 * checked — a real finding outside a gap section is NEVER touched.
 */
import { ALREADY_NOTED_RE, DENIAL_RE } from './report-block-downgrade.js';
import { workspaceBasenames } from './report-missing-bare-files.js';
import { workspaceDeclarations } from './report-workspace-declarations.js';

/** A heading that OPENS a gap section. */
const GAP_HEADING_RE = /^#{1,6}\s.*(?:gap|chưa kiểm tra|uncovered)/i;
/** A line that IS a gap line (outside any gap section). */
const GAP_LINE_RE = /^\s*-\s*\*\*GAP\b/;
/**
 * A PascalCase identifier with an architecture suffix (`PegaContentService`).
 *
 * The prefix part is REQUIRED (`[A-Z][a-z0-9]*`) ⇒ the bare suffix words
 * (`Service`, `Middleware`, `Routes`, …) are never a symbol claim.
 */
const ARCH_SYMBOL_RE = new RegExp(
  '\\b[A-Z][a-z0-9]*(?:[A-Z][a-z0-9]*)*'
  + '(?:Service|Controller|Repository|Manager|Handler|Factory|Registry|Middleware|Router'
  + '|Store|Engine|Analyzer|Extractor|Renderer|Validator|Sanitizer|Parser|Builder)\\b',
  'g',
);
/** The max names of ONE label (the rest is a count). */
const MAX_SHOWN_NAMES = 5;

/** The indices of the lines that belong to a GAP section. */
function gapLineIndices(lines: readonly string[]): Set<number> {
  const out = new Set<number>();
  let gapLevel = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const heading = /^(#{1,6})\s/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      if (gapLevel > 0 && level <= gapLevel) gapLevel = 0;
      if (GAP_HEADING_RE.test(line)) { gapLevel = level; out.add(i); continue; }
    }
    if (gapLevel > 0) out.add(i);
    else if (GAP_LINE_RE.test(line)) out.add(i);
  }
  return out;
}

/** The PascalCase architecture symbols of one line (deduped). */
function archSymbolsOf(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(ARCH_SYMBOL_RE)) {
    if (!out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

/** The workspace basenames WITHOUT their extension (case-insensitive). */
function basenameKeys(root: string): Set<string> {
  const out = new Set<string>();
  for (const name of workspaceBasenames(root)) {
    const at = name.lastIndexOf('.');
    out.add((at > 0 ? name.slice(0, at) : name).toLowerCase());
  }
  return out;
}

/** True when the name is REAL (a workspace file name OR a real declaration). */
function isRealSymbol(root: string, name: string, basenames: ReadonlySet<string>): boolean {
  if (basenames.has(name.toLowerCase())) return true;
  return workspaceDeclarations(root).has(name);
}

/** The compact label of the invented symbols of one line. */
export function missingGapSymbolNote(names: readonly string[]): string {
  const shown = names.slice(0, MAX_SHOWN_NAMES);
  const more = names.length - shown.length;
  const body = shown.join(', ') + (more > 0 ? ` (+${more} more)` : '');
  return `[SYSTEM-CHECK UNVERIFIED — symbol(s) not found in workspace: ${body}]`;
}

/**
 * Label the INVENTED symbols of every GAP line (the line is NEVER deleted and
 * no verdict marker is touched — the report keeps its content).
 *
 * @returns how many lines were labelled.
 */
export function downgradeMissingGapSymbols(lines: readonly string[], out: string[], root: string): number {
  const gapLines = gapLineIndices(lines);
  if (gapLines.size === 0) return 0;
  const basenames = basenameKeys(root);
  let labelled = 0;
  for (const i of gapLines) {
    if (ALREADY_NOTED_RE.test(out[i]!)) continue;
    if (DENIAL_RE.test(lines[i]!)) continue;
    const missing = archSymbolsOf(lines[i]!).filter((n) => !isRealSymbol(root, n, basenames));
    if (missing.length === 0) continue;
    out[i] = `${out[i]} ${missingGapSymbolNote(missing)}`;
    labelled++;
  }
  return labelled;
}
