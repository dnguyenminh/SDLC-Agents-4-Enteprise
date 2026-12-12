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
 *
 * (The CONTENT verification lives in `report-write-guard-content.ts` and the
 * EDIT guard in `report-write-guard-edits.ts` — one concern per file.)
 */
import { guardReportContent, isReportLikePath } from './report-write-guard-content.js';
import { guardEdits, type EditPayload } from './report-write-guard-edits.js';

export { guardReportContent, isReportLikePath } from './report-write-guard-content.js';
export type { ReportWriteGuard } from './report-write-guard-content.js';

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
      // SA4E-445 Vòng 6.2 (HM3): the sanitizer may change the content WITHOUT
      // downgrading a verdict (a bare file / an unknown KB id) ⇒ the guard
      // must write the SANITIZED content, never the raw one.
      if (guard.downgraded === 0 && guard.content === content) return original(toolCallId, params, ...rest);
      const next = { ...p, content: guard.content };
      const result = await original(toolCallId, next as never, ...rest);
      return withNote((result ?? {}) as ToolResultLike, guard.note);
    },
  };
  return wrapped as unknown as T;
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
      const guarded = guardEdits(next, filePath, workspaceRoot, sessionId);
      if (!guarded.changed) return original(toolCallId, params, ...rest);
      const result = await original(toolCallId, next as never, ...rest);
      return withNote((result ?? {}) as ToolResultLike, guarded.notes.join(' | '));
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
