/**
 * SA4E-445 PHẦN 9 (CC2) — the HOST VERIFICATION of a worker's own conclusion.
 *
 * A conclusion written by the model is a CLAIM until the host checks it. This
 * module applies the SAME deterministic grounding rules as `submit_finding`
 * (the file exists, the line is in range, the line carries executable code)
 * but it NEVER writes to the verified-findings store — the compaction block is
 * a read-only digest, not a finding ledger.
 *
 * WHY A SEPARATE CHECK AND NOT `verifyFindingAgainstSource`:
 *   that function STAMPS the record (id, workerTabId, round, verifiedAt) and
 *   appends it to `verified-findings.json`. A conclusion read out of a worker's
 *   prose is not yet a finding — the worker may still be mid-work. The block
 *   must be able to say "this conclusion is NOT yet verified" instead of
 *   silently promoting it into the ledger.
 *
 * THE TWO GATES:
 *   1. the citation must point at a real file and a real line — a fabricated
 *      path is the failure mode that produced `kiro/src/api/.../server.ts`;
 *   2. the cited line must be INSIDE the range the worker actually read (the
 *      evidence ledger) — a worker cannot "conclude" about a line it never
 *      opened.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadLedger } from './evidence-ledger.js';
import { pathKey } from './worker-path-key.js';
import type { WorkerConclusion } from './models/worker-conclusion.js';

/** Why a conclusion was rejected. */
export type ConclusionRejectionReason =
  | 'file-missing'
  | 'line-out-of-range'
  | 'not-read'
  | 'comment-or-blank';

/** The verdict of ONE conclusion. */
export interface ConclusionVerdict {
  conclusion: WorkerConclusion;
  /** True when the citation holds (the conclusion may enter the block). */
  grounded: boolean;
  /** Why it was rejected (undefined when it is grounded). */
  reason?: ConclusionRejectionReason;
}

/** A line that carries no executable code. */
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\*\/|#)/;

/** True when the line is a comment or blank. */
function isCommentOrBlank(line: string): boolean {
  const trimmed = line.trim();
  return trimmed === '' || COMMENT_LINE.test(trimmed);
}

/** The ranges the worker really read, per file (the evidence ledger). */
function readRangesByFile(sessionId: string, workspaceRoot: string): Map<string, Array<[number, number]>> {
  const out = new Map<string, Array<[number, number]>>();
  let entries: Array<{ file?: string; lineStart?: number; lineEnd?: number }> = [];
  try {
    entries = loadLedger(sessionId, workspaceRoot).entries;
  } catch {
    return out;
  }
  for (const e of entries) {
    if (!e.file || e.lineStart === undefined || e.lineEnd === undefined) continue;
    const key = normalizePathKey(e.file);
    const list = out.get(key) ?? [];
    list.push([e.lineStart, e.lineEnd]);
    out.set(key, list);
  }
  return out;
}

/**
 * The comparison key of a workspace-relative path.
 *
 * SA4E-445 PHẦN 11 (EE9) — THE PATH SHAPE:
 *   the ledger stores the path as the tool received it (`./src/a.ts`,
 *   `src\a.ts`) while the worker writes its own shape in the conclusion —
 *   a raw comparison rejected a REAL citation as `not-read`.
 *
 * SA4E-445 PHẦN 12 (FF3) — ONE SHAPE FOR EVERYBODY:
 *   the old code stripped the `./` prefix BEFORE the backslashes were
 *   unified, so the Windows spelling (`.\src\a.ts`) kept its prefix and
 *   never matched `src/a.ts`. The key now comes from the ONE canonical
 *   helper (`worker-path-key.ts`) that the ledger uses too.
 */
export function normalizePathKey(file: string): string {
  return pathKey(file);
}

/**
 * The absolute path of a cited file — `undefined` when it escapes the workspace.
 *
 * SA4E-445 PHẦN 11 (EE9) — THE TRAVERSAL GUARD:
 *   `path.resolve(workspaceRoot, '../secrets.txt')` leaves the workspace; the
 *   verification must never read (nor hash) a file outside the repository.
 *
 * SA4E-445 PHẦN 12 (FF3) — THE `..` PREFIX:
 *   `rel.startsWith('..')` also rejected a legitimate file whose name starts
 *   with two dots (`..env`); only a REAL parent segment escapes the root.
 */
function resolveInsideWorkspace(workspaceRoot: string, file: string): string | undefined {
  try {
    const root = path.resolve(workspaceRoot);
    const abs = path.resolve(root, file);
    const rel = path.relative(root, abs);
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return undefined;
    return abs;
  } catch {
    return undefined;
  }
}

/**
 * True when the line falls inside one of the ranges the worker read.
 *
 * SA4E-445 PHẦN 12 (FF2) — THE FULL-FILE READ:
 *   a `read` without an `end_line` covers the WHOLE file (`end = 0`), so
 *   `line >= start && line <= end` was NEVER true and every conclusion into
 *   a file that was really read was rejected as `not-read`. `end <= 0`
 *   means "until the end of the file" (the same rule as the ledger hash).
 */
function wasRead(ranges: Array<[number, number]> | undefined, line: number): boolean {
  if (!ranges || !ranges.length) return false;
  return ranges.some(([start, end]) => line >= start && (end <= 0 || line <= end));
}

/** Reject a conclusion whose file does not exist on disk. */
function checkFile(workspaceRoot: string, conclusion: WorkerConclusion): ConclusionRejectionReason | undefined {
  try {
    const abs = resolveInsideWorkspace(workspaceRoot, conclusion.file_path);
    if (!abs) return 'file-missing';
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return 'file-missing';
    return undefined;
  } catch {
    return 'file-missing';
  }
}

/** Reject a conclusion whose line is out of range or carries no code. */
function checkLine(workspaceRoot: string, conclusion: WorkerConclusion): ConclusionRejectionReason | undefined {
  try {
    const abs = resolveInsideWorkspace(workspaceRoot, conclusion.file_path);
    if (!abs) return 'file-missing';
    const lines = fs.readFileSync(abs, 'utf8').split('\n');
    if (conclusion.line > lines.length || conclusion.line < 1) return 'line-out-of-range';
    if (isCommentOrBlank(lines[conclusion.line - 1] ?? '')) return 'comment-or-blank';
    return undefined;
  } catch {
    return 'file-missing';
  }
}

/** Verify ONE conclusion against the disk + the read coverage. */
export function verifyConclusion(
  workspaceRoot: string, ranges: Map<string, Array<[number, number]>>, conclusion: WorkerConclusion,
): ConclusionVerdict {
  const fileReason = checkFile(workspaceRoot, conclusion);
  if (fileReason) return { conclusion, grounded: false, reason: fileReason };
  const lineReason = checkLine(workspaceRoot, conclusion);
  if (lineReason) return { conclusion, grounded: false, reason: lineReason };
  if (!wasRead(ranges.get(normalizePathKey(conclusion.file_path)), conclusion.line)) {
    return { conclusion, grounded: false, reason: 'not-read' };
  }
  return { conclusion, grounded: true };
}

/**
 * Verify EVERY conclusion of a worker (the grounded ones come first, in the
 * order the worker wrote them).
 */
export function verifyConclusions(
  sessionId: string, workspaceRoot: string, conclusions: readonly WorkerConclusion[],
): ConclusionVerdict[] {
  const ranges = readRangesByFile(sessionId, workspaceRoot);
  return conclusions.map((c) => verifyConclusion(workspaceRoot, ranges, c));
}
