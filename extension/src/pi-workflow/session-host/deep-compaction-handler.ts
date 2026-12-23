/**
 * SA4E-454 dot 8.5 Muc 2 — the `session_before_compact` handler.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { deepCompactionResult, withTimeout } from './deep-compaction-core.js';
import type { DeepCompactionOptions, Preparation } from './deep-compaction-types.js';

/** The `session_before_compact` handler (the SDK contract, fail-open). */
export async function beforeCompactHandler(event: unknown, opts: { nCtx?: number; llm?: { chat: (messages: { role: string; content: string }[], options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }) => Promise<string> }; estimatedStaticTokens?: number; originalUserGoal?: string; role?: string; workspaceRoot?: string }): Promise<unknown> {
  const prep = (event as { preparation?: { messagesToSummarize?: { role?: string; content?: unknown }[]; turnPrefixMessages?: { role?: string; content?: unknown }[]; firstKeptEntryId?: string; tokensBefore?: number; previousSummary?: string; fileOps?: { read?: Set<string>; edited?: Set<string> } } }).preparation ?? {};
  const sig = (event as { signal?: AbortSignal }).signal ?? new AbortController().signal;
  const res = await deepCompactionResult(prep, opts, sig);
  if (!res) return undefined; // fail-open: the SDK default compaction runs
  return {
    compaction: {
      summary: res.summary,
      firstKeptEntryId: prep.firstKeptEntryId,
      tokensBefore: prep.tokensBefore,
      details: { readFiles: [...(prep.fileOps?.read ?? [])], modifiedFiles: [...(prep.fileOps?.edited ?? [])] },
    },
  };
}