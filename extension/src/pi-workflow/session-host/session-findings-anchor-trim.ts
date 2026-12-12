/** Item-aware trimming for the grounded findings anchor (SA4E-445 JJ30). */

const ITEM_SEPARATOR = ' | ';
const IDS_LABEL = 'VALID KB IDS: ';
const ACCEPTED_LABEL = 'ACCEPTED FINDINGS: ';
/** SA4E-445 UAT-7e010c33 (U4): the REAL gaps (the LOWEST priority line). */
const UNSCANNED_LABEL = 'UNSCANNED DIRS (real): ';
/** The separator of the dir list (the dirs are a list, not KB ids). */
const DIR_SEPARATOR = ', ';

/** Render one optional anchor line without ever slicing an item. */
function itemLine(label: string, items: readonly string[]): string | undefined {
  return items.length > 0 ? `${label}${items.join(ITEM_SEPARATOR)}` : undefined;
}

/** Join present lines; an empty item list cannot leave a dangling label. */
function joinLines(...lines: readonly (string | undefined)[]): string {
  return lines.filter((line): line is string => line !== undefined).join('\n');
}

/** Keep the longest prefix of complete items that fits the line budget. */
function itemPrefix(
  label: string,
  items: readonly string[],
  maxLineChars: number,
  minimumItems: number,
): string[] {
  const kept: string[] = [];
  let lineChars = label.length;
  for (const item of items) {
    const separatorChars = kept.length > 0 ? ITEM_SEPARATOR.length : 0;
    const nextChars = lineChars + separatorChars + item.length;
    if (kept.length >= minimumItems && nextChars > maxLineChars) break;
    kept.push(item);
    lineChars = nextChars;
  }
  return kept;
}

/** Fit items on one additional line after the reserved lines. */
function fittingItems(
  reservedLines: readonly string[],
  label: string,
  items: readonly string[],
  maxChars: number,
  minimumItems = 0,
): string[] {
  const newlineChars = reservedLines.length > 0 ? 1 : 0;
  const maxLineChars = maxChars - reservedLines.join('\n').length - newlineChars;
  return itemPrefix(label, items, maxLineChars, minimumItems);
}

/** The UNSCANNED DIRS line (one line — the dir list, comma-separated). */
function unscannedLine(dirs: readonly string[]): string | undefined {
  return dirs.length > 0 ? `${UNSCANNED_LABEL}${dirs.join(DIR_SEPARATOR)}` : undefined;
}

/**
 * Preserve the date and accepted findings first. Valid ids use only the space
 * left by the complete accepted block; if that block itself needs trimming,
 * ids are omitted and at least one complete finding is retained.
 *
 * SA4E-445 UAT-7e010c33 (U4): the UNSCANNED DIRS line has the LOWEST
 * priority — it is the FIRST line dropped when the budget is tight (the real
 * gaps must never push the verified findings out of the anchor).
 */
export function trimGroundedAnchor(
  dateLine: string,
  idRows: readonly string[],
  acceptedRows: readonly string[],
  maxChars: number,
  unscannedDirs: readonly string[] = [],
): string {
  const idsLine = itemLine(IDS_LABEL, idRows);
  const acceptedLine = itemLine(ACCEPTED_LABEL, acceptedRows);
  const dirsLine = unscannedLine(unscannedDirs);
  const fullText = joinLines(dateLine, idsLine, acceptedLine, dirsLine);
  if (fullText.length <= maxChars) return fullText;
  const withoutDirs = joinLines(dateLine, idsLine, acceptedLine);
  if (withoutDirs.length <= maxChars) return withoutDirs;
  if (acceptedRows.length === 0) {
    const keptIds = fittingItems([dateLine], IDS_LABEL, idRows, maxChars);
    return joinLines(dateLine, itemLine(IDS_LABEL, keptIds));
  }
  const keptAccepted = fittingItems([dateLine], ACCEPTED_LABEL, acceptedRows, maxChars, 1);
  if (keptAccepted.length < acceptedRows.length) {
    return joinLines(dateLine, itemLine(ACCEPTED_LABEL, keptAccepted));
  }
  const keptIds = fittingItems([dateLine, acceptedLine!], IDS_LABEL, idRows, maxChars);
  return joinLines(dateLine, itemLine(IDS_LABEL, keptIds), acceptedLine);
}
