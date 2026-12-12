/**
 * SA4E-445 r25 (F2) — the EVIDENCE of the FORMAT-REPAIR turn.
 *
 * THE LIVE DEFECT (E2E run `preuat-qwen16k-r24`, worker `e698fab5`): the
 * 70% token-headroom brake aborted the exploration turn ⇒ the recovery ran the
 * FORMAT REPAIR turn. That turn received ONLY the file NAMES ⇒ the model had
 * no source in its context, re-emitted the raw tool-call XML and the whole
 * scope was lost (`[INCOMPLETE SYNTHESIS]` + `[SYSTEM-CHECK UNVERIFIED]`).
 *
 * THE FIX (ADDITIVE — NO guard is relaxed): the repair prompt now carries
 *   1. the EVIDENCE block of the forced turn (the files the worker really
 *      read + the session Temp-KB digest — `synthesisEvidenceBlock`), and
 *   2. the REAL source of the range the worker asked for in its raw XML
 *      (≤ 120 lines, ≤ 4.000 chars, read from disk inside the workspace).
 *
 * The repair is still ACCEPTED only when it is a valid report
 * (`needsVerifiedReport`) — the evidence makes the repair POSSIBLE, it never
 * makes an invalid report VALID.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { synthesisEvidenceBlock } from './worker-work-loop-merge.js';
import { parseRawToolCallArgs } from './worker-raw-tool-call-args.js';
import type { WorkerFinalResult, WorkerLoopSessionContext } from './worker-work-loop-types.js';

/** The max lines of the inlined source excerpt. */
export const REPAIR_EXCERPT_MAX_LINES = 120;

/** The max chars of the inlined source excerpt. */
export const REPAIR_EXCERPT_MAX_CHARS = 4000;

/** The evidence the repair prompt carries. */
export interface FormatRepairContext {
  /** The verified files + the session Temp-KB digest. */
  evidence: string;
  /** The REAL source of the range the worker asked for. */
  excerpt: string;
}

/** The absolute path of a worker file — INSIDE the workspace only. */
function safeAbsPath(workspaceRoot: string, filePath: string): string | undefined {
  const root = path.resolve(workspaceRoot);
  const abs = path.resolve(root, filePath);
  if (abs !== root && !abs.startsWith(root + path.sep)) return undefined;
  return abs;
}

/** The clamped line range of the excerpt (≤ `REPAIR_EXCERPT_MAX_LINES`). */
function clampRange(
  start: number | undefined,
  end: number | undefined,
  total: number,
): { from: number; to: number } {
  const from = Math.min(Math.max(1, start ?? 1), Math.max(1, total));
  const wanted = Math.max(from, end ?? from + 79);
  const to = Math.min(wanted, Math.min(total, from + REPAIR_EXCERPT_MAX_LINES - 1));
  return { from, to };
}

/**
 * The REAL source of the range the worker asked for (bounded).
 *
 * @returns the excerpt (empty when there is nothing safe to inline).
 */
export function readRequestedExcerpt(
  workspaceRoot: string | undefined,
  text: string | undefined,
): string {
  if (!workspaceRoot) return '';
  const args = parseRawToolCallArgs(text);
  if (!args.filePath) return '';
  const abs = safeAbsPath(workspaceRoot, args.filePath);
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return '';
  const lines = fs.readFileSync(abs, 'utf8').split('\n');
  const { from, to } = clampRange(args.startLine, args.endLine, lines.length);
  const excerpt = lines.slice(from - 1, to).join('\n');
  return excerpt.length > REPAIR_EXCERPT_MAX_CHARS ? excerpt.slice(0, REPAIR_EXCERPT_MAX_CHARS) : excerpt;
}

/** The evidence + the source excerpt of the repair turn. */
export function buildFormatRepairContext(
  result: WorkerFinalResult,
  sessionCtx?: WorkerLoopSessionContext,
): FormatRepairContext {
  return {
    evidence: synthesisEvidenceBlock(result, sessionCtx),
    excerpt: readRequestedExcerpt(sessionCtx?.workspaceRoot, result.text),
  };
}
