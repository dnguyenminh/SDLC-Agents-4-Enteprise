/**
 * B2 — role <-> scope pairing.
 *
 * The strategy decider returns `roles[]` and `scopes[]` as independent lists
 * and the old code paired them by array index, which could hand an architect
 * the e2e test folder. Here every scope gets the best-matching role.
 *
 * SA4E-445 vá 4 (P0, mục 3) — three rules:
 *   1. the BATCH suffix (`dir#files=a.ts,b.ts`) is stripped BEFORE scoring —
 *      the file list must not change the affinity of the folder it belongs to;
 *   2. the GENERIC tokens (`src`, `backend`, …) count as ONE hit — they mark
 *      a production tree, not a domain;
 *   3. on a tie the DOMAIN owner wins — a generic production token never
 *      outranks a domain token (`backend/src/auth` → `security-agent`).
 */
import {
  GENERIC_SCOPE_TOKENS, ROLE_KEYWORDS, type RoleScopeAssignment,
} from './models/role-keywords.js';
import { stripBatchSuffix } from './delegation-scope-batch.js';

/** Score added per matching domain hint; the generic group adds ONE. */
const HINT_SCORE = 1;
const AVOID_SCORE = -2;
const DEFAULT_ROLE = 'dev-agent';

/** The affinity of one role for one scope. */
export interface RoleAffinity {
  /** The total score (domain hits + the generic group - avoids). */
  score: number;
  /** The hits on a DOMAIN token (`auth`, `e2e`, `expression`, …). */
  domainHits: number;
  /** The hits on a GENERIC token (`src`, `backend`, …). */
  genericHits: number;
}

function pathTokens(scope: string): string[] {
  return scope.toLowerCase().split(/[\\/._\-\s]+/).filter(Boolean);
}

/** A hint with punctuation (".github") matches as a substring, others as a whole token. */
function matches(hint: string, lowerPath: string, tokens: readonly string[]): boolean {
  return /\W/.test(hint) ? lowerPath.includes(hint) : tokens.includes(hint);
}

/**
 * How well `role` fits `scopePath`.
 *
 * @param role - Agent role id
 * @param scopePath - Workspace-relative scope (a batch scope is accepted)
 */
export function roleAffinity(role: string, scopePath: string): RoleAffinity {
  const kw = ROLE_KEYWORDS[role];
  if (!kw) return { score: 0, domainHits: 0, genericHits: 0 };
  const path = stripBatchSuffix(scopePath);
  const lower = path.toLowerCase();
  const tokens = pathTokens(path);
  let domainHits = 0;
  let genericHits = 0;
  for (const hint of kw.scopeHints) {
    if (!matches(hint, lower, tokens)) continue;
    if (GENERIC_SCOPE_TOKENS.includes(hint)) genericHits++;
    else domainHits++;
  }
  const avoids = kw.avoidScopeHints.filter((h) => matches(h, lower, tokens)).length;
  const score = domainHits * HINT_SCORE
    + Math.min(1, genericHits) * HINT_SCORE
    + avoids * AVOID_SCORE;
  return { score, domainHits, genericHits };
}

/**
 * How well `role` fits `scopePath`: +1 per matching domain hint, +1 for the
 * generic group, -2 per avoid-hint.
 * @param role - Agent role id
 * @param scopePath - Workspace-relative scope
 */
export function scoreRoleForScope(role: string, scopePath: string): number {
  return roleAffinity(role, scopePath).score;
}

/**
 * SA4E-454 role diversity — roles that are NEVER a production-tree fallback.
 * On a generic production scope with no domain owner the pool is shared among
 * the production-eligible specialists, but qa/ba/sm must never take production
 * code (they are review/coordination lenses).
 */
const NON_PROD_FALLBACK_ROLES = new Set(['qa-agent', 'ba-agent', 'sm-agent']);

type Affinity = readonly (readonly [string, RoleAffinity])[];

/** The top-scoring roles, a tie broken by the DOMAIN owner (unchanged rule). */
function topScoring(aff: Affinity): string[] {
  const top = Math.max(...aff.map(([, a]) => a.score));
  const tied = aff.filter(([, a]) => a.score === top);
  const domain = Math.max(...tied.map(([, a]) => a.domainHits));
  return tied.filter(([, a]) => a.domainHits === domain).map(([r]) => r);
}

/**
 * Pick among the best roles: balance the LOAD first, then the decider's
 * positional role WITHIN the least-loaded group (SA4E-454 role diversity — the
 * old code always took the positional role, so one role could eat every scope).
 */
function pickAmongBest(best: string[], positional: string, load: Map<string, number>): string {
  const minLoad = Math.min(...best.map((r) => load.get(r) ?? 0));
  const leastLoaded = best.filter((r) => (load.get(r) ?? 0) === minLoad);
  if (leastLoaded.includes(positional)) return positional;
  return leastLoaded[0]!;
}

/**
 * Assign one role to every scope (one item per SCOPE).
 * Highest affinity wins; a tie goes to the DOMAIN owner, then to the
 * decider's positional role, then to the role with the fewest scopes so far.
 *
 * SA4E-454 role diversity — a GENERIC production tree with NO domain owner
 * (`backend/src`, `extension/src`: only the generic `src`/`backend` hints hit)
 * is shared among the production-eligible specialists instead of dev-agent
 * taking it all on its +1 generic hint; qa/ba/sm are never a production
 * fallback. A scope WITH a domain owner (`backend/src/modules` → sa-agent,
 * `backend/src/auth` → security-agent) keeps the domain-owner rule.
 * @param roles - Roles chosen by the decider (positional order matters for ties)
 * @param scopes - Scopes to cover
 * @returns One `{role, scope}` per scope, in scope order
 */
export function assignRolesToScopes(
  roles: readonly string[],
  scopes: readonly string[],
): RoleScopeAssignment[] {
  const pool = roles.length > 0 ? [...new Set(roles)] : [DEFAULT_ROLE];
  const load = new Map<string, number>();
  return scopes.map((scope, i) => {
    const aff = pool.map((r) => [r, roleAffinity(r, scope)] as const);
    const positional = roles[i % Math.max(roles.length, 1)] ?? DEFAULT_ROLE;
    const maxDomainHits = Math.max(...aff.map(([, a]) => a.domainHits));
    const isGenericProdScope = pathTokens(stripBatchSuffix(scope))
      .some((t) => GENERIC_SCOPE_TOKENS.includes(t));
    let best = topScoring(aff);
    if (maxDomainHits === 0 && isGenericProdScope) {
      const prodEligible = aff
        .filter(([r, a]) => a.score >= 0 && !NON_PROD_FALLBACK_ROLES.has(r))
        .map(([r]) => r);
      if (prodEligible.length > 0) best = prodEligible;
    }
    const role = pickAmongBest(best, positional, load);
    load.set(role, (load.get(role) ?? 0) + 1);
    return { role, scope };
  });
}
