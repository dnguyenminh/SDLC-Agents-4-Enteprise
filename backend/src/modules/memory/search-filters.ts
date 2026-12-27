/**
 * SA4E-445 — KB search filter models.
 *
 * Worker findings are ingested with their own knowledge type
 * (WORKER_FINDING) so they never pollute normal KB searches: every search
 * EXCLUDES that type unless the caller asks for it explicitly. Callers can
 * further narrow by source prefix (e.g. one chat session) and by tags.
 *
 * SA4E-445 Z5: the delegated task briefs (`WORKER_TASK`) are hidden the same
 * way — a brief is an INTERNAL artefact of one delegation round, never a
 * knowledge item a normal search should return.
 *
 * SA4E-468: `include_worker_findings` lifts the WORKER_FINDING exclusion for
 * ONE session only. It is fail-closed: the caller MUST supply a session-shaped
 * `source_prefix` (the session id lives in the `source` path — there is no
 * session column), so a worker-findings search can never widen into another
 * session. `WORKER_TASK` stays excluded always.
 */
import { z } from 'zod';
import type { KBScope } from './models.js';

/** Knowledge type for raw/unverified worker output (session-scoped evidence). */
export const WORKER_FINDING_TYPE = 'WORKER_FINDING';

/**
 * SA4E-445 Z5: knowledge type for the persisted delegated task briefs
 * (the claim-check payloads — hidden from normal `mem_search`).
 */
export const WORKER_TASK_TYPE = 'WORKER_TASK';

/** Types hidden from searches that do not name a type explicitly. */
export const DEFAULT_EXCLUDED_TYPES: readonly string[] = [WORKER_FINDING_TYPE, WORKER_TASK_TYPE];

/**
 * SA4E-445 JJ14 — scope values accepted by `mem_search`.
 * 'ALL' is the meta value ("every scope visible to the caller's project",
 * SA4E-26 semantics) and is normalized to lowercase 'all' by the parser.
 */
export const SCOPE_ARGS = ['USER', 'WORKSPACE', 'PROJECT', 'SHARED', 'ALL'] as const;

/** Scope the caller explicitly asked for ('all' = no scope narrowing). */
export type SearchScopeArg = KBScope | 'all';

/** Optional narrowing applied on top of tier/type/scope filters. */
export interface SearchFilters {
  /** Only entries whose `source` starts with this prefix. */
  sourcePrefix?: string;
  /** Only entries carrying ALL of these tags (exact, comma-separated storage). */
  tags?: string[];
  /**
   * SA4E-445 v2.11: only entries tagged `module:<path>` where the stored path
   * is a PREFIX of the query (e.g. query "backend" matches "backend/src/admin").
   * Matched against the `module:` tag, not a dedicated column — no schema change.
   */
  module?: string;
  /**
   * SA4E-468: mode flag — lift the WORKER_FINDING exclusion for the session
   * addressed by `sourcePrefix`. Undefined/false ⇒ the default exclusion
   * applies (the behaviour is bit-for-bit unchanged).
   */
  includeWorkerFindings?: boolean;
  /** SA4E-481: match entries for this normalized git branch/worktree ref name. */
  refName?: string | null;
  /** SA4E-481: Pass 2 fallback — match only entries with `ref_name IS NULL`. */
  refNameNullOnly?: boolean;
}

/** mem_search / mem_list filter args as received over MCP. */
export const SearchFilterArgsSchema = z.object({
  type: z.string().trim().min(1).transform((t) => t.toUpperCase()).optional(),
  source_prefix: z.string().trim().min(1).optional(),
  tags: z.union([z.string(), z.array(z.string())]).optional(),
  /** SA4E-445 v2.11: module path filter (matched against `module:<path>` tags, prefix semantics). */
  module: z.string().trim().min(1).optional(),
  /** SA4E-445 JJ14: scope filter that the tool schema has always advertised. */
  scope: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
    z.enum(SCOPE_ARGS).optional(),
  ),
  /**
   * SA4E-468: include the WORKER_FINDING entries of ONE session.
   * A non-boolean value is rejected by this schema (TDD §13.3).
   */
  include_worker_findings: z.boolean().optional(),
  /** SA4E-481: optional git branch/worktree ref name filter. */
  ref_name: z.string().trim().min(1).optional(),
});

