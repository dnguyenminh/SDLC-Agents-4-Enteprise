/**
 * TrustTierClassifier — the FSD trust tier (TDD §7.5).
 *
 * It is a PURE classifier with three tiers:
 *   - `trusted`    — a resolved project file inside the allowed root;
 *   - `unverified` — inline / uploaded content whose provenance is unknown;
 *   - `suspicious` — an ingress signal, a refused web source or a path
 *                    outside the allowed root.
 *
 * It does NOT reinterpret the shipped `MaskingMiddleware.classifyEntry`
 * sensitivity enum (`PUBLIC/INTERNAL/RESTRICTED`) — that is a different axis.
 */

export type TrustTier = 'trusted' | 'unverified' | 'suspicious' | 'web';

/**
 * The tier as STORED in knowledge_quarantine / knowledge_chunk. Their CHECK constraints (migration 010) accept only
 * trusted | unverified | suspicious, and widening a CHECK needs a controlled migration (ledger + backup), so the lowest
 * tier "web" is persisted as "unverified"; the web identity stays queryable in the reason code KB_TRUST_WEB and in the
 * entry provenance (trustTier: web).
 */
export function persistedTrustTier(tier: TrustTier): Exclude<TrustTier, 'web'> {
  return tier === 'web' ? 'unverified' : tier;
}

/** The action of the tier — `hold` quarantines, `block` refuses. */
export type TrustAction = 'allow' | 'hold' | 'block';

/** The kind of the ingested source. */
export type TrustSourceKind = 'project_file' | 'inline' | 'upload' | 'web' | 'unknown';

export interface TrustInput {
  sourceKind: TrustSourceKind;
  resolvedPath?: string | null;
  insideAllowedRoot?: boolean;
  signals?: readonly string[];
  /** SA4E-478: the web source passed the SM-approved domain allowlist (checked before the fetch). */
  webAllowlisted?: boolean;
}

export interface TrustDecision {
  tier: TrustTier;
  action: TrustAction;
  reasons: readonly string[];
  searchable: boolean;
}

export class TrustTierClassifier {
  /** Classify the source — deterministic and side-effect free. */
  classify(input: TrustInput): TrustDecision {
    const signals = input.signals ?? [];
    if (signals.length > 0) {
      return decision('suspicious', 'block', `an ingress signal was raised: ${signals.join(', ')}`);
    }
    if (input.sourceKind === 'web') return classifyWeb(input);
    if (input.sourceKind === 'project_file') return classifyProjectFile(input);
    return decision('unverified', 'hold', `the provenance of the ${input.sourceKind} source cannot be verified`);
  }
}

/**
 * A web source: refused unless it passed the allowlist; an allowlisted one gets the lowest tier web,
 * which is HELD (quarantined) until a reviewer promotes it (SA4E-478, AC4.4).
 */
function classifyWeb(input: TrustInput): TrustDecision {
  if (input.webAllowlisted === true) {
    return decision('web', 'hold', 'an allowlisted web source: lowest trust tier, quarantined before indexing');
  }
  return decision('suspicious', 'block', 'a web source is refused');
}

/** A project file is trusted ONLY inside the allowed root. */
function classifyProjectFile(input: TrustInput): TrustDecision {
  if (input.insideAllowedRoot === true) {
    return decision('trusted', 'allow', 'a resolved project file inside the allowed root');
  }
  return decision('suspicious', 'block', 'the source path is outside the allowed root');
}

/** Build a decision — only a trusted source is searchable. */
function decision(tier: TrustTier, action: TrustAction, reason: string): TrustDecision {
  return { tier, action, reasons: [reason], searchable: tier === 'trusted' };
}
