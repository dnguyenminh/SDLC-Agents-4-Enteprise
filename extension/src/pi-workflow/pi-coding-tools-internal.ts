/**
 * SA4E-445 A7 — the INTERNAL metadata filter for `grep` / `find`.
 *
 * The workspace holds metadata trees that are NOT project source:
 *   - `.pi/`        — the session transcripts, the findings index, the ledgers;
 *   - `.code-intel*` — the code-intelligence index (and its UAT copies).
 *
 * A worker that greps the workspace used to hit the old transcripts and
 * believed they were project code (UAT 2026-11-28: the grep results were
 * dominated by `.pi/sessions-backup-*`).
 */
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';

/** A path SEGMENT that belongs to the internal metadata. */
const INTERNAL_SEGMENT_RE = /(?:^|[\\/])\.(?:pi|code-intel[^\\/]*)(?:[\\/]|$)/i;

/** The text shown when every hit was internal metadata. */
export const EMPTY_INTERNAL_FILTERED_TEXT = 'No matches found in workspace source.';

/** True when the path points into the internal metadata. */
export function isInternalPath(candidate: string): boolean {
  return INTERNAL_SEGMENT_RE.test((candidate ?? '').trim());
}

/** True when a grep result line belongs to the internal metadata. */
export function isInternalGrepLine(line: string): boolean {
  const match = /^(.+?):\d+:/.exec((line ?? '').trim());
  return match ? isInternalPath(match[1]) : false;
}

/** True when a find result line belongs to the internal metadata. */
export function isInternalFindLine(line: string): boolean {
  const trimmed = (line ?? '').trim();
  return trimmed.length > 0 && isInternalPath(trimmed);
}

/** The result text without the internal metadata lines. */
export function filterInternalLines(text: string, isInternal: (line: string) => boolean): string {
  return (text ?? '').split('\n').filter((line) => !isInternal(line)).join('\n');
}

/** Remove the internal metadata lines from a tool result (in place). */
function stripInternalFromResult<T>(result: T, isInternal: (line: string) => boolean): T {
  const content = (result as { content?: Array<{ type?: string; text?: string }> })?.content;
  const first = content?.[0];
  if (first?.type !== 'text' || typeof first.text !== 'string') return result;
  first.text = filterInternalLines(first.text, isInternal) || EMPTY_INTERNAL_FILTERED_TEXT;
  return result;
}

/** Wrap a tool so its text result never exposes the internal metadata. */
export function withoutInternalDirs<T extends AgentTool>(tool: T, isInternal: (line: string) => boolean): T {
  const execute = tool.execute;
  const wrapped = async (
    toolCallId: string,
    params: never,
    signal?: AbortSignal,
    onUpdate?: never,
  ): Promise<AgentToolResult<unknown>> => {
    const result = await (execute as (...a: unknown[]) => Promise<AgentToolResult<unknown>>)(
      toolCallId,
      params,
      signal,
      onUpdate,
    );
    return stripInternalFromResult(result, isInternal);
  };
  return { ...tool, execute: wrapped as T['execute'] };
}
