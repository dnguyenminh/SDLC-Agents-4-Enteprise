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
  // SA4E-454 fix: only an EXPLICIT "low" is uncertainty — everything else
  // (missing field, legacy replies, junk) is high so no debate is forced.
  const confidence: 'high' | 'low' = data.confidence === 'low' ? 'low' : 'high';
  const lesson = normalizeLesson(data.lesson);
  // SA4E-454 Part 1: accessMode defaults to 'write' for backward compatibility
  const accessMode: 'read-only' | 'write' = data.accessMode === 'read-only' ? 'read-only' : 'write';
  // Delegate without scopes OR without roles is the old bug (workers get random
  // alphabetical dirs / default dev+qa). Re-decide as direct — the model should
  // have named scopes AND roles.
  if (strategy === 'delegate' && (scopes.length === 0 || roles.length === 0)) {
    debugLog('[StrategyDecider] delegate without scopes/roles — failing open to direct');
    return { strategy: 'direct', reason: 'delegate without scopes/roles', scopes: [], mode, roles: [], confidence, lesson, accessMode };
  }
  return { strategy, reason, scopes: scopes.slice(0, 4), mode, roles, confidence, lesson, accessMode };
}

/**
 * SA4E-454: validate the optional distilled lesson — keep it ONLY when every
 * required field is a non-empty string and the confidence enum is valid.
 */
function normalizeLesson(raw: unknown): StrategyDecision['lesson'] {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const l = raw as Record<string, unknown>;
  const str = (v: unknown) => typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
  const situation = str(l.situation);
  const wrongApproach = str(l.wrongApproach);
  const betterApproach = str(l.betterApproach);
  const evidence = str(l.evidence);
  const confidence = l.confidence === 'high' || l.confidence === 'medium' || l.confidence === 'low'
    ? l.confidence
    : undefined;
  if (!situation || !wrongApproach || !betterApproach || !evidence || !confidence) return undefined;
  return { situation, wrongApproach, betterApproach, evidence, confidence };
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
