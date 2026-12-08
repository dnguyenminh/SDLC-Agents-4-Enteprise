/**
 * SA4E-445 D5 — EBV for the FINAL REPORT the coordinator writes.
 *
 * UAT (2026-11-26) root cause: `applyReportSanitizer` only ran on a WORKER's
 * reply. The coordinator wrote its final report with the plain `write` tool,
 * outside the EBV pipeline — so the report on disk carried a fabricated
 * `backend/src/agent/negotiation/negotiation-constants.ts` (the file does not
 * exist), wrong line numbers and claims like "read_code_block confirms" for a
 * tool call that never happened.
 *
 * This guard closes the hole at the ONLY place the report leaves the system:
 * the `write`/`edit` tools. A report-like markdown file is re-verified against
 * the REAL workspace; every CONFIRMED marker whose citation does not verify is
 * downgraded to UNVERIFIED and the model is told about it in the tool result.
 *
 * Scope: report-like markdown files only (the file NAME carries a report
 * token). Planning/user documents (BRD/FSD/TDD/STP/STC/UG/DPG/RLN) are NOT
 * guarded — they legitimately cite files that do not exist YET.
 *
 * SA4E-445 Vòng 6.2 (HM3): `sessionId` is OPTIONAL (backward compatible) and
 * ACTIVATES the session-scoped passes (`addSystemChecks()` + the unknown
 * KB-id check) of the write guard.
 */
import { sanitizeReport } from '../peer/report-sanitize.js';

/** File-name tokens that mark a markdown file as a VERDICT REPORT. */
const REPORT_TOKENS = ['report', 'finding', 'assessment', 'review', 'security', 'analysis', 'audit', 'verification'];

/** True when the written file is a report-like markdown document. */
export function isReportLikePath(filePath: string): boolean {
  const p = String(filePath ?? '').replace(/\\/g, '/').toLowerCase();
  if (!p.endsWith('.md')) return false;
  const base = p.slice(p.lastIndexOf('/') + 1);
  return REPORT_TOKENS.some((t) => base.includes(t));
}

/** The outcome of the report guard for one write. */
export interface ReportWriteGuard {
  /** The content that must be written (sanitized). */
  content: string;
  /** How many CONFIRMED markers were downgraded. */
  downgraded: number;
  /** The system note (empty when nothing was downgraded). */
  note: string;
}

/**
 * Re-verify a report before it is written.
 *
 * @param filePath the target path of the write
 * @param content the content the model wants to write
 * @param workspaceRoot the workspace the citations are verified against
 * @param sessionId the session key (activates the session-scoped passes)
 */
export function guardReportContent(filePath: string, content: string, workspaceRoot: string, sessionId?: string): ReportWriteGuard {
  if (!isReportLikePath(filePath) || !content) return { content, downgraded: 0, note: '' };
  const result = sanitizeReport(content, workspaceRoot, sessionId);
  if (result.downgraded === 0) return { content: result.text, downgraded: 0, note: '' };
  // The note must NOT contain the verdict token itself — otherwise a second
  // pass over the same file would "downgrade" the note.
  const note =
    `SYSTEM-CHECK: ${result.downgraded} confirmed marker(s) were downgraded to UNVERIFIED — ` +
    'the cited file/line/symbol does not exist in the workspace. Re-read the real file and fix the ' +
    'citation (or report the finding as UNVERIFIED).';
  return { content: `${result.text}\n\n> ${note}\n`, downgraded: result.downgraded, note };
}

/** Shape of the tool result the pi SDK returns. */
interface ToolResultLike {
  content?: Array<{ type?: string; text?: string }>;
  details?: unknown;
  isError?: boolean;
}

/** Append the system note to the tool result the model reads. */
function withNote(result: ToolResultLike, note: string): ToolResultLike {
  if (!note) return result;
  const content = Array.isArray(result.content) ? [...result.content] : [];
  const text = content.map((c) => c.text ?? '').join('\n');
  if (!text.includes(note)) {
    content.push({ type: 'text', text: `SYSTEM-CHECK: ${note}` });
  }
  return { ...result, content };
}

