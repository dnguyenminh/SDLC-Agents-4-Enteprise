/**
 * Tool-feedback extension (GROUP A: A1 + A2) — hidden inline extension: rewrites
 * `read` ENOENT with a real listing, blocks a third guess after two misses,
 * dedupes repeated reads inside one turn.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DEDUPE_TOOLS, ReadDedupe } from './tool-feedback-dedupe.js';
import { EnoentFeedback } from './tool-feedback-enoent.js';
import { PathCaseTracker } from './path-case.js';
import { BatchScopeGuard } from './scope-batch-guard.js';
import { isScopeParent, outOfScopeReason, resolveBareScopePath, withinScope } from './scope-decision.js';
import { codeSearchScopePatch, listOutputCapPatch, lsFullPathPatch, skeletonResultPatch } from './tool-feedback-scope.js';
import { memSearchPatch } from './mem-search-offload.js';
import { toolOutputCapPatch } from './tool-output-cap.js';
import { ResultRepeatDedupe } from './result-repeat-dedupe.js';
import { SandboxSyntaxGuard } from './sandbox-syntax-guard.js';
import { formatDenial } from './denial-message.js';
import { isSelfTranscriptPath, sanitizeStructuredXmlArg } from './parametric-guards.js';
import { ContextHeadroom, resultTokensOf } from './tool-feedback-headroom.js';
import { stripBatchSuffix } from '../peer/delegation-scope-batch.js';
import { toolsWithCategory } from './tool-capability-registry.js';
import {
  sanitizeToolPath,
  type FeedbackBlock, type FeedbackCallEvent, type FeedbackResultEvent, type FeedbackResultPatch, type ToolFeedbackOptions,
} from './models/tool-feedback.js';

export const TOOL_FEEDBACK_EXTENSION_NAME = 'sa4e-tool-feedback';

/** SA4E-445 A5 — ENOENT-guarded readers (`read`, `read_code_block`; both can omit isError). */
const ENOENT_GUARDED_TOOLS = toolsWithCategory('pathArgReader');

