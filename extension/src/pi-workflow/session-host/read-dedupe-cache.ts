/**
 * Per-turn cache of successful `read` / `read_code_block` calls (A2).
 * A repeated identical call gets a pointer to the earlier result instead of the full text.
 */
import * as path from 'node:path';
import { sanitizeToolPath, type ReadRecord } from './models/tool-feedback.js';

/** Normalized absolute path key (slashes unified, case-folded). */
export function normalizePathKey(workspaceRoot: string, p: string): string {
  const unified = sanitizeToolPath(p).replace(/\\/g, '/');
  return path.resolve(workspaceRoot, unified).replace(/\\/g, '/').toLowerCase();
}

/** Builds the cache key for a read-type call, or undefined when input is unusable. */
export function buildReadKey(workspaceRoot: string, toolName: string, input: Record<string, unknown>): string | undefined {
  if (toolName === 'read' && typeof input.path === 'string') {
    return `read|${normalizePathKey(workspaceRoot, input.path)}|${String(input.offset ?? '')}|${String(input.limit ?? '')}`;
  }
  if (toolName === 'read_code_block' && typeof input.file_path === 'string') {
    return `rcb|${normalizePathKey(workspaceRoot, input.file_path)}|${String(input.start_line)}|${String(input.end_line)}`;
  }
  return undefined;
}

/** Turn-scoped record store; `reset()` is called at agent_start. */
export class ReadDedupeCache {
  private readonly records = new Map<string, ReadRecord>();

  constructor(private readonly workspaceRoot: string) {}

  /** Previous successful result for the same call, if any. */
  lookup(toolName: string, input: Record<string, unknown>): ReadRecord | undefined {
    const key = buildReadKey(this.workspaceRoot, toolName, input);
    return key ? this.records.get(key) : undefined;
  }

  /** Remembers a successful read. */
  record(toolName: string, input: Record<string, unknown>, rec: ReadRecord): void {
    const key = buildReadKey(this.workspaceRoot, toolName, input);
    if (key) this.records.set(key, rec);
  }

  /** Drops one record (stale mtime, evicted result). */
  forget(toolName: string, input: Record<string, unknown>): void {
    const key = buildReadKey(this.workspaceRoot, toolName, input);
    if (key) this.records.delete(key);
  }

  /** Drops every record for `p` (after write/edit). */
  invalidatePath(p: string): void {
    const norm = normalizePathKey(this.workspaceRoot, p);
    for (const [key, rec] of this.records) {
      if (normalizePathKey(this.workspaceRoot, rec.path) === norm) this.records.delete(key);
    }
  }

  /** Clears the cache (new turn). */
  reset(): void {
    this.records.clear();
  }

  /** All recorded tool-call ids (for liveness checks). */
  entries(): ReadonlyArray<readonly [string, ReadRecord]> {
    return [...this.records.entries()];
  }
}
