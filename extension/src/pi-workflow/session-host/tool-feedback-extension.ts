/**
 * Tool-feedback extension (GROUP A: A1 + A2). Registered as a hidden inline
 * extension in the session resource loader. It rewrites `read` ENOENT results
 * with a real directory listing, blocks a third guess after two ENOENT misses
 * in one directory, and dedupes repeated reads inside one turn.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEDUPE_TOOLS, ReadDedupe } from './tool-feedback-dedupe.js';
import { EnoentFeedback } from './tool-feedback-enoent.js';
import { PathCaseTracker } from './path-case.js';
import { isScopeParent, outOfScopeReason, withinScope } from './scope-decision.js';
import { codeSearchScopePatch, lsFullPathPatch } from './tool-feedback-scope.js';
import { memSearchPatch } from './mem-search-offload.js';
import { ContextHeadroom, resultTokensOf } from './tool-feedback-headroom.js';
import { stripBatchSuffix } from '../peer/delegation-scope-batch.js';
import {
  sanitizeToolPath,
  type FeedbackBlock, type FeedbackCallEvent, type FeedbackResultEvent, type FeedbackResultPatch, type ToolFeedbackOptions,
} from './models/tool-feedback.js';

export const TOOL_FEEDBACK_EXTENSION_NAME = 'sa4e-tool-feedback';

/**
 * SA4E-445 A5 — the tools whose ENOENT is guarded.
 *
 * `read` is the SDK file reader, `read_code_block` the code-intel reader the
 * workers use. Both report a missing file; only the second one reported it
 * WITHOUT the `isError` flag.
 */
const ENOENT_GUARDED_TOOLS = new Set(['read', 'read_code_block']);

/**
 * SA4E-445 Y1 — normalize a worker scope label to a REAL directory.
 *
 * A worker `run.scope` carries UI suffixes like `"qa-agent → e2e/src (retry)
 * (verify)"`. Using that raw string as a directory made `scopeDir` point at a
 * non-existent folder, so the X6 OUT_OF_SCOPE guard blocked 100% of the real
 * files a Verifier had to read. Strip the arrow prefix and the trailing
 * `(verify)` / `(retry)` / `(round N)` markers, then keep it only when it is an
 * existing directory; otherwise return undefined (no scope guard).
 *
 * SA4E-445 Vòng 2.5: a BATCH scope (`<dir>#files=a.ts,b.ts`) is stripped too —
 * otherwise the guard would compare a path that does not exist and block
 * every file of the batch.
 *
 * SA4E-445 vá 4 (mục 5d): a scope that IS ONE FILE resolves to its
 * DIRECTORY (`path.posix.dirname`) — the `grep` default and the OUT_OF_SCOPE
 * lock then stay inside the module folder instead of being disabled.
 */
export function resolveAssignedScopeDir(workspaceRoot: string, rawScope?: string): string | undefined {
  if (!rawScope) return undefined;
  let cleaned = rawScope.trim();
  const arrowIdx = cleaned.lastIndexOf('\u2192');
  if (arrowIdx >= 0) cleaned = cleaned.slice(arrowIdx + 1).trim();
  cleaned = cleaned.replace(/(?:\s*\((?:verify|retry|round\s*\d+)\))+\s*$/gi, '').trim();
  cleaned = stripBatchSuffix(cleaned).replace(/[\\/]+$/, '').trim();
  if (!cleaned || cleaned.startsWith('(')) return undefined;
  try {
    const abs = path.resolve(workspaceRoot, cleaned);
    if (!fs.existsSync(abs)) return undefined;
    if (fs.statSync(abs).isDirectory()) return cleaned;
    if (fs.statSync(abs).isFile()) return dirnameOfScope(cleaned);
  } catch { /* non-fatal */ }
  return undefined;
}

/**
 * SA4E-445 vá 4 (mục 5d) — the POSIX directory of a scope that IS one file.
 *
 * The `grep` default and the OUT_OF_SCOPE lock then stay inside the module
 * folder instead of being disabled (undefined) for a single-file scope.
 */
function dirnameOfScope(cleaned: string): string | undefined {
  const dir = path.posix.dirname(cleaned.replace(/\\/g, '/'));
  return dir && dir !== '.' ? dir : undefined;
}

/** Combined per-session handler state. */
class ToolFeedback {
  private readonly enoent: EnoentFeedback;
  private readonly dedupe: ReadDedupe;
  private readonly pathCase: PathCaseTracker;
  private readonly assignedScope?: string;
  private readonly workspaceRoot: string;
  private readonly sessionId?: string;
  /** SA4E-445 vá 4 — the threshold of the tier (the dynamic mem compaction). */
  private readonly safeThresholdTokens?: number;
  /**
   * SA4E-445 vá 4 (P1) — the HEADROOM of the live context: the whole
   * transcript + the results accepted in this turn (the overflow of a second
   * `mem_search` in the same turn).
   */
  private readonly headroom = new ContextHeadroom();

  constructor(opts: ToolFeedbackOptions) {
    this.enoent = new EnoentFeedback(opts.workspaceRoot);
    this.dedupe = new ReadDedupe(opts.workspaceRoot);
    this.pathCase = new PathCaseTracker(opts.workspaceRoot);
    this.workspaceRoot = opts.workspaceRoot;
    this.assignedScope = resolveAssignedScopeDir(opts.workspaceRoot, opts.assignedScope);
    this.sessionId = opts.sessionId;
    this.safeThresholdTokens = opts.safeThresholdTokens;
  }

