/**
 * SA4E-445 — an EMPTY `get_file_skeleton` result says why and what to do.
 *
 * LIVE EVIDENCE (Antigravity session 01a2a83a, OBPM): four `.java` files each
 * returned `[FOUND 0 SKELETON LINES | BUDGET_USED: 0 tokens]` with
 * `isError:false` — the engine has no skeleton for that language/file, but the
 * result read like "the file has no structure". The model spent a whole batch
 * before falling back to `read_code_block`. The engine stays untouched; the
 * result is rewritten HERE with the real file facts and the next step.
 *
 * `isError` is kept as-is on purpose: four parallel calls flagged as errors
 * would trip REPETITIVE_TOOL_FAILURE and stop the turn.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { eventText } from './tool-feedback-enoent.js';
import type { FeedbackResultEvent, FeedbackResultPatch } from './models/tool-feedback.js';

/** The engine's marker of a skeleton with no structure lines. */
const EMPTY_SKELETON_RE = /\bFOUND 0 SKELETON LINES\b/;

/** Line count of a workspace file (undefined when it is not a readable file). */
function lineCountOf(workspaceRoot: string, rel: string): number | undefined {
  try {
    const abs = path.resolve(workspaceRoot, rel);
    if (!fs.statSync(abs).isFile()) return undefined;
    return fs.readFileSync(abs, 'utf8').split('\n').length;
  } catch {
    return undefined; // missing/unreadable → the message says so
  }
}

/** The guidance text for one empty skeleton. */
function emptySkeletonText(rel: string, lines: number | undefined): string {
  const fact = lines === undefined
    ? `\`${rel}\` was NOT found as a file in the workspace — check the path with find/ls.`
    : `\`${rel}\` exists (${lines} lines), but the code-intel engine has no skeleton for this file/language (not indexed).`;
  return `EMPTY_SKELETON: get_file_skeleton returned 0 structure lines. ${fact} ` +
    'Do NOT call get_file_skeleton again for files of this kind — read the structure with ' +
    'read_code_block (start_line/end_line, ≤150 lines per call) or grep for declarations ' +
    '(e.g. "class |interface |public |function ").';
}

/**
 * Rewrite an empty `get_file_skeleton` result into actionable guidance.
 * @param workspaceRoot - the workspace root (file facts are read from disk)
 * @param e - the tool_result event
 * @returns the patch, or undefined when the result is not an empty skeleton
 */
export function emptySkeletonPatch(workspaceRoot: string, e: FeedbackResultEvent): FeedbackResultPatch | undefined {
  if (e.toolName !== 'get_file_skeleton' || e.isError) return undefined;
  if (!EMPTY_SKELETON_RE.test(eventText(e))) return undefined;
  const rel = String(e.input?.file_path ?? e.input?.path ?? '').trim();
  return { content: [{ type: 'text', text: emptySkeletonText(rel, lineCountOf(workspaceRoot, rel)) }] };
}

/**
 * Append `[file totalLines: N]` to a non-empty `get_file_skeleton` result so
 * the model does not need extra `read` calls just to learn the file length.
 * Fail-open: returns undefined when the file is missing/unreadable or already annotated.
 */
export function skeletonTotalLinesPatch(workspaceRoot: string, e: FeedbackResultEvent): FeedbackResultPatch | undefined {
  if (e.toolName !== 'get_file_skeleton' || e.isError) return undefined;
  const text = eventText(e);
  if (!text || EMPTY_SKELETON_RE.test(text) || /\[file totalLines:\s*\d+\]/.test(text)) return undefined;
  const rel = String(e.input?.file_path ?? e.input?.path ?? '').trim();
  if (!rel) return undefined;
  const lines = lineCountOf(workspaceRoot, rel);
  if (lines === undefined) return undefined;
  return { content: [{ type: 'text', text: `${text}\n[file totalLines: ${lines}]` }] };
}

/** Single entry point for `get_file_skeleton` result patches (empty or totalLines). */
export function skeletonResultPatch(workspaceRoot: string, e: FeedbackResultEvent): FeedbackResultPatch | undefined {
  return emptySkeletonPatch(workspaceRoot, e) ?? skeletonTotalLinesPatch(workspaceRoot, e);
}
