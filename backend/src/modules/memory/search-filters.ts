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
});

/** Parsed filter args: explicit type (if any) + scope + extra narrowing. */
export interface ParsedSearchFilters {
  type?: string;
  /** SA4E-445 JJ14: concrete scope requested by the caller ('all' = every visible scope). */
  scope?: SearchScopeArg;
  filters: SearchFilters;
}

/** Split a comma-separated or array tag list into trimmed, non-empty tags. */
function toTagList(tags: string | string[] | undefined): string[] | undefined {
  if (tags === undefined) return undefined;
  const list = (Array.isArray(tags) ? tags : tags.split(',')).map((t) => t.trim()).filter(Boolean);
  return list.length > 0 ? list : undefined;
}

/**
 * Validate filter args from an MCP call.
 * @param args - Raw tool arguments
 * @returns Parsed filters, or an error message naming the bad field
 */
export function parseSearchFilters(args: Record<string, unknown>): ParsedSearchFilters | { error: string } {
  const parsed = SearchFilterArgsSchema.safeParse({
    type: args.type, source_prefix: args.source_prefix, tags: args.tags, module: args.module, scope: args.scope,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: `Invalid ${issue?.path.join('.') || 'filter'}: ${issue?.message ?? 'bad value'}` };
  }
  const { type, source_prefix, tags, module, scope } = parsed.data;
  const filters = { sourcePrefix: source_prefix, tags: toTagList(tags), module: module ? normalizeModulePath(module) : undefined };
  return { type, scope: normalizeScopeArg(scope), filters };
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
