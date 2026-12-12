/**
 * SA4E-445 — splitting a too-big peer worker scope into smaller sub-scopes.
 *
 * SA4E-445 MỤC 2a — the split MUST NOT DROP the files of the ROOT of the
 * scope. The measured defect (session `6b8fcb54`): a folder with more than
 * ONE sub-folder was split into its sub-folders ONLY ⇒ every ROOT file
 * (`backend/src/modules/pega/expression/ExprOperators.ts` — 93 lines, a REAL
 * bug) was NEVER reviewed.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isSkippedScopeDir,
  listScopeCodeFiles,
  relScopePath,
  rootScopeCodeFiles,
} from './delegation-scope-files.js';
import { FILE_CHUNK_LINES } from './delegation-estimate-constants.js';

/**
 * Split a too-big scope into smaller sub-scopes: by subdirectory first, then
 * (leaf directory) by file, and a single oversized FILE by line ranges (P4).
 * Returns the original scope when it cannot be split further.
 */
export function splitScope(workspaceRoot: string, scope: string): string[] {
  const abs = path.join(workspaceRoot, scope);
  const entries = readEntries(abs);
  if (!entries) {
    // Not a listable directory — a file (or a bad path): line-range split.
    return lineRangeScopes(abs, scope);
  }
  const subdirs = entries.filter(
    (e) => e.isDirectory() && !isSkippedScopeDir(e.name),
  );
  if (subdirs.length > 1) {
    // MỤC 2a: the ROOT files come FIRST — they are real source files and the
    // sub-folder split used to drop them entirely.
    return [...rootFileScopes(workspaceRoot, abs), ...subdirs.map((e) => `${scope}/${e.name}`)];
  }
  return splitLeafDirectory(workspaceRoot, scope, abs);
}

/** Directory entries of a path (null when it cannot be listed). */
function readEntries(abs: string): fs.Dirent[] | null {
  try {
    return fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return null;
  }
}

/** The scopes of the ROOT files of a folder (one file = one worker scope). */
function rootFileScopes(workspaceRoot: string, abs: string): string[] {
  return rootScopeCodeFiles(abs).map((f) => relScopePath(workspaceRoot, f));
}

/** Leaf directory: split by CODE FILES (P4) — each file is one worker scope. */
function splitLeafDirectory(workspaceRoot: string, scope: string, abs: string): string[] {
  const files = listScopeCodeFiles(abs);
  if (files.length === 0) return [scope];
  if (files.length === 1) return lineRangeScopes(files[0]!, relScopePath(workspaceRoot, files[0]!));
  return files.map((f) => relScopePath(workspaceRoot, f));
}

/**
 * P4 (§11.7): split a single oversized FILE into line-range sub-scopes
 * (`path#L1-500`). Splitting a huge file's parent directory is useless —
 * the file itself is the bottleneck. Unreadable files stay whole (fail-open).
 */
function lineRangeScopes(absFile: string, relScope: string): string[] {
  let lineCount = 0;
  try {
    lineCount = fs.readFileSync(absFile, 'utf8').split('\n').length;
  } catch {
    return [relScope];
  }
  if (lineCount <= FILE_CHUNK_LINES) return [relScope];
  const chunks: string[] = [];
  for (let start = 1; start <= lineCount; start += FILE_CHUNK_LINES) {
    const end = Math.min(start + FILE_CHUNK_LINES - 1, lineCount);
    chunks.push(`${relScope}#L${start}-${end}`);
  }
  return chunks;
}
