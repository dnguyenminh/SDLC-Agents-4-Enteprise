/**
 * SA4E-454 dot 8.5 Muc 2 — the REAL DEEP COMPACTION of the Pi SDK — Types.
 *
 * THE DEFECT (live `dfbfb54d`, 12/12 qwen-text 32K): the SDK default settings
 * triggered at ~50% and KEPT 20K recent tokens, so compaction never shrank
 * anything; workers died at 35–58% context with a placeholder digest.
 *
 * THE FIX — an extension on the OFFICIAL SDK hook `session_before_compact`:
 * it serialises EVERYTHING about to be dropped, folds it when it exceeds 80%
 * of the window, and asks the compact LLM for the SEVEN-SECTION summary.
 * Fail-open: any error/empty reply returns `undefined` so the SDK's own
 * default compaction runs instead (the session can never break).
 *
 * SA4E-445 FIX #8: The compaction now anchors the summary with two immutable fields:
 *   1. ORIGINAL USER GOAL (IMMUTABLE) — the original user request that started the turn
 *   2. ROLE BOUNDARIES (HARD CONSTRAINTS) — the agent's CANNOT-do / MUST / NEVER rules
 * These anchors are injected at the TOP of the compaction prompt and MUST survive
 * every compaction cycle so the coordinator never forgets the original task or
 * the role boundaries.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { compactionSectionSkeleton } from '../../shared/compaction-sections.js';
import type { CompactionSections } from '../peer/models/compaction-sections.js';

export const DEEP_COMPACTION_EXTENSION_NAME = 'sa4e-deep-compaction';
export const DEEP_COMPACTION_TIMEOUT_MS = 60_000;

/** One conversation message of the preparation payload (the pi-ai shape). */
export interface PrepMsg { role?: string; content?: unknown }

/** The `session_before_compact` preparation payload (the SDK shape). */
export interface Preparation {
  messagesToSummarize?: PrepMsg[];
  turnPrefixMessages?: PrepMsg[];
  firstKeptEntryId?: string;
  tokensBefore?: number;
  previousSummary?: string;
  fileOps?: { read?: Set<string>; edited?: Set<string> };
}

/** A narrow copy of `SessionHostLlm` (the digest writer). */
export interface CompactionLlm {
  chat(messages: Array<{ role: string; content: string }>, options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }): Promise<string>;
}

/** The options of the extension (the budget + the digest LLM + the static). */
export interface DeepCompactionOptions {
  nCtx?: number; llm?: CompactionLlm;
  /** dot 8.6 Muc 2: the static prefix — the digest budget derives from usable − static. */
  estimatedStaticTokens?: number;
  /** SA4E-445 FIX #8: the original user goal (immutable anchor for the compaction). */
  originalUserGoal?: string;
  /** SA4E-445 FIX #8: the role of the agent (to fetch hardConstraints from agent-persona-digest). */
  role?: string;
  /** SA4E-445 FIX #8: the workspace root (to load agent persona digest from disk). */
  workspaceRoot?: string;
}

/** The wrapped digest result (the `{ summary }` envelope of the pipeline). */
interface DeepSummary { summary: string }