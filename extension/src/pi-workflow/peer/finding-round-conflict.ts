/**
 * SA4E-445 Bug #5 — ROUND CONFLICT detection.
 *
 * A "verify" round that reports a COMPLETELY DIFFERENT finding set than round 1
 * (zero shared citations) is a contradiction to surface, never a reason to
 * silently treat one round as superseding the other. Grouping is by role +
 * base scope so `X`, `X (retry)` and `X (verify)` of one scope group together.
 */

/** One round's citations, used for round-mismatch detection. */
export interface RoundCitation { scope: string; role: string; round: number; refs: string[] }

/** Refs ending in a source extension are files, never symbols. */
const FILE_LIKE = /\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)$/i;

/**
 * Strip worker-title suffixes so `X`, `X (retry)` and `X (verify)` of one
 * scope group together (the verifier stores its title, not the base scope).
 */
function baseScope(scope: string): string {
  return scope.replace(/(?:\s*\((?:verify|retry)\))+\s*$/i, '');
}

/** Group rows by role + base scope. */
function groupRounds(rows: RoundCitation[]): Map<string, RoundCitation[]> {
  const groups = new Map<string, RoundCitation[]>();
  for (const r of rows) {
    const key = `${r.role}::${baseScope(r.scope)}`;
    const g = groups.get(key) ?? [];
    g.push(r);
    groups.set(key, g);
  }
  return groups;
}

/**
 * Two refs match when equal, or both are files and one path is a suffix of
 * the other (same file cited at different depths: `server/HttpServer.ts` vs
 * `backend/src/server/HttpServer.ts`) — same-basename files in DIFFERENT
 * directories stay distinct so a genuine mismatch is still caught.
 */
function refsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (!FILE_LIKE.test(a) || !FILE_LIKE.test(b)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return long.endsWith(`/${short}`);
}

/** Conflicts between the earliest and latest round of ONE scope. */
function scopeConflicts(group: RoundCitation[]): string[] {
  const rounds = [...new Set(group.map((r) => r.round))].sort((a, b) => a - b);
  if (rounds.length < 2) return [];
  const first = group.find((r) => r.round === rounds[0]!)!;
  const last = group.find((r) => r.round === rounds[rounds.length - 1]!)!;
  if (first.refs.length === 0 || last.refs.length === 0) return [];
  const overlap = last.refs.some((lr) => first.refs.some((fr) => refsMatch(fr, lr)));
  if (overlap) return [];
  return [
    `ROUND CONFLICT — scope "${first.scope}" (${first.role}): round ${first.round} and round ${last.round} cite NO common file/symbol. ` +
    'Report it as a CONFLICT for human investigation — do NOT treat one round as superseding the other.',
  ];
}

/**
 * Two rounds of the same scope+role whose citations share NOTHING are a
 * contradiction to report — never a reason to drop one round silently.
 */
export function detectRoundConflicts(rows: RoundCitation[]): string[] {
  const out: string[] = [];
  for (const g of groupRounds(rows).values()) out.push(...scopeConflicts(g));
  return out;
}
