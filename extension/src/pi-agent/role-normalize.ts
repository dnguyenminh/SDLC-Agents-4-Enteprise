/**
 * SA4E-445 item 2 — canonical pipeline-role normalization.
 *
 * Agent definition files and peer_spawn_* tools carry role ids such as
 * `dev-agent` / `qa-agent`, while ROLE_TOOL_PREFIXES and ROLE_SKILL_IDS are
 * keyed by canonical role names (`DEV`, `QA`, ...). Exact-key lookups treated
 * those ids as unknown roles and failed OPEN, loading every phase's tools,
 * skills and steering into a 16K context.
 *
 * This module is the ONE place that maps a role id onto its canonical key.
 * Unknown roles are returned as-is (trimmed) so the documented BR-07
 * fail-open behavior is preserved for genuinely foreign roles.
 */

/** Canonical role keys — the keys of ROLE_TOOL_PREFIXES / ROLE_SKILL_IDS. */
export const CANONICAL_ROLES: readonly string[] = [
  'SM',
  'BA',
  'SA',
  'TA',
  'DEV',
  'QA',
  'DevOps',
  'UI',
  'Security',
];

/** Lower-case canonical index — built once (O(1) lookup per call). */
const CANONICAL_BY_LOWER: ReadonlyMap<string, string> = new Map(
  CANONICAL_ROLES.map((role) => [role.toLowerCase(), role])
);

/** Strips a trailing `-agent` / `_agent` / ` agent` suffix from a lower-case id. */
function stripAgentSuffix(lower: string): string {
  return lower.replace(/[-_\s]+agent$/, '');
}

/**
 * Maps an agent role id onto its canonical role key (case-insensitive, trimmed).
 *
 * `'dev-agent' | 'dev' | 'DEV'` → `'DEV'`; `'qa-agent'` → `'QA'`;
 * `'devops-agent'` → `'DevOps'`; `'security-agent'` → `'Security'`.
 * Empty/absent/unknown roles are returned as-is so callers keep their
 * fail-open contract (BR-07).
 */
export function normalizeAgentRole(role: string | undefined | null): string {
  const raw = (role ?? '').trim();
  if (!raw) return raw;
  const lower = raw.toLowerCase();
  const canonical = CANONICAL_BY_LOWER.get(lower) ?? CANONICAL_BY_LOWER.get(stripAgentSuffix(lower));
  return canonical ?? raw;
}

/** True when the role resolves to a canonical role key. */
export function isCanonicalAgentRole(role: string | undefined | null): boolean {
  const normalized = normalizeAgentRole(role);
  return normalized !== '' && CANONICAL_BY_LOWER.has(normalized.toLowerCase());
}
