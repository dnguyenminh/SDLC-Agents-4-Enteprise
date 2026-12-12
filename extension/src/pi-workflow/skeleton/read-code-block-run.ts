/** SA4E-445 — read_code_block runtime execution (moved from read-code-block-tool.ts). */

import { resolveWorkspaceFile } from '../../pi-agent/context-retrieval/workspace-path-resolver.js';
import { formatListing, listNearestExistingDir } from '../parent-dir-listing.js';
import { suggestExistingPaths } from '../path-suggestion.js';
import type { SymbolLocator } from './symbol-locator.ts';
import { formatReadContent } from './read-code-block-format.js';

/** Hard cap — never a whole-file read (mirrors read_method MAX_SLICE_LINES). */
export const MAX_READ_CODE_BLOCK_LINES = 800;

/** Read envelope type. */
export type ReadCodeBlockEnvelope =
  | { status: 'ok'; filePath: string; startLine: number; endLine: number; content: string;
      indexFresh: boolean; reindexed: boolean; totalLines: number; hasMore: boolean; indexed: boolean }
  | { status: 'error'; code: 'INVALID_ARGS' | 'PATH_OUTSIDE_WORKSPACE' | 'FILE_NOT_FOUND'; message: string };

/** fileMeta result shape (null on any locator failure) — SA4E-445 freshness contract. */
type FileMeta = NonNullable<Awaited<ReturnType<SymbolLocator['fileMeta']>>>;

/** Validate read_code_block arguments. */
function validateReadCodeBlockArgs(params: unknown): { file_path: string; startLine: number; endLine: number } | { code: 'INVALID_ARGS' | 'PATH_OUTSIDE_WORKSPACE' | 'FILE_NOT_FOUND'; message: string } {
  const args = (params ?? {}) as { file_path?: unknown; start_line?: unknown; end_line?: unknown };
  const filePath = typeof args.file_path === 'string' ? args.file_path.trim() : '';
  const startLine = Number(args.start_line);
  const endLine = Number(args.end_line);
  if (!filePath || !Number.isFinite(startLine) || !Number.isFinite(endLine) || startLine < 1) return { code: 'INVALID_ARGS', message: 'file_path, start_line (>=1) and end_line are required.' };
  return { file_path: filePath, startLine, endLine };
}

/** Resolve file path to absolute path, handling ambiguity. */
function resolveExistingOrCandidate(workspaceRoot: string, filePath: string):
  | { absolute: string; effectivePath: string }
  | { ambiguous: string[] }
  | null {
  const resolution = resolveWorkspaceFile(workspaceRoot, filePath);
  if (resolution.kind === 'found') return resolution.file;
  if (resolution.kind === 'rejected') return null;
  if (resolution.kind === 'ambiguous') return { ambiguous: resolution.candidates };
  if (resolution.kind === 'missing') return { absolute: resolution.absolute, effectivePath: filePath };
  return null;
}

/** Build a "missing file" error message with real listing. */
function buildMissingFileMessage(workspaceRoot: string, filePath: string, absolute: string): string {
  const listing = formatListing(listNearestExistingDir(workspaceRoot, absolute));
  const similar = suggestExistingPaths(workspaceRoot, absolute);
  const didYouMean = similar.length > 0 ? ` Did-you-mean: ${similar.join(', ')}.` : '';
  return `ENOENT: "${filePath}" does not exist (not a permissions/IO error). ${listing}${didYouMean} Copy an exact path from the listing or Did-you-mean and call read_code_block again.`;
}

/** Read file content, return null on failure. */
function readFileContent(absolutePath: string): string | null {
  try { return require('node:fs').readFileSync(absolutePath, 'utf8'); } catch { return null; }
}

/** Compute sha256 hash of file content. */
function fileSha256(content: string): string { return require('node:crypto').createHash('sha256').update(content).digest('hex'); }

/** Strip trailing empty line from array. */
function stripTrailingEmptyLine(rawLines: string[]): string[] {
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') return rawLines.slice(0, -1);
  return rawLines;
}

/**
 * 1-based inclusive slice clamped to file length + hard cap.
 *
 * SA4E-445 JJ24: the last line really returned is
 * `min(end_line, from + maxLines - 1, lines.length)` — the hard cap
 * (`MAX_READ_CODE_BLOCK_LINES`) clamps it exactly like the file length does,
 * so a file longer than the cap still reports the lines that follow.
 */
