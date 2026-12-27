/**
 * Semantic Domain Loadout Router (0 LLM calls).
 * Classifies user prompts into tool domains using char n-gram TF-IDF cosine
 * scoring over live/seed tool descriptions (no hardcoded sentence regexes),
 * and filters ≤32K sessions via metadata-driven `deriveAllowlistForDomain`.
 */
import { CONTEXT_TIER_32K, withinWindowTier } from '../pi-workflow/session-host/window-scaling-policy.js';
import {
  buildDomainPrototypes,
  deriveAllowlistForDomain,
  type ToolDescription,
  type ToolDomain,
} from '../pi-workflow/session-host/tool-domain-registry.js';
import {
  scoreDomainsLexical,
  scoreDomainsWithEmbedding,
  type DomainDecision,
  type EmbedFn,
} from './semantic-domain-scorer.js';
import type { BudgetPolicy } from './parametric-budget.js';

export type IntentKind = ToolDomain;
export type { DomainDecision, EmbedFn, ToolDescription, ToolDomain };

/** Classify a prompt into a semantic domain with full score breakdown. */
export function classifyDomain(
  text?: string,
  toolDescriptions?: readonly ToolDescription[],
  policy?: Partial<BudgetPolicy>,
): DomainDecision {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return { ranked: [], selected: 'general', margin: 0, reason: 'empty-query' };
  }
  const prototypes = buildDomainPrototypes(toolDescriptions);
  return scoreDomainsLexical(text, prototypes, policy);
}

/** Async domain classification with optional bounded-timeout embedding scorer. */
export async function classifyDomainAsync(
  text?: string,
  toolDescriptions?: readonly ToolDescription[],
  embedFn?: EmbedFn,
  policy?: Partial<BudgetPolicy>,
): Promise<DomainDecision> {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return { ranked: [], selected: 'general', margin: 0, reason: 'empty-query' };
  }
  const prototypes = buildDomainPrototypes(toolDescriptions);
  if (!embedFn) return scoreDomainsLexical(text, prototypes, policy);
  return scoreDomainsWithEmbedding(text, prototypes, embedFn, policy?.domainEmbedTimeoutMs, policy);
}

/** Compatible helper returning only the selected `ToolDomain`. */
export function classifyIntent(
  text?: string,
  toolDescriptions?: readonly ToolDescription[],
  policy?: Partial<BudgetPolicy>,
): ToolDomain {
  return classifyDomain(text, toolDescriptions, policy).selected;
}

/** Filter a tool allowlist deterministically for `(domain, nCtx)`. */
export function filterLoadoutForIntent(
  tools: readonly string[],
  domain: ToolDomain | undefined,
  nCtx: number | undefined,
): string[] {
  if (!domain || domain === 'general') return [...tools];
  if (!withinWindowTier(nCtx, CONTEXT_TIER_32K)) return [...tools];
  return deriveAllowlistForDomain(tools, domain);
}
