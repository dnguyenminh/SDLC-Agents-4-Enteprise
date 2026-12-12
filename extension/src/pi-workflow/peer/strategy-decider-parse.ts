/**
 * SA4E-445 v2.2 — the lenient parser of the strategy-decider reply plus the
 * fail-open normalisation applied to a parsed decision.
 */
import { debugLog } from '../../debug-logger.js';
import { StrategyDecisionSchema, type RawStrategyDecision } from './models/strategy-decision-schema.js';
import { KNOWN_AGENT_ROLES } from './strategy-decider-constants.js';
import type { StrategyDecision } from './strategy-decider-types.js';

/**
 * Parse the JSON the model returned and normalise it. Be lenient: allow code
 * fences, trailing text. Returns null when the reply is unusable.
 */
export function parseDecision(text: string): StrategyDecision | null {
  const stripped = stripFences(text);
  const obj = parseJsonObject(stripped);
  if (obj === undefined) return null;
  const parsedObj = StrategyDecisionSchema.safeParse(obj);
  if (!parsedObj.success) return null;
  return normalizeDecision(parsedObj.data);
}

/** Apply the fail-open rules to a validated reply. */
export function finalizeDecision(text: string, direct: StrategyDecision): StrategyDecision {
  const parsed = parseDecision(text);
  if (!parsed) {
    // Log the tail of the reply so truncation / format drift is diagnosable.
    debugLog(`[StrategyDecider] unparseable LLM reply — failing open to direct: …${String(text ?? '').slice(-160)}`);
    return direct;
  }
  if (parsed.strategy === 'delegate' && parsed.scopes.length === 0) {
    // Delegate without scopes is the old bug (workers get random alphabetical
    // dirs). Re-decide as direct — the model should have named scopes.
    debugLog('[StrategyDecider] delegate without scopes — failing open to direct');
    return { ...direct, reason: 'delegate without scopes' };
  }
  return parsed;
}

/** Strip a leading/fencing block if the model wrapped it. */
function stripFences(text: string): string {
  const t = (text ?? '').trim();
  if (!t) return '';
  return t
    .replace(/^```[a-zA-Z]*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .trim();
}

/** Extract + parse the JSON object embedded in the reply. */
function parseJsonObject(stripped: string): unknown {
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return undefined;
  try {
    return JSON.parse(stripped.slice(start, end + 1));
  } catch (err) {
    debugLog(`[StrategyDecider] reply is not valid JSON: ${(err as Error)?.message ?? err}`);
    return undefined;
  }
}

/** Normalize the validated payload into the decision shape. */
function normalizeDecision(data: RawStrategyDecision): StrategyDecision {
  const { strategy, mode: rawMode } = data;
  const scopes = normalizeScopes(data.scopes);
  const reason = data.reason.slice(0, 200);
  const mode: 'blocking' | 'async' = rawMode === 'async' ? 'async' : 'blocking';
  const roles = normalizeRoles(data.roles);
  // Delegate without scopes OR without roles is the old bug (workers get random
  // alphabetical dirs / default dev+qa). Re-decide as direct — the model should
  // have named scopes AND roles.
  if (strategy === 'delegate' && (scopes.length === 0 || roles.length === 0)) {
    debugLog('[StrategyDecider] delegate without scopes/roles — failing open to direct');
    return { strategy: 'direct', reason: 'delegate without scopes/roles', scopes: [], mode, roles: [] };
  }
  return { strategy, reason, scopes: scopes.slice(0, 4), mode, roles };
}

/** Keep the non-empty trimmed scopes. */
function normalizeScopes(scopes: unknown[]): string[] {
  return scopes
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map((s) => s.trim());
}

/** Keep the known agent roles (max 4). */
function normalizeRoles(roles: unknown[]): string[] {
  return roles
    .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    .map((r) => r.trim())
    .filter((r) => KNOWN_AGENT_ROLES.includes(r))
    .slice(0, 4);
}
