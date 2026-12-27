/**
 * SA4E-445 lane D — Q7 + Q8 result patches, kept separate to respect the
 * 200-line file gate on tool-feedback-extension.ts.
 *
 * Q7: the SDK `ls` returns BARE entry names; rewrite them to full
 * workspace-relative paths so the model can paste them into `read_code_block`
 * without inventing directories.
 *
 * Q8: `code_search` is a backend MCP tool that does not know the worker's
 * `assignedScope`, so its hits are filtered/counted HERE in the extension.
 */
import * as path from 'node:path';
import { eventText } from './tool-feedback-enoent.js';
import { withinScope } from './scope-decision.js';
import { stripBatchSuffix } from '../peer/delegation-scope-batch.js';
import type { FeedbackResultEvent, FeedbackResultPatch } from './models/tool-feedback.js';

/**
 * Q7: rewrite the entry lines of a successful `ls` result to
 * `<workspace-relative-dir>/<entry>`. Truncation notices after the first
 * blank line are preserved verbatim. Returns undefined when there is
 * nothing to rewrite.
 */
export function lsFullPathPatch(workspaceRoot: string, e: FeedbackResultEvent): FeedbackResultPatch | undefined {
  const text = eventText(e);
  if (!text || text === '(empty directory)') return undefined;
  const raw = typeof e.input?.path === 'string' ? e.input.path : '.';
  const absDir = path.resolve(workspaceRoot, raw);
  const relDir = path.relative(workspaceRoot, absDir).split(path.sep).join('/');
  const cut = text.indexOf('\n\n');
  const head = cut < 0 ? text : text.slice(0, cut);
  const tail = cut < 0 ? '' : text.slice(cut);
  const mapped = head.split('\n')
    .map((l) => (l === '' || l.startsWith('[') || relDir === '' ? l : `${relDir}/${l}`))
    .join('\n');
  if (mapped === head) return undefined;
  return { content: [{ type: 'text', text: mapped + tail }] };
}

interface SearchBlock { lines: string[]; fileAbs?: string }

/** Split a `code_search` result into hit blocks; a block starts at a `[kind]` line. */
function splitSearchBlocks(text: string, workspaceRoot: string): SearchBlock[] {
  const blocks: SearchBlock[] = [];
  let cur: SearchBlock | undefined;
  for (const line of text.split('\n')) {
    if (line.startsWith('[')) {
      cur = { lines: [line] };
      blocks.push(cur);
    } else if (cur) {
      cur.lines.push(line);
      const m = /^ {2}File: (.+)$/.exec(line);
      if (m && !cur.fileAbs) cur.fileAbs = path.resolve(workspaceRoot, m[1].replace(/:\d+$/, ''));
    }
  }
  return blocks;
}

/**
 * Q8: count/filter `code_search` hits against the worker's assigned scope.
 * Returns undefined when there is no scope (coordinator/main tab — no
 * regression) or no parseable hits. Otherwise the patch always names
 * `matchesInScope`, including the "0 match in scope" case.
 */
export function codeSearchScopePatch(
  workspaceRoot: string,
  assignedScope: string | undefined,
  e: FeedbackResultEvent,
): FeedbackResultPatch | undefined {
  if (!assignedScope) return undefined;
  const text = eventText(e);
  if (!text || !text.includes('File:')) return undefined;
  // SA4E-445 Vòng 2.5: a BATCH scope carries an explicit file list ⇒ the
  // scope guard compares the BASE FOLDER (the suffix is not a path).
  const scopeAbs = path.resolve(workspaceRoot, stripBatchSuffix(assignedScope));
  const blocks = splitSearchBlocks(text, workspaceRoot);
  const total = blocks.length;
  if (total === 0) return undefined;
  const kept = blocks.filter((b) => b.fileAbs !== undefined && withinScope(scopeAbs, b.fileAbs));
  const body = kept.map((b) => b.lines.join('\n')).join('\n\n');
  const msg = kept.length === 0
    ? `[SCOPE CHECK] matchesInScope: 0 — no symbol matches inside "${assignedScope}/" (${total} out-of-scope hits suppressed). Do NOT cite out-of-scope files.`
    : `[SCOPE CHECK] matchesInScope: ${kept.length} of ${total} hits — out-of-scope hits suppressed. Only cite files inside "${assignedScope}/".\n\n${body}`;
  return { content: [{ type: 'text', text: msg }] };
}

/** Hard cap for `find`/`ls` results so a single listing never blows up a 32K context window. */
const LIST_OUTPUT_MAX_LINES = 120;
const LIST_OUTPUT_MAX_CHARS = 8000;

/** Cap oversized `find`/`ls` listings to prevent Turn-1 compaction that erases recent errors. */
export function listOutputCapPatch(e: FeedbackResultEvent, prior?: FeedbackResultPatch): FeedbackResultPatch | undefined {
  if (e.isError || (e.toolName !== 'find' && e.toolName !== 'ls')) return prior;
  const text = prior ? prior.content.map((c) => c.text).join('\n') : eventText(e);
  if (!text) return prior;
  const lines = text.split('\n');
  if (lines.length <= LIST_OUTPUT_MAX_LINES && text.length <= LIST_OUTPUT_MAX_CHARS) return prior;
  const kept: string[] = [];
  let chars = 0;
  for (const line of lines) {
    if (kept.length >= LIST_OUTPUT_MAX_LINES || (kept.length > 0 && chars + line.length + 1 > LIST_OUTPUT_MAX_CHARS)) break;
    kept.push(line);
    chars += line.length + 1;
  }
  const omitted = Math.max(0, lines.length - kept.length);
  const note = `\n\n[truncated: showing ${kept.length} of ${lines.length} lines (${omitted} omitted) — narrow path or pattern to see more]`;
  return { content: [{ type: 'text', text: kept.join('\n') + note }] };
}

// SA4E-445: the skeleton patches are re-exported here so the feedback
// extension keeps ONE import of its result patches (200-line file gate).
export { emptySkeletonPatch, skeletonResultPatch } from './empty-skeleton-patch.js';