function sliceLines(lines: string[], from: number, endLine: number, maxLines: number, actualTotalLines: number): string[] {
  const to = Math.max(from, Math.min(endLine, from + maxLines - 1, actualTotalLines));
  return lines.slice(from - 1, to);
}

/** Full read pipeline — validate → contained read → freshness → slice. Never throws. */
export async function runReadCodeBlock(
  workspaceRoot: string,
  locator: import('./symbol-locator.ts').SymbolLocator,
  params: unknown
): Promise<ReadCodeBlockEnvelope> {
  const v = validateReadCodeBlockArgs(params);
  if ('code' in v) return { status: 'error', code: v.code, message: v.message };
  const target = resolveReadTarget(workspaceRoot, v);
  if ('status' in target) return target;
  const content = readFileContent(target.absolute);
  if (!content) return { status: 'error', code: 'FILE_NOT_FOUND', message: buildMissingFileMessage(workspaceRoot, v.file_path, target.absolute) };
  return await buildReadEnvelope(workspaceRoot, locator, v, target, content);
}

/** Resolve the requested path to a file or an error envelope (never throws). */
function resolveReadTarget(
  workspaceRoot: string, range: { file_path: string }
): { absolute: string; effectivePath: string } | ReadCodeBlockEnvelope {
  const r = resolveExistingOrCandidate(workspaceRoot, range.file_path);
  if (!r) return { status: 'error', code: 'PATH_OUTSIDE_WORKSPACE', message: `Path is outside the workspace root: ${range.file_path}` };
  if ('ambiguous' in r) return { status: 'error', code: 'FILE_NOT_FOUND', message: `Ambiguous path "${range.file_path}" matches multiple workspace files: ${r.ambiguous.join(', ')}. Pass one of those exact paths.` };
  return r;
}

/** fileMeta read (null on failure) → stale reindex → slice envelope. */
async function buildReadEnvelope(
  workspaceRoot: string,
  locator: import('./symbol-locator.ts').SymbolLocator,
  range: { file_path: string; startLine: number; endLine: number },
  target: { absolute: string; effectivePath: string },
  content: string,
): Promise<ReadCodeBlockEnvelope> {
  const sha = fileSha256(content);
  const meta = await readFileMeta(locator, target.effectivePath);
  const indexed = !meta || meta.found;
  if (!indexed) locator.reindex().catch(() => false);
  const reindexed = await reindexWhenStale(locator, meta, sha);
  return buildOkEnvelope(range, target, content, { meta, sha, indexed, reindexed });
}

/** Read fileMeta for the path; null when the locator fails (never throws). */
async function readFileMeta(locator: SymbolLocator, effectivePath: string): Promise<FileMeta | null> {
  try { return await locator.fileMeta(effectivePath); } catch { return null; }
}

/** Re-index only when the index entry is stale; false on failure. */
async function reindexWhenStale(locator: SymbolLocator, meta: FileMeta | null, sha: string): Promise<boolean> {
  if (!meta || !meta.found || meta.content_hash === sha) return false;
  return locator.reindex().catch(() => false);
}

/** The success envelope after the freshness check + the clamped slice. */
function buildOkEnvelope(
  range: { file_path: string; startLine: number; endLine: number },
  target: { absolute: string; effectivePath: string },
  content: string,
  state: { meta: FileMeta | null; sha: string; indexed: boolean; reindexed: boolean },
): ReadCodeBlockEnvelope {
  const lines = stripTrailingEmptyLine(content.split('\n'));
  const actualTotalLines = lines.length;
  const from = Math.max(1, range.startLine);
  const slice = sliceLines(lines, from, range.endLine, MAX_READ_CODE_BLOCK_LINES, actualTotalLines);
  // SA4E-445 JJ24: `to` is the LAST line really returned — NOT the requested
  // `end_line` (the request may be past EOF or beyond the hard cap), so
  // `hasMore` reflects the lines that are REALLY left.
  const to = from + slice.length - 1;
  return {
    status: 'ok',
    filePath: target.effectivePath,
    startLine: from,
    endLine: to,
    content: formatReadContent(slice, from, to, actualTotalLines),
    indexFresh: !state.meta || (state.meta.found && state.meta.content_hash === state.sha),
    reindexed: state.reindexed,
    totalLines: actualTotalLines,
    hasMore: to < actualTotalLines,
    indexed: state.indexed,
  };
}