/**
 * SA4E-445 fix #7 — verify a single file path and optional line count against disk.
 * Tries multiple path variations: as-is, with src/ prefix, without src/ prefix.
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

/** Convenience: verify a list of file paths with claimed line counts. */
export function verifyFilesBatch(
  workspaceRoot: string,
  files: Array<{ path: string; claimedLines?: number }>
): FileVerificationResult[] {
  return files.map(f => verifyFileOnDisk(workspaceRoot, f.path, f.claimedLines));
}