/**
 * SA4E-445 Y1 — normalize a worker scope label to a REAL directory. A worker
 * `run.scope` carries UI suffixes (`"qa-agent → e2e/src (retry) (verify)"`);
 * the raw string pointed `scopeDir` at a non-existent folder. Strip the arrow
 * prefix + `(verify)`/`(retry)`/`(round N)` markers + BATCH suffix, keep only
 * existing directories; a scope that IS ONE FILE resolves to its dirname.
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

/** The POSIX dir of a scope that IS one file (grep default + OOS lock stay alive). */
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
  private readonly activeSessionPath?: string;
  /** SA4E-454 dot 8.6 Muc 4: the `#files=` batch lock (parsed from the RAW scope). */
  private readonly batchGuard: BatchScopeGuard;
  /** SA4E-445 vá 4 — the threshold of the tier (the dynamic mem compaction). */
  private readonly safeThresholdTokens?: number;
  /** SA4E-445 vá 4 (P1) — live-context HEADROOM: transcript + results accepted this turn. */
  private readonly headroom = new ContextHeadroom();
  /** Collapses byte-identical repeats of one tool's result within a turn. */
  private readonly repeats = new ResultRepeatDedupe();
  private readonly syntaxGuard = new SandboxSyntaxGuard();

  constructor(opts: ToolFeedbackOptions) {
    this.enoent = new EnoentFeedback(opts.workspaceRoot);
    this.dedupe = new ReadDedupe(opts.workspaceRoot);
    this.pathCase = new PathCaseTracker(opts.workspaceRoot);
    this.workspaceRoot = opts.workspaceRoot;
    this.assignedScope = resolveAssignedScopeDir(opts.workspaceRoot, opts.assignedScope);
    // dot 8.6 Muc 4: the batch lock parses the RAW scope (the resolved dir
    // strips the `#files=` suffix, so it must see the original string).
    this.batchGuard = new BatchScopeGuard(opts.workspaceRoot, opts.assignedScope);
    this.sessionId = opts.sessionId;
    this.activeSessionPath = opts.activeSessionPath;
    this.safeThresholdTokens = opts.safeThresholdTokens;
  }

  reset(): void {
    this.enoent.reset();
    this.dedupe.reset();
    this.headroom.reset();
    this.repeats.reset();
    this.syntaxGuard.reset();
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
    // SA4E-454 dot 8.4: a bare filename that EXISTS inside the scope is rewritten, not blocked.
    const bare = e.toolName !== 'ls' ? resolveBareScopePath(this.workspaceRoot, this.assignedScope, raw) : undefined;
    if (!bare) return { block: true, reason: outOfScopeReason(this.assignedScope, raw) };
    if (e.input && typeof e.input.path === 'string') e.input.path = bare;
    if (e.input && typeof e.input.file_path === 'string') e.input.file_path = bare;
    return undefined;
  }

  onToolCall(e: FeedbackCallEvent): FeedbackBlock | undefined {
    if (e.input && typeof e.input === 'object') {
      for (const k of ['action', 'dir', 'doc_type', 'job_id']) {
        const check = sanitizeStructuredXmlArg(e.input[k]);
        if (!check.ok) return { block: true, reason: formatDenial({ what: `Blocked '${e.toolName}': ${check.reason}`, why: 'structured control arguments must not contain raw XML tags', nextStep: 're-issue the tool call with clean plain-text arguments.' }) };
      }
      if (typeof e.input.path === 'string') e.input.path = this.pathCase.normalize(sanitizeToolPath(e.input.path), e.toolCallId);
      if (typeof e.input.file_path === 'string') e.input.file_path = this.pathCase.normalize(sanitizeToolPath(e.input.file_path), e.toolCallId);
      const rawPath = String(e.input.path ?? e.input.file_path ?? '');
      if (isSelfTranscriptPath(rawPath, this.activeSessionPath)) return { block: true, reason: formatDenial({ what: `Blocked '${e.toolName}': self-transcript path '${rawPath}'`, why: 'reading .code-intel/sessions/ transcripts risks recursive context blow-up', nextStep: 'use mem_search or context_recall instead of inspecting raw session logs.' }) };
      if (e.toolName === 'grep' && !e.input.path && this.assignedScope) e.input.path = this.assignedScope;
    }
    const oos = this.outOfScope(e);
    if (oos) return oos;
    return this.batchGuard.onToolCall(e.toolName, e.input)
      ?? (ENOENT_GUARDED_TOOLS.has(e.toolName) ? this.enoent.guardRead(e) : undefined);
  }

  onToolResult(e: FeedbackResultEvent): FeedbackResultPatch | undefined {
    const ordinal = this.dedupe.noteToolResult(e);
    if (e.toolName === 'ls') this.enoent.afterLs(e);
    let patch = ENOENT_GUARDED_TOOLS.has(e.toolName) ? this.enoent.afterRead(e) : undefined;
    if (!patch && DEDUPE_TOOLS.has(e.toolName)) patch = this.dedupe.handle(e, ordinal);
    // Q7: `ls` output becomes full workspace-relative paths.
    if (!patch && e.toolName === 'ls' && !e.isError) patch = lsFullPathPatch(this.workspaceRoot, e);
    // Cap oversized `find`/`ls` listings so a single call cannot blow a 32K window.
    if (e.toolName === 'find' || e.toolName === 'ls') patch = listOutputCapPatch(e, patch);
    // Q8: `code_search` reports matchesInScope (extension-side, no backend change).
    if (!patch && e.toolName === 'code_search' && !e.isError) patch = codeSearchScopePatch(this.workspaceRoot, this.assignedScope, e);
    patch ??= skeletonResultPatch(this.workspaceRoot, e); // empty guidance or [file totalLines: N]
    // SA4E-445 Vòng 2.5 + vá 4: a `mem_search` payload is compacted (raw → temp-KB)
    // only when chat + payload cross the tier threshold; the headroom includes the
    // results accepted in THIS turn, so a second `mem_search` sees the first one.
    if (!patch) patch = memSearchPatch(e, this.sessionId, this.workspaceRoot, {
      currentChatTokens: this.headroom.usedTokens(),
      ...(this.safeThresholdTokens !== undefined ? { safeThresholdTokens: this.safeThresholdTokens } : {}),
    });
    // Backstop for EVERY tool: one result ≤ ~25% of the tier budget (333K-char sandbox_exec dumps).
    patch = toolOutputCapPatch(e, this.repeats.handle(e, this.syntaxGuard.handle(e, patch)), this.safeThresholdTokens);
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
