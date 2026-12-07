/**
 * SA4E-445 JJ8 — block formatting for scope pre-fetch output.
 *
 * Extracted from worker-scope-prefetch.ts to keep each file ≤200 lines
 * and each function ≤20 lines.
 */

/** The file lines that fit into a char budget (whole lines only — no cut paths). */
export function filesWithin(files: string[], budget: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (const f of files) {
    const line = `- ${f}\n`;
    if (used + line.length > budget) break;
    out.push(f);
    used += line.length;
  }
  return out;
}

/** Fit as many complete lines as possible within budget. Returns {used, lastIndex}. */
function fitLinesWithinBudget(lines: string[], budget: number): { used: number; lastIndex: number } {
  let used = 0;
  let lastIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    const lineLength = lines[i].length + 1;
    if (used + lineLength > budget) break;
    used += lineLength;
    lastIndex = i;
  }
  return { used, lastIndex };
}

/** Add a partial last line if any budget remains. */
function addPartialLine(result: string, lines: string[], lastIndex: number, budget: number): string {
  if (lastIndex + 1 >= lines.length || result.length >= budget) return result;
  const remaining = budget - result.length - 1;
  if (remaining <= 0) return result;
  return result + '\n' + lines[lastIndex + 1].slice(0, remaining);
}

/**
 * Cut text to fit budget on a whole-line boundary (never mid-path/mid-JSON).
 * If a line is too long to fit, it is truncated at the budget boundary.
 */
export function cutOnLineBoundary(text: string, budget: number): string {
  if (text.length <= budget) return text;
  const lines = text.split('\n');
  const { used, lastIndex } = fitLinesWithinBudget(lines, budget);
  if (lastIndex >= 0) {
    const result = lines.slice(0, lastIndex + 1).join('\n');
    const extended = addPartialLine(result, lines, lastIndex, budget);
    return extended.length > 0 ? extended : text.slice(0, budget);
  }
  return lines[0].slice(0, budget);
}

/** Build the "+N more files" notice line. */
function moreTemplate(n: number): string {
  return `\n- ... (+${n} more files in scope; call ls on subdirs if needed)`;
}

/** Format the pre-fetch block when there is NO module context. */
function formatNoModuleText(
  head: string, filesHead: string, files: string[], maxChars: number, totalDiscovered: number,
): string {
  const maxFileLinesBudget = maxChars - head.length - filesHead.length - 2;
  const kept = filesWithin(files, maxFileLinesBudget);
  const more = totalDiscovered > kept.length ? moreTemplate(totalDiscovered - kept.length) : '';
  const result = [head, filesHead, ...kept.map((f) => `- ${f}`), more].join('\n');
  return result.length <= maxChars ? result : result.slice(0, maxChars);
}

/** Trim the file list down until the full block fits within maxChars. */
function trimFilesToFit(
  head: string, filesHead: string, kept: string[], more: string, moduleCut: string, maxChars: number,
): string {
  let result = `${[head, filesHead, ...kept.map((f) => `- ${f}`), more].join('\n')}\n${moduleCut}`;
  while (result.length > maxChars && kept.length > 0) {
    kept.pop();
    result = `${[head, filesHead, ...kept.map((f) => `- ${f}`), more].join('\n')}\n${moduleCut}`;
  }
  return result;
}

/** Format the pre-fetch block when module context IS present. */
function formatWithModuleText(
  head: string, filesHead: string, files: string[], moduleText: string,
  maxChars: number, totalDiscovered: number,
): string {
  const moduleBlock = ['MODULE KB RULES & KEY SYMBOLS:', moduleText].join('\n');
  const moduleCut = moduleBlock.length > 550 ? cutOnLineBoundary(moduleBlock, 550) : moduleBlock;
  const moreLineLen = totalDiscovered > 0 ? moreTemplate(999).length : 0;
  const reservedForModule = moduleCut.length + 1;
  const availableForFiles = maxChars - head.length - filesHead.length - 2 - reservedForModule - moreLineLen;
  const kept = availableForFiles > 0 ? filesWithin(files, availableForFiles) : [];
  const more = totalDiscovered > kept.length ? moreTemplate(totalDiscovered - kept.length) : '';
  return trimFilesToFit(head, filesHead, kept, more, moduleCut, maxChars);
}

/**
 * Format the pre-fetch block (<= maxChars).
 *
 * SA4E-445 AA6: the MODULE CONTEXT keeps a RESERVED room
 * (`MIN_MODULE_CONTEXT_CHARS`) — the file list shrinks instead.
 *
 * JJ8 fix: add "+N more files" notice when files are cut; cut module context
 * on line boundary to avoid mid-path/mid-JSON truncation.
 */
export function formatPrefetch(
  scope: string,
  files: string[],
  moduleText: string,
  maxChars: number,
  totalDiscovered: number,
): string {
  const head = `[PRE-FETCHED MODULE CONTEXT — ${scope} (Factor 13)]`;
  const filesHead = 'REAL FILES IN SCOPE (use the exact paths with read_code_block — do NOT call ls to rediscover):';
  if (!moduleText) return formatNoModuleText(head, filesHead, files, maxChars, totalDiscovered);
  return formatWithModuleText(head, filesHead, files, moduleText, maxChars, totalDiscovered);
}