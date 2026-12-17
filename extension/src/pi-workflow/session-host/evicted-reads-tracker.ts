/**
 * SA4E-445 AA1 — the TRACKER of the read ranges that eviction removed.
 *
 * THE DEADLOCK (live, tab `01a4460a` #39/#45)
 * `session-eviction-hook.ts` replaced the result of `read_code_block` with
 * `[evicted tool_call_id=...]` — the file content left the live context.
 * The worker (correctly) re-read the file, and the REPEATED-READ guard
 * blocked it:
 *
 *   ⚠️ REPEATED_READ: auth-flows.ts:1-50 is already in your context
 *
 * The guard compared the EVIDENCE LEDGER (the coverage the worker read), but
 * the ledger still held the range while the CONTENT was gone. The worker was
 * trapped: it could not re-read what it had lost, so it died without a report.
 *
 * THE FIX (host-side, no prompt change)
 * When the eviction removes a read result, the host records the range. The
 * guard then allows EXACTLY ONE recovery read of that range — the content is
 * really gone, so the re-read is legitimate. A SECOND read is blocked again
 * (the content is back in the context by then).
 */
import type { Message } from '@earendil-works/pi-ai';
import { flattenContent } from '../transcript-compaction/messages.js';
import { pathKey } from '../peer/worker-path-key.js';
import type { LedgerEntry } from '../peer/evidence-ledger.js';

/** One read range that eviction removed from the live context. */
export interface EvictedReadRange {
  /** The normalized path (forward slashes, lower case). */
  filePath: string;
  startLine: number;
  endLine: number;
}

/** The evicted ranges per session (RAM only — the session purge clears them). */
const evictedReads = new Map<string, EvictedReadRange[]>();

/** The tools whose results carry a file path + a line range. */
const READ_TOOLS = new Set(['read', 'read_code_block']);

/** The tombstone marker the eviction writes over a tool result. */
const TOMBSTONE_PREFIX = '[evicted tool_call_id=';

/** Normalize a path for the comparison (forward slashes, no leading `./`). */
function normalizePath(p: string): string {
  // SA4E-445 PHẦN 12 (FF3): the canonical shape (one shape for every side).
  return pathKey(p);
}

/** The read args of one tool call (undefined for the other tools). */
interface ReadCallArgs {
  filePath: string;
  startLine: number;
  endLine: number;
}

