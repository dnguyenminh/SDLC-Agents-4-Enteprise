/**
 * Group C (design-c §6.2): rule-based match of a task against a responsibility profile. No LLM.
 * Hard evidence (execution rule, create-verb before a `doesNot` object) gives `out_of_scope` for a
 * non-lenient receiver whatever the `does` hits; lenient receivers (freshly spawned workers) need more.
 */
import type { LoadedProfile, MatchResult } from './models/responsibility-profile.js';
import { ROLE_KEYWORDS } from './models/role-keywords.js';
import { CREATE_VERBS, needsExecution, normalizeTokens } from './task-normalizer.js';
import { buildProfile } from './role-profiles.js';

const CREATE_WINDOW = 4;

/** Start indexes where `kw` occurs as a contiguous run in `tokens`. */
function runStarts(tokens: string[], kw: string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + kw.length <= tokens.length; i++) {
    if (kw.every((k, j) => tokens[i + j] === k)) out.push(i);
  }
  return out;
}

/** Distinct keyword arrays (by joined key) that hit, with their first start index. */
function hitsOf(tokens: string[], keywords: string[][]): Array<{ kw: string[]; at: number }> {
  const seen = new Set<string>();
  const hits: Array<{ kw: string[]; at: number }> = [];
  for (const kw of keywords) {
    const key = kw.join(' ');
    const starts = seen.has(key) ? [] : runStarts(tokens, kw);
    if (starts.length > 0) { seen.add(key); hits.push({ kw, at: starts[0] }); }
  }
  return hits;
}

/** First create-verb within CREATE_WINDOW tokens before `at`. */
function createVerbBefore(tokens: string[], at: number): string | undefined {
  return tokens.slice(Math.max(0, at - CREATE_WINDOW), at).find((t) => CREATE_VERBS.includes(t));
}

function verdictOf(m: { doesHits: number; doesNotHits: number; hard: boolean; exec: boolean }, lenient: boolean): MatchResult['verdict'] {
  const { doesHits, doesNotHits, hard, exec } = m;
  if (lenient) {
    const out = (doesNotHits >= 2 && doesHits === 0) || (exec && doesHits === 0);
    return out ? 'out_of_scope' : doesHits >= 1 && doesNotHits === 0 ? 'in_scope' : 'unknown';
  }
  if (hard || (doesNotHits >= 1 && doesHits <= doesNotHits)) return 'out_of_scope';
  return doesHits >= 1 ? 'in_scope' : 'unknown';
}

/** Matches `task` against `profile`. `lenient` is true only for a freshly spawned receiver. */
export function matchTaskToProfile(task: string, profile: LoadedProfile, opts: { lenient: boolean }): MatchResult {
  const tokens = normalizeTokens(task);
  const does = hitsOf(tokens, profile.doesTokens);
  const doesNot = hitsOf(tokens, profile.doesNotTokens);
  const exec = profile.cannotExecute && needsExecution(task);
  const created = doesNot.map((h) => ({ h, verb: createVerbBefore(tokens, h.at) })).find((x) => x.verb);
  const doesNotHits = doesNot.length + (exec ? 1 : 0);
  const verdict = verdictOf({ doesHits: does.length, doesNotHits, hard: exec || !!created, exec }, opts.lenient);
  const objIdx = created ? profile.doesNotTokens.indexOf(created.h.kw) : -1;
  return {
    verdict, doesHits: does.length, doesNotHits, executionRule: exec,
    ...(created && objIdx >= 0 ? { reasonVerb: created.verb, reasonObject: profile.doesNot[objIdx] } : {}),
  };
}

/** Best role for a task among the known roles, never an excluded or out-of-scope one. */
export function bestRoleFor(task: string, excludeRoles: readonly string[]): string {
  let best = ['dev-agent', 'qa-agent', 'sa-agent'].find((r) => !excludeRoles.includes(r)) ?? 'dev-agent';
  let bestScore = 0;
  for (const role of Object.keys(ROLE_KEYWORDS)) {
    if (excludeRoles.includes(role)) continue;
    const prof = buildProfile(role, undefined);
    const m = matchTaskToProfile(task, prof, { lenient: false });
    const score = m.doesHits - 2 * m.doesNotHits;
    if (m.verdict !== 'out_of_scope' && score > bestScore) { best = role; bestScore = score; }
  }
  return best;
}
