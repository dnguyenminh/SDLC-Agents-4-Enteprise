/**
 * SA4E-445 fix #7 — extract file paths and line claims from text.
 */
import * as path from 'node:path';

/** Extract file paths and line claims from text (patterns like `file.ts:123` or `file.ts (123 lines)`). */
export function extractFileLineClaims(text: string): Array<{ filePath: string; line?: number; claimedLines?: number }> {
  const claims: Array<{ filePath: string; line?: number; claimedLines?: number }> = [];

  // Pattern 1: `file.ts:123` (file with line number)
  const lineRefRegex = /([a-zA-Z0-9_.\-\/\\]+\.(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock)):(\d+)/g;
  for (const match of text.matchAll(lineRefRegex)) {
    claims.push({ filePath: match[1], line: parseInt(match[2], 10) });
  }

  // Pattern 2: `file.ts (123 lines)` or `file.ts - 123 lines`
  const lineCountRegex = /([a-zA-Z0-9_.\-\/\\]+\.(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock))\s*[\(\-]\s*(\d+)\s*lines?/gi;
  for (const match of text.matchAll(lineCountRegex)) {
    claims.push({ filePath: match[1], claimedLines: parseInt(match[2], 10) });
  }

  // Pattern 3: Table rows with file and line count columns (markdown tables)
  // Matches tables where header indicates line count (LOC, lines, line, total) and row has a number
  const tableRowRegex = /^\s*\|\s*([^|]+?)\s*\|\s*[^|]*?\d+\s*(?:lines?|line|loc|total|loc)?[^|]*\|/gim;
  for (const match of text.matchAll(tableRowRegex)) {
    const cell = match[1].trim();
    // Try to extract file path from first cell
    const fileMatch = cell.match(/([a-zA-Z0-9_.\-\/\\]+\.(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock))/);
    if (fileMatch) {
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