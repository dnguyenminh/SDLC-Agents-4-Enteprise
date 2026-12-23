/**
 * SA4E-445 fix #7 — disk cross-check for file paths and line counts in final reports.
 *
 * Before emitting a final report that contains file paths and line numbers,
 * verify against actual disk:
 * - File not found → append `[UNVERIFIED: file not found on disk]`
 * - Line count mismatch → append `[UNVERIFIED: disk has N lines, claimed M]`
 * Fail-open: never silently drop content, only annotate.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { debugLog } from '../../debug-logger.js';

/** Result of a single file verification. */
export interface FileVerificationResult {
  filePath: string;
  claimedLines?: number;
  verified: boolean;
  warning?: string;
}

/** Verify a file path and optional line count against disk.
 * Tries multiple path variations: as-is, with src/ prefix, without src/ prefix. */
export function verifyFileOnDisk(
  workspaceRoot: string,
  filePath: string,
  claimedLines?: number
): FileVerificationResult {
  // Normalize path
  const normalized = filePath.replace(/\\/g, '/');
  
  // Try multiple path variations
  const pathsToTry = [
    normalized,
    path.join('src', normalized),
    normalized.replace(/^src[\/\\]/, ''),
  ];

  for (const tryPath of pathsToTry) {
    // Resolve relative to workspace root
    const absolute = path.isAbsolute(tryPath)
      ? tryPath
      : path.resolve(workspaceRoot, tryPath);

    // Security: ensure path is within workspace
    const wsRoot = fs.realpathSync(workspaceRoot);
    let absReal: string;
    try {
      absReal = fs.realpathSync(absolute);
    } catch {
      // Path doesn't exist - check if parent directory is within workspace
      const parentDir = path.dirname(absolute);
      try {
        const parentReal = fs.realpathSync(parentDir);
        if (!parentReal.startsWith(wsRoot)) {
          continue; // try next path
        }
      } catch {
        continue; // try next path
      }
      // Parent is within workspace but file doesn't exist
      continue; // try next path
    }
    if (!absReal.startsWith(wsRoot)) {
      continue; // try next path
    }

    // Check existence
    if (!fs.existsSync(absReal)) {
      continue; // try next path
    }

    // Check if it's a file (not directory)
    const stat = fs.statSync(absReal);
    if (!stat.isFile()) {
      continue; // try next path
    }

    // If line count claimed, verify
    if (claimedLines !== undefined && claimedLines > 0) {
      try {
        const content = fs.readFileSync(absReal, 'utf8');
        // Count lines - handle trailing newline correctly
        const actualLines = content.endsWith('\n') ? content.split('\n').length - 1 : content.split('\n').length;
        if (actualLines !== claimedLines) {
          return {
            filePath: normalized,
            claimedLines,
            verified: false,
            warning: `[UNVERIFIED: disk has ${actualLines} lines, claimed ${claimedLines}]`,
          };
        }
      } catch {
        // Fail-open on read error
        return {
          filePath: normalized,
          claimedLines,
          verified: true, // file exists, just couldn't verify lines
        };
      }
    }

    // Success - file exists and line count matches (or not claimed)
    return {
      filePath: normalized,
      claimedLines,
      verified: true,
    };
  }

  // None of the path variations worked
  // Determine the most appropriate error based on the first path
  const absolute = path.isAbsolute(normalized)
    ? normalized
    : path.resolve(workspaceRoot, normalized);
  const wsRoot = fs.realpathSync(workspaceRoot);
  try {
    const absReal = fs.realpathSync(absolute);
    if (!absReal.startsWith(wsRoot)) {
      return {
        filePath: normalized,
        claimedLines,
        verified: false,
        warning: '[UNVERIFIED: path outside workspace]',
      };
    }
    if (!fs.existsSync(absReal)) {
      return {
        filePath: normalized,
        claimedLines,
        verified: false,
        warning: '[UNVERIFIED: file not found on disk]',
      };
    }
    const stat = fs.statSync(absReal);
    if (!stat.isFile()) {
      return {
        filePath: normalized,
        claimedLines,
        verified: false,
        warning: '[UNVERIFIED: path is not a file]',
      };
    }
  } catch {
    // Path doesn't exist
  }
  return {
    filePath: normalized,
    claimedLines,
    verified: false,
    warning: '[UNVERIFIED: file not found on disk]',
  };
}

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