  reset(): void {
    this.enoent.reset();
    this.dedupe.reset();
    this.headroom.reset();
  }

  onContext(messages: ReadonlyArray<unknown>): void {
    this.dedupe.observeContext(messages as never);
    // SA4E-445 vá 4 (P1): the headroom is the WHOLE transcript (the chat + the
    // mem payloads that are already in it) — the chat-only measure let a
    // second `mem_search` in the same turn keep its raw payload too.
    this.headroom.observeContext(messages);
  }

  /**
   * SA4E-445 X6 + Q6: ONE scope decision shared by every tool (scope-decision.ts).
   * `ls` may additionally target the SINGLE parent of the scope (1 level up),
   * never the workspace root or any higher ancestor.
   */
  private outOfScope(e: FeedbackCallEvent): FeedbackBlock | undefined {
    if (!this.assignedScope) return undefined;
    const raw = String(e.input?.path ?? e.input?.file_path ?? '').trim();
    if (!raw) return undefined;
    const target = path.resolve(this.workspaceRoot, raw);
    const scopeDir = path.resolve(this.workspaceRoot, this.assignedScope);
    if (withinScope(scopeDir, target)) return undefined;
    if (e.toolName === 'ls' && isScopeParent(scopeDir, target)) return undefined;
    return { block: true, reason: outOfScopeReason(this.assignedScope, raw) };
  }

  onToolCall(e: FeedbackCallEvent): FeedbackBlock | undefined {
    if (e.input && typeof e.input === 'object') {
      // JJ34: after sanitize, canonicalise the letter case to the real on-disk name.
      if (typeof e.input.path === 'string') e.input.path = this.pathCase.normalize(sanitizeToolPath(e.input.path), e.toolCallId);
      if (typeof e.input.file_path === 'string') e.input.file_path = this.pathCase.normalize(sanitizeToolPath(e.input.file_path), e.toolCallId);
      // SA4E-445 Vòng 2.5: a `grep` WITHOUT a path searched the WHOLE repo
      // (the SDK default is the workspace root) ⇒ a worker read files outside
      // its scope and the result blew the context. The scope dir is the
      // default of the worker.
      if (e.toolName === 'grep' && !e.input.path && this.assignedScope) e.input.path = this.assignedScope;
    }
    // SA4E-445 X6: OUT_OF_SCOPE has priority over the ENOENT guard.
    const oos = this.outOfScope(e);
    if (oos) return oos;
    return ENOENT_GUARDED_TOOLS.has(e.toolName) ? this.enoent.guardRead(e) : undefined;
  }

  onToolResult(e: FeedbackResultEvent): FeedbackResultPatch | undefined {
    const ordinal = this.dedupe.noteToolResult(e);
    if (e.toolName === 'ls') this.enoent.afterLs(e);
    let patch = ENOENT_GUARDED_TOOLS.has(e.toolName) ? this.enoent.afterRead(e) : undefined;
    if (!patch && DEDUPE_TOOLS.has(e.toolName)) patch = this.dedupe.handle(e, ordinal);
    // Q7: `ls` output becomes full workspace-relative paths.
    if (!patch && e.toolName === 'ls' && !e.isError) patch = lsFullPathPatch(this.workspaceRoot, e);
    // Q8: `code_search` reports matchesInScope (extension-side, no backend change).
    if (!patch && e.toolName === 'code_search' && !e.isError) patch = codeSearchScopePatch(this.workspaceRoot, this.assignedScope, e);
    // SA4E-445 Vòng 2.5 (Tầng 1): a `mem_search` payload is compacted BEFORE
    // it enters the context (the raw text is offloaded to the temp-KB).
    // SA4E-445 vá 4: the compaction is DYNAMIC — it happens only when the
    // chat + the payload cross the safe threshold of the tier.
    // SA4E-445 vá 4 (P1): the headroom includes the results accepted in THIS
    // turn ⇒ a second `mem_search` of the same turn sees the first one.
    if (!patch) patch = memSearchPatch(e, this.sessionId, this.workspaceRoot, {
      currentChatTokens: this.headroom.usedTokens(),
      ...(this.safeThresholdTokens !== undefined ? { safeThresholdTokens: this.safeThresholdTokens } : {}),
    });
    this.headroom.addAccepted(resultTokensOf(e, patch));
    return this.withCaseHint(e, patch);
  }

  /** JJ34: append the one-shot "path normalized to …" hint when the case changed. */
  private withCaseHint(e: FeedbackResultEvent, patch: FeedbackResultPatch | undefined): FeedbackResultPatch | undefined {
    const hint = this.pathCase.hintFor(e.toolCallId);
    if (!hint) return patch;
    const base = patch ?? { content: e.content.filter((c) => c.type === 'text').map((c) => ({ type: 'text' as const, text: c.text ?? '' })) };
    return { ...base, content: [...base.content, { type: 'text', text: hint }] };
  }
}

/** Builds the hidden extension; see module doc. */
export function createToolFeedbackExtension(opts: ToolFeedbackOptions): InlineExtension {
  return {
    name: TOOL_FEEDBACK_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => {
      const fb = new ToolFeedback(opts);
      pi.on('agent_start', () => { fb.reset(); });
      pi.on('context', (event) => { fb.onContext(event.messages as unknown as ReadonlyArray<unknown>); return undefined; });
      pi.on('tool_call', (event) => fb.onToolCall(event as unknown as FeedbackCallEvent));
      pi.on('tool_result', (event) => fb.onToolResult(event as unknown as FeedbackResultEvent) as never);
    },
  };
}
