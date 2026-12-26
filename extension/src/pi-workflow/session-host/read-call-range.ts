/**
 * The file + line range of ONE read tool call — the single parser shared by
 * the repetitive-read guard and the evicted-reads tracker (both used to carry
 * their own copy with the same defect).
 *
 * LIVE EVIDENCE (2026-12-23): a whole-file `read({ path })` has no end line;
 * both copies defaulted it to 0 ⇒ `end < start` ⇒ the call was ignored, so 11
 * identical whole-file reads ran before any breaker reacted.
 */
import { toolsWithCategory } from './tool-capability-registry.js';

/** The tools whose args carry a file path (+ an optional line range). */
export const READ_TOOLS: ReadonlySet<string> = toolsWithCategory('pathArgReader');

/** The raw path + inclusive line range of one read call. */
export interface ReadCallRange {
  rawPath: string;
  start: number;
  end: number;
}

/**
 * The last requested line: explicit end → `offset + limit − 1` → EOF.
 * EOF is `MAX_SAFE_INTEGER`; `effectiveRange` clamps it to the real line count.
 */
function readEndOf(a: Record<string, unknown>, start: number): number {
  const explicit = Number(a.end_line ?? a.endLine ?? a.line_end ?? 0);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const limit = Number(a.limit ?? 0);
  if (Number.isFinite(limit) && limit > 0) return start + limit - 1;
  return Number.MAX_SAFE_INTEGER;
}

/**
 * Parse the read range of a tool call.
 * @param toolName the tool name (non-read tools return undefined)
 * @param args the raw tool-call arguments
 * @returns the path + range, or undefined when the call is not a valid read
 */
export function readCallRangeOf(toolName: string, args: unknown): ReadCallRange | undefined {
  if (!READ_TOOLS.has(toolName) || !args || typeof args !== 'object') return undefined;
  const a = args as Record<string, unknown>;
  const raw = a.file_path ?? a.path;
  if (typeof raw !== 'string' || raw.trim().length === 0) return undefined;
  const start = Number(a.start_line ?? a.startLine ?? a.line_start ?? a.offset ?? 1);
  const end = readEndOf(a, start);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  return { rawPath: raw, start, end };
}
