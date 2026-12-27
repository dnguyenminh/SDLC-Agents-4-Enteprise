/**
 * Models and zod schemas for the tool-feedback extension (GROUP A: A1/A2).
 * Tool inputs arrive from the model, so they are validated with safeParse.
 */
import { z } from 'zod';

/** Strips malformed leading `.` or `/` before a Windows drive letter (e.g. `.c:/foo` -> `c:/foo`). */
export function sanitizeToolPath(raw: string): string {
  return raw.trim().replace(/^[./\\]+([A-Za-z]:[/\\])/, '$1');
}

/** Input of the SDK `read` tool. */
export const ReadInputSchema = z.object({
  path: z.string().min(1).transform(sanitizeToolPath),
  offset: z.number().optional(),
  limit: z.number().optional(),
});

/** Input of the SDK `ls` tool. */
export const LsInputSchema = z.object({
  path: z.string().transform(sanitizeToolPath).optional(),
});

/**
 * Input of the `read_code_block` custom tool.
 *
 * SA4E-445 / A5: only `file_path` matters for the ENOENT guard, and the tool
 * accepts a call WITHOUT `end_line` — the line bounds must stay optional or
 * the guard would not recognise a real miss.
 */
export const ReadCodeBlockInputSchema = z.object({
  file_path: z.string().min(1).transform(sanitizeToolPath),
  start_line: z.number().optional(),
  end_line: z.number().optional(),
});

/** Minimal text part used by feedback handlers. */
export interface FeedbackTextPart { type: 'text'; text: string }

/** Structural subset of the SDK `tool_call` event. */
export interface FeedbackCallEvent {
  toolName: string;
  toolCallId: string;
  input: Record<string, unknown>;
}

/** Structural subset of the SDK `tool_result` event. */
export interface FeedbackResultEvent extends FeedbackCallEvent {
  content: ReadonlyArray<{ type: string; text?: string }>;
  isError: boolean;
}

/** Return shape of the `tool_result` handler. */
export interface FeedbackResultPatch {
  content: FeedbackTextPart[];
  isError?: boolean;
}

/** Return shape of the `tool_call` handler. */
export interface FeedbackBlock {
  block: true;
  reason: string;
}

/** Options of `createToolFeedbackExtension`. */
export interface ToolFeedbackOptions {
  workspaceRoot: string;
  /** True for peer workers (kept for telemetry; behavior is identical on all tiers). */
  isWorker?: boolean;
  /** SA4E-445 X6: the worker's assigned scope (reads outside it are blocked). */
  assignedScope?: string;
  /** SA4E-445 Vòng 2.5: the session id (the temp-KB key of the offloaded payload). */
  sessionId?: string;
  /**
   * SA4E-445 vá 4: the threshold of the tier (the dynamic `mem_search`
   * compaction). The payload gives way only when the chat + the payload cross
   * it — without it the legacy char threshold applies.
   */
  safeThresholdTokens?: number;
  /** Active session transcript path blocked by `isSelfTranscriptPath()`. */
  activeSessionPath?: string;
}

/** A successful read remembered for the current turn. */
export interface ReadRecord {
  toolCallId: string;
  ordinal: number;
  path: string;
  lines: number;
  textLength: number;
  mtimeMs: number;
}
