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
  const tableRowRegex = /^\s*\|\s*([^|]+?)\s*\|\s*[^|]*?\d+\s*lines?[^|]*\|/gim;
  for (const match of text.matchAll(tableRowRegex)) {
    const cell = match[1].trim();
    // Try to extract file path from first cell
    const fileMatch = cell.match(/([a-zA-Z0-9_.\-\/\\]+\.(?:ts|js|json|md|py|java|kt|go|rs|cs|php|rb|swift|cpp|c|h|hpp|css|scss|html|xml|yaml|yml|toml|ini|cfg|conf|txt|sql|sh|bat|ps1|dockerfile|gradle|maven|pom|lock))/);
    if (fileMatch) {
      // Try to find line count in the row
      const lineMatch = match[0].match(/(\d+)\s*lines?/i);
      if (lineMatch) {
        claims.push({ filePath: fileMatch[1], claimedLines: parseInt(lineMatch[1], 10) });
      } else {
        claims.push({ filePath: fileMatch[1] });
      }
    }
  }

  return claims;
}