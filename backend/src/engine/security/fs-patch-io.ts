/**
 * SA4E-411 Wave 5 (Gap #5) — Real filesystem PatchIo: workspace containment via
 * resolveWorkspacePath, strict unified diff apply, atomic tmp+rename writes.
 */

import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { sha256Hex, type PatchIo } from './patch-protocol.js';
import { resolveWorkspacePath, SandboxViolationError } from './sandbox.js';

export class PatchDiffError extends Error {
  constructor(public readonly code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'PatchDiffError';
  }
}

interface HunkHeader { oldStart: number; oldCount: number; newStart: number; newCount: number; }
interface ParsedHunk { header: HunkHeader; lines: string[]; }
interface TrailingState { value: boolean; lastTag: '' | '+' | '-' | ' '; }

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function splitOriginal(content: string): { lines: string[]; trailingNewline: boolean } {
  if (content === '') return { lines: [], trailingNewline: true };
  const trailingNewline = content.endsWith('\n');
  return { lines: (trailingNewline ? content.slice(0, -1) : content).split('\n'), trailingNewline };
}

function parseHunkHeader(line: string): HunkHeader | null {
  const m = HUNK_RE.exec(line);
  if (!m) return null;
  return {
    oldStart: Number.parseInt(m[1], 10),
    oldCount: m[2] !== undefined ? Number.parseInt(m[2], 10) : 1,
    newStart: Number.parseInt(m[3], 10),
    newCount: m[4] !== undefined ? Number.parseInt(m[4], 10) : 1,
  };
}

function parseHunks(diff: string): ParsedHunk[] {
  const hunks: ParsedHunk[] = [];
  let current: ParsedHunk | null = null;
  for (const line of diff.replaceAll('\r\n', '\n').split('\n')) {
    const header = parseHunkHeader(line);
    if (header) { current = { header, lines: [] }; hunks.push(current); continue; }
    if (current) current.lines.push(line);
  }
  if (hunks.length === 0) throw new PatchDiffError('DIFF_NO_HUNKS', 'no unified diff hunks found');
  return hunks;
}

function consumeOrigLine(orig: string[], idx: number, expected: string, kind: string): number {
  if (idx >= orig.length || orig[idx] !== expected) {
    throw new PatchDiffError('DIFF_CONTEXT_MISMATCH', `${kind} mismatch at line ${idx + 1}`);
  }
  return idx + 1;
}

function applyHunkLine(
  line: string, orig: string[], idx: number, out: string[],
  counts: { oldSeen: number; newSeen: number; header: HunkHeader }, trailing: TrailingState,
): number {
  if (line === '\\ No newline at end of file') {
    if (trailing.lastTag === '+') trailing.value = false;
    else if (trailing.lastTag === '-') trailing.value = true;
    return idx;
  }
  if (line === '' && counts.oldSeen === counts.header.oldCount && counts.newSeen === counts.header.newCount) return idx;
  const tag = line === '' ? ' ' : line[0];
  const text = line === '' ? '' : line.slice(1);
  if (tag === '+') { out.push(text); counts.newSeen += 1; trailing.lastTag = '+'; return idx; }
  if (tag === '-') { counts.oldSeen += 1; trailing.lastTag = '-'; return consumeOrigLine(orig, idx, text, 'deletion'); }
  if (tag === ' ') {
    const next = consumeOrigLine(orig, idx, text, 'context');
    out.push(text); counts.oldSeen += 1; counts.newSeen += 1; trailing.lastTag = ' '; return next;
  }
  throw new PatchDiffError('DIFF_INVALID_LINE', `unexpected hunk prefix ${JSON.stringify(tag)}`);
}

function applyOneHunk(orig: string[], origIdx: number, hunk: ParsedHunk, out: string[], trailing: TrailingState): number {
  const { oldStart, oldCount, newCount } = hunk.header;
  const target = oldCount === 0 ? Math.min(oldStart, orig.length) : oldStart - 1;
  if (target < origIdx || target > orig.length) throw new PatchDiffError('DIFF_HUNK_OUT_OF_RANGE', `hunk at line ${oldStart}`);
  for (let i = origIdx; i < target; i += 1) out.push(orig[i]);
  let cursor = target;
  const counts = { oldSeen: 0, newSeen: 0, header: hunk.header };
  for (const line of hunk.lines) cursor = applyHunkLine(line, orig, cursor, out, counts, trailing);
  if (counts.oldSeen !== oldCount || counts.newSeen !== newCount) {
    throw new PatchDiffError('DIFF_HUNK_COUNT_MISMATCH', `expected -${oldCount}/+${newCount}, got -${counts.oldSeen}/+${counts.newSeen}`);
  }
  return cursor;
}

/** Apply a standard unified diff strictly in memory, rejecting any context mismatch. */
export function applyUnifiedDiff(original: string, diff: string): string {
  const { lines: orig, trailingNewline } = splitOriginal(original);
  const hunks = parseHunks(diff);
  const out: string[] = [];
  const trailing: TrailingState = { value: trailingNewline, lastTag: '' };
  let cursor = 0;
  for (const hunk of hunks) cursor = applyOneHunk(orig, cursor, hunk, out, trailing);
  for (let i = cursor; i < orig.length; i += 1) out.push(orig[i]);
  return out.length === 0 ? '' : out.join('\n') + (trailing.value ? '\n' : '');
}

function assertContainedAbsolute(workspaceRoot: string, absolutePath: string): string {
  const rootReal = fs.realpathSync(workspaceRoot);
  const rel = path.relative(rootReal, absolutePath).replaceAll('\\', '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new SandboxViolationError('SYMLINK_ESCAPE_FORBIDDEN', absolutePath);
  }
  try {
    fs.lstatSync(path.join(rootReal, rel));
    return resolveWorkspacePath(rootReal, rel);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    const parent = path.posix.dirname(rel);
    const parentReal = parent === '.' ? rootReal : resolveWorkspacePath(rootReal, parent);
    return path.join(parentReal, path.basename(rel));
  }
}

function atomicWriteUtf8(targetPath: string, content: string): void {
  const tmpPath = path.join(path.dirname(targetPath), `.${path.basename(targetPath)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`);
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try { fs.rmSync(tmpPath, { force: true }); } catch { /* best-effort cleanup */ }
    throw err;
  }
}

/** Real disk-backed PatchIo with workspace containment and atomic tmp+rename writes. */
export function createFsPatchIo(workspaceRoot: string, workspaceId = 'default'): PatchIo {
  return {
    workspaceId,
    workspaceRoot,
    fileExists: async (abs) => fs.existsSync(assertContainedAbsolute(workspaceRoot, abs)),
    readContent: async (abs) => fs.readFileSync(assertContainedAbsolute(workspaceRoot, abs), 'utf8'),
    sha256: sha256Hex,
    applyDiff: applyUnifiedDiff,
    writeContent: async (abs, content) => atomicWriteUtf8(assertContainedAbsolute(workspaceRoot, abs), content),
  };
}
