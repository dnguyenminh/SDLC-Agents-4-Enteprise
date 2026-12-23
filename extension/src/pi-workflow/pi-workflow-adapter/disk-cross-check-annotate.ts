/**
 * SA4E-445 fix #7 — cross-check all file claims in text and return annotated text with warnings appended.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { verifyFileOnDisk, FileVerificationResult } from './disk-cross-check-verify.js';
import { extractFileLineClaims } from './disk-cross-check-extract.js';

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