/** Parsed filter args: explicit type (if any) + scope + extra narrowing. */
export interface ParsedSearchFilters {
  type?: string;
  /** SA4E-445 JJ14: concrete scope requested by the caller ('all' = every visible scope). */
  scope?: SearchScopeArg;
  filters: SearchFilters;
  /**
   * SA4E-468: the mode flag — kept top-level, next to `type` and `scope`
   * (TDD §9.5); mirrored into `filters.includeWorkerFindings` so the SQL
   * builder has a single source of truth.
   */
  includeWorkerFindings?: boolean;
  /** SA4E-481: match entries for this normalized git branch/worktree ref name. */
  refName?: string | null;
  /** SA4E-481: Pass 2 fallback — match only entries with `ref_name IS NULL`. */
  refNameNullOnly?: boolean;
}

/**
 * SA4E-468 — the session-shaped source prefixes accepted with
 * `include_worker_findings`.
 *
 * Grounded in the 2026-12-16 prod measurement: all 28,589 WORKER_FINDING rows
 * have a UUID as their 2nd path segment. The trailing `/` is required so the
 * prefix addresses ONE session, never a root.
 *
 * NOTE: this is the canonical regex — the TDD §9.3 snippet has a misplaced `/`
 * and cannot compile.
 */
const WORKER_SESSION_PREFIX_RE = /^(worker-findings|worker-verdicts|temp-kb)\/[0-9a-f-]{8,}\//i;

/**
 * SA4E-468 — the fail-closed gate for `include_worker_findings`.
 *
 * Without a session-shaped `source_prefix` the call would return every worker
 * finding of every session (a cross-session leak), so the request is REJECTED
 * instead of being broadened.
 * @param includeWorkerFindings - The requested mode flag
 * @param sourcePrefix - The caller's `source_prefix` (may be undefined)
 * @returns `{ ok: true }` or `{ ok: false, error }` naming the violated rule
 */
export function validateWorkerFindingsRequest(
  includeWorkerFindings: boolean | undefined,
  sourcePrefix: string | undefined,
): { ok: true } | { ok: false; error: string } {
  if (!includeWorkerFindings) return { ok: true };
  if (!sourcePrefix) {
    return { ok: false, error: 'include_worker_findings requires source_prefix (e.g. "worker-findings/<sessionId>/")' };
  }
  if (!WORKER_SESSION_PREFIX_RE.test(sourcePrefix)) {
    return { ok: false, error: 'include_worker_findings requires a session-shaped source_prefix (worker-findings|worker-verdicts|temp-kb)/<uuid>/' };
  }
  return { ok: true };
}

/** Split a comma-separated or array tag list into trimmed, non-empty tags. */
function toTagList(tags: string | string[] | undefined): string[] | undefined {
  if (tags === undefined) return undefined;
  const list = (Array.isArray(tags) ? tags : tags.split(',')).map((t) => t.trim()).filter(Boolean);
  return list.length > 0 ? list : undefined;
}

/**
 * Validate filter args from an MCP call.
 *
 * SA4E-468: the `include_worker_findings` flag is PARSED here but NOT
 * validated here — the fail-closed gate lives in
 * {@link validateWorkerFindingsRequest} and is called by the dispatcher.
 * @param args - Raw tool arguments
 * @returns Parsed filters, or an error message naming the bad field
 */
export function parseSearchFilters(args: Record<string, unknown>): ParsedSearchFilters | { error: string } {
  const parsed = SearchFilterArgsSchema.safeParse({
    type: args.type, source_prefix: args.source_prefix, tags: args.tags, module: args.module, scope: args.scope,
    include_worker_findings: args.include_worker_findings,
    ref_name: args.ref_name,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: `Invalid ${issue?.path.join('.') || 'filter'}: ${issue?.message ?? 'bad value'}` };
  }
  const { type, source_prefix, tags, module, scope, include_worker_findings, ref_name } = parsed.data;
  const filters = {
    sourcePrefix: source_prefix, tags: toTagList(tags), module: module ? normalizeModulePath(module) : undefined,
    includeWorkerFindings: include_worker_findings,
    refName: ref_name ?? null,
  };
  return { type, scope: normalizeScopeArg(scope), filters, includeWorkerFindings: include_worker_findings };
}

/** Map the uppercased meta value 'ALL' back to the lowercase 'all' contract. */
function normalizeScopeArg(scope: 'USER' | 'WORKSPACE' | 'PROJECT' | 'SHARED' | 'ALL' | undefined): SearchScopeArg | undefined {
  return scope === 'ALL' ? 'all' : scope;
}

/**
 * SA4E-445 v2.11 — normalize a module path for `module:` tag matching.
 * - lowercase, backslash → forward slash, trim, strip leading ./ and trailing /
 * - "backend\\src\\admin/" → "backend/src/admin"
 * - "." / "./" / "" → undefined (no module filter)
 */
export function normalizeModulePath(input: string): string | undefined {
  const cleaned = input.trim().toLowerCase().replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
  if (!cleaned || cleaned === '.') return undefined;
  return cleaned;
}