/** Minimal tool shape this guard wraps. */
interface GuardableTool {
  name?: string;
  execute: (...args: never[]) => unknown;
}

/**
 * Wrap a `write` tool so every report write is verified first.
 *
 * @param tool the original write tool definition
 * @param workspaceRoot the workspace the citations are verified against
 * @param sessionId the session key (activates the session-scoped passes)
 */
export function wrapWriteToolWithReportGuard<T extends GuardableTool>(tool: T, workspaceRoot: string, sessionId?: string): T {
  const original = tool.execute;
  const wrapped = {
    ...tool,
    execute: async (toolCallId: never, params: never, ...rest: never[]): Promise<unknown> => {
      const p = (params ?? {}) as { path?: unknown; content?: unknown };
      const filePath = typeof p.path === 'string' ? p.path : '';
      const content = typeof p.content === 'string' ? p.content : '';
      if (!filePath || !content) return original(toolCallId, params, ...rest);
      const guard = guardReportContent(filePath, content, workspaceRoot, sessionId);
      if (guard.downgraded === 0) return original(toolCallId, params, ...rest);
      const next = { ...p, content: guard.content };
      const result = await original(toolCallId, next as never, ...rest);
      return withNote((result ?? {}) as ToolResultLike, guard.note);
    },
  };
  return wrapped as unknown as T;
}

/** The `edit` payload this guard rewrites. */
interface EditPayload {
  path?: unknown;
  edits?: Array<{ newText?: unknown }>;
  newText?: unknown;
}

/** Guard every replaced fragment of one edit call; returns the notes. */
function guardEdits(
  next: EditPayload, filePath: string, workspaceRoot: string, sessionId?: string,
): string[] {
  const notes: string[] = [];
  if (Array.isArray(next.edits)) {
    next.edits = next.edits.map((e) => {
      if (typeof e?.newText !== 'string') return e;
      const guard = guardReportContent(filePath, e.newText, workspaceRoot, sessionId);
      if (guard.downgraded === 0) return e;
      notes.push(guard.note);
      return { ...e, newText: guard.content };
    });
  }
  if (typeof next.newText === 'string') {
    const guard = guardReportContent(filePath, next.newText, workspaceRoot, sessionId);
    if (guard.downgraded > 0) {
      notes.push(guard.note);
      (next as { newText?: string }).newText = guard.content;
    }
  }
  return notes;
}

/**
 * Wrap an `edit` tool: every replaced fragment of a report is verified first.
 *
 * The pi `edit` tool takes `{path, edits:[{oldText,newText}]}` (the legacy
 * `{path, oldText, newText}` form is normalized by the SDK, but both shapes
 * are handled here).
 */
export function wrapEditToolWithReportGuard<T extends GuardableTool>(tool: T, workspaceRoot: string, sessionId?: string): T {
  const original = tool.execute;
  const wrapped = {
    ...tool,
    execute: async (toolCallId: never, params: never, ...rest: never[]): Promise<unknown> => {
      const p = (params ?? {}) as EditPayload;
      const filePath = typeof p.path === 'string' ? p.path : '';
      if (!filePath || !isReportLikePath(filePath)) return original(toolCallId, params, ...rest);
      const next = { ...p };
      const notes = guardEdits(next, filePath, workspaceRoot, sessionId);
      if (notes.length === 0) return original(toolCallId, params, ...rest);
      const result = await original(toolCallId, next as never, ...rest);
      return withNote((result ?? {}) as ToolResultLike, notes.join(' | '));
    },
  };
  return wrapped as unknown as T;
}

/** Wrap the `write`/`edit` tools inside a tool list (other tools pass through). */
export function wrapReportWriteGuard<T extends GuardableTool>(
  tools: readonly T[],
  workspaceRoot: string,
  sessionId?: string,
): T[] {
  return tools.map((t) => {
    if (t.name === 'write') return wrapWriteToolWithReportGuard(t, workspaceRoot, sessionId);
    if (t.name === 'edit') return wrapEditToolWithReportGuard(t, workspaceRoot, sessionId);
    return t;
  });
}
