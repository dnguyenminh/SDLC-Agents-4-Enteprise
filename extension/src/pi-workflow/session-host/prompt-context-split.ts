/**
 * DEFECT-CHAT16K-05 — Separate auto-injected `<context>...</context>` from the
 * user's real question before auto-chunking so chunking NEVER isolates `<context>`
 * into an orphan chunk without the user prompt.
 */
import {
  MEDIUM_AUTO_CHUNK_RATIO,
  shouldAutoChunk,
  type AutoChunkConfig,
  type AutoChunkThreshold,
} from '../../pi-agent/context-budget-auto-split.js';
import { estimateTokenCount } from '../../pi-agent/prompt-compressor.js';
import type { SessionTier } from './types.js';

export const CONTEXT_TRUNCATED_MARKER = '\n...[context truncated to fit prompt budget]';
const LEADING_CONTEXT_RE = /^<context>\s*([\s\S]*?)\s*<\/context>\s*/i;
const MIN_TRIMMED_CONTEXT_TOKENS = 64;

export interface SplitPromptResult {
  contextBody: string;
  userText: string;
  hasContext: boolean;
}

export interface PreparedTurnPrompt {
  effectiveText: string;
  shouldChunk: boolean;
  contextTrimmed: boolean;
}

/** Extracts a leading `<context>...</context>` wrapper while keeping the user question intact. */
export function splitLeadingContext(text: string): SplitPromptResult {
  const match = text.match(LEADING_CONTEXT_RE);
  if (!match) return { contextBody: '', userText: text, hasContext: false };
  const userText = text.slice(match[0].length).trimStart();
  if (!userText) return { contextBody: '', userText: text, hasContext: false };
  return { contextBody: match[1] ?? '', userText, hasContext: true };
}

function resolveMaxSingleTurnTokens(
  tier: SessionTier,
  cfg: AutoChunkConfig,
  threshold?: AutoChunkThreshold,
): number {
  if (tier === 'small') return cfg.maxTokensPerChunk;
  if (!threshold || !Number.isFinite(threshold.usableTokens) || threshold.usableTokens <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  const history = Math.max(0, threshold.historyTokens ?? 0);
  return Math.max(0, Math.floor(threshold.usableTokens * MEDIUM_AUTO_CHUNK_RATIO) - history);
}

function trimContextForSingleTurn(
  contextBody: string,
  userText: string,
  maxTokens: number,
): string {
  const userTokens = estimateTokenCount(userText);
  const overhead = estimateTokenCount(`<context>\n${CONTEXT_TRUNCATED_MARKER}\n</context>\n\n`);
  const availTokens = maxTokens - userTokens - overhead;
  if (availTokens < MIN_TRIMMED_CONTEXT_TOKENS) return userText;
  let body = contextBody.slice(0, availTokens * 4).trimEnd();
  let candidate = `<context>\n${body}${CONTEXT_TRUNCATED_MARKER}\n</context>\n\n${userText}`;
  while (body.length > 0 && estimateTokenCount(candidate) > maxTokens) {
    body = body.slice(0, Math.floor(body.length * 0.8)).trimEnd();
    candidate = `<context>\n${body}${CONTEXT_TRUNCATED_MARKER}\n</context>\n\n${userText}`;
  }
  return body.length > 0 && estimateTokenCount(candidate) <= maxTokens ? candidate : userText;
}

/**
 * Prepares a user prompt for single vs chunked execution:
 *  - If no leading `<context>` block: delegates verbatim to `shouldAutoChunk`.
 *  - If `<context>` alone pushed the prompt over threshold while `userText` fits:
 *    trims/drops `<context>` and runs a single intact turn (`shouldChunk: false`).
 *  - If `userText` itself exceeds threshold: drops `<context>` and chunks ONLY `userText`.
 */
export function prepareTurnPrompt(
  text: string,
  tier: SessionTier,
  cfg: AutoChunkConfig,
  threshold?: AutoChunkThreshold,
): PreparedTurnPrompt {
  const split = splitLeadingContext(text);
  const fullWouldChunk = shouldAutoChunk(tier, estimateTokenCount(text), cfg, threshold);
  if (!split.hasContext || !fullWouldChunk) {
    return { effectiveText: text, shouldChunk: fullWouldChunk, contextTrimmed: false };
  }
  const userWouldChunk = shouldAutoChunk(tier, estimateTokenCount(split.userText), cfg, threshold);
  if (userWouldChunk) {
    return { effectiveText: split.userText, shouldChunk: true, contextTrimmed: true };
  }
  const maxTokens = resolveMaxSingleTurnTokens(tier, cfg, threshold);
  const effectiveText = trimContextForSingleTurn(split.contextBody, split.userText, maxTokens);
  return { effectiveText, shouldChunk: false, contextTrimmed: true };
}
