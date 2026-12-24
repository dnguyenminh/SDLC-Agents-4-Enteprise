/**
 * SA4E-445 fix #7 — extract file paths and line claims from text.
 */
import * as path from 'node:path';

/**
 * SA4E-445 Contract C — FUTURE-PLAN GUARD.
 *
 * A file mentioned as a PLAN ("will create file `drawio-routing.ts`", "sẽ tạo …",
 * "proposed new file", a "**Planned files:**" table) does NOT exist yet BY
 * DESIGN — labeling it `[UNVERIFIED: file not found on disk]` is a FALSE
 * claim about the report. Only files ASSERTED to exist are verified. A claim
 * whose preceding context (~80 chars) announces future intent is skipped.
 *
 * The tail `[^\w]*$` lets markdown punctuation (`:`, `` ` ``, `**`) sit
 * between the intent phrase and the file reference. Filler words (a/an/the/
 * new/file/module/…) are allowed between the verb and the reference so
 * "will create FILE X.ts" matches like "will create X.ts".
 */
const FUTURE_INTENT_RE =
  /(?:will\s+(?:create|add|write|generate|make|produce|introduce|implement|split|extract|move|rename|remove|delete)(?:\s+(?:a|an|the|new|file|module|component|script|entry|point|doc|docs|test))*|s\u1ebd\s+(?:t\u1ea1o|th\u00eam|vi\u1ebft)|t\u1ea1o\s+m\u1edbi|plan(?:s|ned)?\s+to\s+(?:create|add|write)|(?:planned|proposed|future)\s+(?:new\s+)?(?:files?|modules?|components?|scripts?)|new\s+(?:files?|modules?|components?)\s*:|plan\s*:|##\s*(?:plan|planned|future|proposed|new files?|new modules?|new components?|new scripts?).*|proposed\s+(?:new\s+)?(?:file|module|component)|to\s+be\s+(?:created|added|written)|next\s+step\s*:?|s\u1ebd\s+vi\u1ebft\s+m\u1edbi)[^\w]*$/i;

/** True when the text right before `index` announces a FUTURE action (plan item, not an existing file). */
function isFuturePlanContext(text: string, index: number): boolean {
  const start = Math.max(0, index - 80);
  const prefix = text.slice(start, index);
  if (FUTURE_INTENT_RE.test(prefix)) return true;
  // TABLE/SECTION case: the announcement sits ABOVE the table structure —
  // the header row + separator contain WORD chars, so the inline window
  // (`[^\w]*$`) cannot reach across them. Check the last lines individually
  // (a trimmed line re-anchors `$` to the line end).
  const lines = prefix.split('\n');
  for (let i = Math.max(0, lines.length - 4); i < lines.length; i++) {
    if (FUTURE_INTENT_RE.test(lines[i].trim())) return true;
  }
  return false;
}

/** Extract file paths and line claims from text (patterns like `file.ts:123` or `file.ts (123 lines)`). */
export function extractFileLineClaims(text: string): Array<{ filePath: string; line?: number; claimedLines?: number }> {
  const claims: Array<{ filePath: string; line?: number; claimedLines?: number }> = [];

  // Pattern 1: `file.ts:123` (file with line number)
  const lineRefRegex = /([a-zA-Z0-9_.\-\/\\]+\.(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock)):(\d+)/g;
  for (const match of text.matchAll(lineRefRegex)) {
    if (match.index !== undefined && isFuturePlanContext(text, match.index)) continue;
    claims.push({ filePath: match[1], line: parseInt(match[2], 10) });
  }

  // Pattern 2: `file.ts (123 lines)` or `file.ts - 123 lines`
  const lineCountRegex = /([a-zA-Z0-9_.\-\/\\]+\.(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock))\s*[\(\-]\s*(\d+)\s*lines?/gi;
  for (const match of text.matchAll(lineCountRegex)) {
    if (match.index !== undefined && isFuturePlanContext(text, match.index)) continue;
    claims.push({ filePath: match[1], claimedLines: parseInt(match[2], 10) });
  }

  // Pattern 3: Table rows with file and line count columns (markdown tables)
  // Matches tables where header indicates line count (LOC, lines, line, total) and row has a number
  const tableRowRegex = /^\s*\|\s*([^|]+?)\s*\|\s*[^|]*?\d+\s*(?:lines?|line|loc|total|loc)?[^|]*\|/gim;
  for (const match of text.matchAll(tableRowRegex)) {
    const cell = match[1].trim();
    // Try to extract file path from first cell
    const fileMatch = cell.match(/([a-zA-Z0-9_.\-\/\\]+\.(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock))/);
    if (fileMatch && match.index !== undefined
      && !isFuturePlanContext(text, match.index) // plan announced BEFORE the row
      && !FUTURE_INTENT_RE.test(cell.slice(0, Math.max(0, cell.indexOf(fileMatch[1])))) // plan INSIDE the cell
    ) {
      // Try to find line count in the row - look for a standalone number that could be LOC
      const rowText = match[0];
      // Look for patterns like | **499** | or | 499 | or | ~405 |
      const locMatch = rowText.match(/\|\s*(?:`{0,2})(\d{1,6})(?:`{0,2})\s*\||\|\s*[~]?(\d{1,6})\s*\|/i);
      if (locMatch) {
        const claimedLines = parseInt(locMatch[1] || locMatch[2], 10);
        // Sanity check: reasonable LOC range
        if (claimedLines > 0 && claimedLines < 10000) {
          claims.push({ filePath: fileMatch[1], claimedLines });
        }
      } else {
        claims.push({ filePath: fileMatch[1] });
      }
    }
  }

  return claims;
}