/** Verify all file claims in text and return annotated text with warnings appended. */
export function crossCheckAndAnnotate(workspaceRoot: string, text: string): string {
  if (!text || !workspaceRoot) return text;

  const claims = extractFileLineClaims(text);
  if (claims.length === 0) return text;

  // Group by file path to avoid duplicate warnings
  const byFile = new Map<string, { claimedLines?: number; lines: Set<number> }>();
  for (const claim of claims) {
    const existing = byFile.get(claim.filePath) ?? { claimedLines: claim.claimedLines, lines: new Set() };
    if (claim.claimedLines !== undefined) existing.claimedLines = claim.claimedLines;
    if (claim.line !== undefined) existing.lines.add(claim.line);
    byFile.set(claim.filePath, existing);
  }

  const warnings: string[] = [];
  for (const [filePath, data] of byFile) {
    const result = verifyFileOnDisk(workspaceRoot, filePath, data.claimedLines);
    if (!result.verified && result.warning) {
      warnings.push(`${result.warning} — ${filePath}`);
    } else if (data.lines.size > 0) {
      // Also verify specific line references exist (verifyFileOnDisk already tries multiple paths)
      // But we need to check line numbers specifically
      try {
        // Try multiple path resolutions to find the actual file
        const pathsToTry = [
          filePath,
          path.join('src', filePath),
          filePath.replace(/^src[\/\\]/, ''),
        ];
        let verified = false;
        for (const tryPath of pathsToTry) {
          const absPath = path.isAbsolute(tryPath)
            ? tryPath
            : path.resolve(workspaceRoot, tryPath.replace(/\\/g, '/'));
          const wsRoot = fs.realpathSync(workspaceRoot);
          try {
            const absReal = fs.realpathSync(absPath);
            if (absReal.startsWith(wsRoot) && fs.existsSync(absReal) && fs.statSync(absReal).isFile()) {
              const content = fs.readFileSync(absReal, 'utf8');
              const totalLines = content.endsWith('\n') ? content.split('\n').length - 1 : content.split('\n').length;
              for (const line of data.lines) {
                if (line > totalLines) {
                  warnings.push(`[UNVERIFIED: disk has ${totalLines} lines, claimed line ${line}] — ${filePath}`);
                }
              }
              verified = true;
              break;
            }
          } catch { /* try next path */ }
        }
        if (!verified && data.lines.size > 0) {
          // If no path worked, warn about the first path
          const absPath = path.isAbsolute(filePath)
            ? filePath
            : path.resolve(workspaceRoot, filePath.replace(/\\/g, '/'));
          try {
            const wsRoot = fs.realpathSync(workspaceRoot);
            const absReal = fs.realpathSync(absPath);
            if (absReal.startsWith(wsRoot) && fs.existsSync(absReal) && fs.statSync(absReal).isFile()) {
              const content = fs.readFileSync(absReal, 'utf8');
              const totalLines = content.endsWith('\n') ? content.split('\n').length - 1 : content.split('\n').length;
              for (const line of data.lines) {
                if (line > totalLines) {
                  warnings.push(`[UNVERIFIED: disk has ${totalLines} lines, claimed line ${line}] — ${filePath}`);
                }
              }
            }
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }
  }

  if (warnings.length === 0) return text;

  // Append warnings at the end of the text
  const uniqueWarnings = [...new Set(warnings)];
  return `${text}\n\n---\n**Disk Cross-Check Warnings:**\n${uniqueWarnings.map(w => `- ${w}`).join('\n')}`;
}

/** Convenience: verify a list of file paths with claimed line counts. */
export function verifyFilesBatch(
  workspaceRoot: string,
  files: Array<{ path: string; claimedLines?: number }>
): FileVerificationResult[] {
  return files.map(f => verifyFileOnDisk(workspaceRoot, f.path, f.claimedLines));
}