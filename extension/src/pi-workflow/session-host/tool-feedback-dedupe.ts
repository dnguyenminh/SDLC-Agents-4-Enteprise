/**
 * A2 — dedupes repeated successful reads inside one turn. A repeated identical
 * `read` / `read_code_block` gets an "already read" pointer (tool-call ordinal)
 * instead of the full text, but only while the earlier result is still present
 * in the model context (eviction-safe) and the file is unchanged.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { debugLog } from '../../debug-logger';
import { ReadDedupeCache } from './read-dedupe-cache.js';
import { eventText } from './tool-feedback-enoent.js';
import { toolsWithCategory } from './tool-capability-registry.js';
import type { FeedbackResultEvent, FeedbackResultPatch, ReadRecord } from './models/tool-feedback.js';

/** Share of the recorded text that must survive eviction for the result to count as present. */
const LIVE_RATIO = 0.5;

interface ContextMessageLike { role?: string; toolCallId?: string; content?: unknown }

/** Tool names handled by the dedupe logic. */
export const DEDUPE_TOOLS: ReadonlySet<string> = toolsWithCategory('pathArgReader');

function pathOf(input: Record<string, unknown>): string {
  return String(input.path ?? input.file_path ?? '');
}

/** Turn-scoped read deduplication. */
export class ReadDedupe {
  private readonly cache: ReadDedupeCache;
  private ordinal = 0;
  private live: Set<string> | undefined;

  constructor(private readonly workspaceRoot: string) {
    this.cache = new ReadDedupeCache(workspaceRoot);
  }

  /** New turn: forget everything. */
  reset(): void {
    this.cache.reset();
    this.ordinal = 0;
    this.live = undefined;
  }

  /** Counts any finished tool call (stable "#N" reference) and invalidates written paths. */
  noteToolResult(e: FeedbackResultEvent): number {
    if (!e.isError && (e.toolName === 'write' || e.toolName === 'edit')) this.cache.invalidatePath(pathOf(e.input));
    return ++this.ordinal;
  }

  /** `context` handler: rebuilds the set of tool results still present with real (non-evicted) text. */
  observeContext(messages: ReadonlyArray<ContextMessageLike>): void {
    const live = new Set<string>();
    for (const [, rec] of this.cache.entries()) {
      const msg = messages.find((m) => m.role === 'toolResult' && m.toolCallId === rec.toolCallId);
      if (msg && !isEvictedStub(msg.content) && textLengthOf(msg.content) >= rec.textLength * LIVE_RATIO) {
        live.add(rec.toolCallId);
      }
    }
    this.live = live;
  }

  /** Returns the indicator for a repeated read, or records a first read and returns undefined. */
  handle(e: FeedbackResultEvent, ordinal: number): FeedbackResultPatch | undefined {
    if (e.isError || !DEDUPE_TOOLS.has(e.toolName)) return undefined;
    const prev = this.cache.lookup(e.toolName, e.input);
    if (prev && this.isReusable(e, prev)) return { content: [{ type: 'text', text: indicator(prev) }] };
    if (prev) this.cache.forget(e.toolName, e.input);
    this.remember(e, ordinal);
    return undefined;
  }

  private isReusable(e: FeedbackResultEvent, prev: ReadRecord): boolean {
    if (!this.live?.has(prev.toolCallId)) return false;
    try {
      return fs.statSync(path.resolve(this.workspaceRoot, prev.path)).mtimeMs === prev.mtimeMs;
    } catch (err) {
      debugLog(`[tool-feedback] stat failed for dedupe (${(err as NodeJS.ErrnoException).code ?? 'UNKNOWN'}); passthrough`);
      return false;
    }
  }

  private remember(e: FeedbackResultEvent, ordinal: number): void {
    const text = eventText(e);
    let mtimeMs = 0;
    try {
      mtimeMs = fs.statSync(path.resolve(this.workspaceRoot, pathOf(e.input))).mtimeMs;
    } catch (err) {
      debugLog(`[tool-feedback] stat failed; read not deduped (${(err as NodeJS.ErrnoException).code ?? 'UNKNOWN'})`);
      return;
    }
    this.cache.record(e.toolName, e.input, {
      toolCallId: e.toolCallId, ordinal, path: pathOf(e.input), lines: text.split('\n').length, textLength: text.length, mtimeMs,
    });
  }
}

function isEvictedStub(content: unknown): boolean {
  if (typeof content === 'string') return content.includes('[evicted tool_call_id=');
  if (!Array.isArray(content)) return false;
  return content.some((c: { text?: unknown }) => typeof c?.text === 'string' && c.text.includes('[evicted tool_call_id='));
}

function textLengthOf(content: unknown): number {
  if (typeof content === 'string') return content.length;
  if (!Array.isArray(content)) return 0;
  return content.reduce((n: number, c: { text?: unknown }) => n + (typeof c?.text === 'string' ? c.text.length : 0), 0);
}

function indicator(prev: ReadRecord): string {
  return `[ALREADY READ] ${prev.path} was read earlier in this turn (tool call #${prev.ordinal}, id ${prev.toolCallId}, ${prev.lines} lines). ` +
    'It is unchanged and still above in this conversation - use that result. ' +
    'To see other lines pass a different offset/limit or use read_code_block.';
}