/** Extract the read target of a tool call (path + inclusive line range). */
function readCallArgs(name: string, args: unknown): ReadCallArgs | undefined {
  if (!READ_TOOLS.has(name) || !args || typeof args !== 'object') return undefined;
  const a = args as Record<string, unknown>;
  const raw = a.file_path ?? a.path;
  if (typeof raw !== 'string' || raw.trim().length === 0) return undefined;
  const start = Number(a.start_line ?? a.startLine ?? 1);
  const end = Number(a.end_line ?? a.endLine ?? 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  return { filePath: normalizePath(raw), startLine: start, endLine: end };
}

/** The tool calls of the transcript (id → name + args). */
function toolCallMap(messages: ReadonlyArray<Message>): Map<string, { name: string; args: unknown }> {
  const map = new Map<string, { name: string; args: unknown }>();
  for (const msg of messages) {
    const content = (msg as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const blk of content) {
      const b = blk as { type?: string; id?: unknown; name?: unknown; arguments?: unknown };
      if (b?.type !== 'toolCall' || typeof b.id !== 'string') continue;
      map.set(b.id, { name: String(b.name ?? ''), args: b.arguments });
    }
  }
  return map;
}

/** True when the message content is an eviction tombstone. */
function isTombstone(msg: Message): boolean {
  const role = (msg as { role?: unknown }).role;
  if (role !== 'toolResult') return false;
  return flattenContent((msg as { content?: unknown }).content).trim().startsWith(TOMBSTONE_PREFIX);
}

/** The tool-call ids that were ALREADY tombstones before the eviction. */
function tombstonedIds(messages: ReadonlyArray<Message>): Set<string> {
  const out = new Set<string>();
  for (const msg of messages) {
    if (!isTombstone(msg)) continue;
    out.add(String((msg as { toolCallId?: unknown }).toolCallId ?? ''));
  }
  return out;
}

/** The ranges that the eviction removed between `before` and `after`. */
function evictedRanges(before: ReadonlyArray<Message>, after: ReadonlyArray<Message>): EvictedReadRange[] {
  const calls = toolCallMap(before);
  const alreadyTombstoned = tombstonedIds(before);
  const out: EvictedReadRange[] = [];
  for (const now of after) {
    if (!isTombstone(now)) continue;
    const id = String((now as { toolCallId?: unknown }).toolCallId ?? '');
    if (!id || alreadyTombstoned.has(id)) continue; // evicted in an EARLIER pass
    const call = calls.get(id);
    if (!call) continue;
    const target = readCallArgs(call.name, call.args);
    if (!target) continue;
    out.push(target);
  }
  return out;
}

/** Record the read ranges the eviction removed from the live context. */
export function markEvictedReads(
  sessionId: string | undefined,
  before: ReadonlyArray<Message>,
  after: ReadonlyArray<Message>,
): void {
  if (!sessionId) return;
  const ranges = evictedRanges(before, after);
  if (ranges.length === 0) return;
  const current = evictedReads.get(sessionId) ?? [];
  evictedReads.set(sessionId, [...current, ...ranges].slice(-200));
}

/**
 * SA4E-454 dot 8.6 Muc 1 — mark EVERY ledger file-read range as compacted out.
 *
 * LIVE EVIDENCE (worker `01a280f4`, qwen-text 32K): the worker read
 * `backend/src/index.ts`, went through TWO deep compactions, then re-read
 * `index.ts:98-130` (the lines it had legitimately LOST) — and the circuit
 * breaker killed it as a doom loop. After a compaction the whole ledger is no
 * longer live context, so every file-read range earns ONE recovery read.
 */
export function markCompactedReads(sessionId: string | undefined, entries: readonly LedgerEntry[]): void {
  if (!sessionId) return;
  const ranges: EvictedReadRange[] = [];
  for (const e of entries) {
    if (e.kind !== 'file-read') continue;
    const file = e.file;
    const start = Number(e.lineStart ?? 1);
    const endRaw = Number(e.lineEnd ?? 0);
    if (typeof file !== 'string' || file.length === 0) continue;
    // FF2: `end <= 0` means "until the end of the file" — a bounded marker keeps
    // the overlap math finite (a re-read of any range of it is legitimate).
    const end = endRaw > 0 ? endRaw : start + 1_000_000;
    if (!Number.isFinite(start) || end < start) continue;
    ranges.push({ filePath: normalizePath(file), startLine: start, endLine: end });
  }
  if (ranges.length === 0) return;
  const current = evictedReads.get(sessionId) ?? [];
  evictedReads.set(sessionId, [...current, ...ranges].slice(-200));
}

/** True when the requested range is inside (or overlaps) the evicted range. */
function overlaps(evicted: EvictedReadRange, start: number, end: number): boolean {
  return start <= evicted.endLine && end >= evicted.startLine;
}

/**
 * Consume ONE recovery read of an evicted range.
 * @returns true when the read is a legitimate recovery (the content was lost).
 */
export function consumeEvictedRead(
  sessionId: string | undefined,
  filePath: string,
  range: { start: number; end: number },
): boolean {
  if (!sessionId) return false;
  const list = evictedReads.get(sessionId);
  if (!list || list.length === 0) return false;
  const key = normalizePath(filePath);
  const idx = list.findIndex((r) => r.filePath === key && overlaps(r, range.start, range.end));
  if (idx === -1) return false;
  list.splice(idx, 1);
  if (list.length === 0) evictedReads.delete(sessionId);
  return true;
}

/** Forget the evicted ranges of a session (the session was purged). */
export function clearEvictedReads(sessionId: string): void {
  evictedReads.delete(sessionId);
}
