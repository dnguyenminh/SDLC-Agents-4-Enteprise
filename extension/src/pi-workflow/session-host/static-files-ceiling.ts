/**
 * SA4E-454 dot 8.6 Muc 2 — the STATIC-FILES CEILING of a HIGH-window host.
 *
 * LIVE EVIDENCE (coordinator `01a280f3`, qwen-text 32K): the static prefix
 * measured 16.513 tokens (59% of usable) and every compaction only moved
 * 24.5K → 23.4K — the SDK could never fold the static bulk, so the
 * coordinator looped on a stale `worker_findings_recall` forever. The ceiling
 * pins AGENTS.md + skeleton to 42% of usable so >= 58% stays free for the
 * live history + recall at EVERY window (no 16K/32K cliff, no model names).
 */
import { estimateTokenCount } from '../../pi-agent/prompt-compressor.js';
import { proportionalStaticFilesBudget } from '../../pi-agent/proportional-budget.js';
import { usableTokensOf } from '../../pi-agent/models/ContextBudget.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { emptySkeletonSections } from '../skeleton/skeleton-wiring.js';
import type { SkeletonSections } from '../skeleton/skeleton-types.js';
import { sliceToSecurityLines } from './worker-context-preflight.js';
import { SDK_BASE_PROMPT_RESERVE } from './agents-files-cap.js';

/** The loader params the ceiling needs (the structural slice of the host). */
export interface StaticFilesCeilingParams {
  isPeerWorker?: boolean;
  nCtx: number;
  usable: number;
  workspacePrompt: string;
  toolSchemaTokens?: number;
  sections: SkeletonSections;
}

/** The token sum of the composed context files. */
function tokensOf<T extends { content: string }>(files: readonly T[]): number {
  return files.reduce((sum, f) => sum + estimateTokenCount(f.content), 0);
}

/**
 * The ceiling of AGENTS.md + skeleton for ONE host. AGENTS.md keeps (at
 * least) its security lines first; the remainder of the 42% budget goes to
 * the skeleton, and a remainder < 1200 tokens DROPS the skeleton. Workers and
 * every window <= 16K keep the legacy path byte-exact.
 */
export function applyStaticFilesCeiling<T extends { path: string; content: string }>(
  files: T[], p: StaticFilesCeilingParams,
): [T[], SkeletonSections] {
  if (p.isPeerWorker === true || p.nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD) {
    return [files, p.sections];
  }
  const basePromptTokens = estimateTokenCount(p.workspacePrompt) + SDK_BASE_PROMPT_RESERVE;
  const allowed = proportionalStaticFilesBudget(p.usable, basePromptTokens, p.toolSchemaTokens ?? 0);
  let next = files;
  let agentsTokens = tokensOf(next);
  if (agentsTokens > allowed) {
    next = sliceToSecurityLines(next);
    agentsTokens = tokensOf(next);
  }
  const sections = (allowed - agentsTokens) < 1200 ? emptySkeletonSections() : p.sections;
  return [next, sections];
}
