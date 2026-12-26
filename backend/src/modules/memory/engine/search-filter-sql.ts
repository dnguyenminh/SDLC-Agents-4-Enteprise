/**
 * SA4E-445 — SQL builder for KB search filters (type exclusion, source
 * prefix, tags, module). Dialect-portable: plain LIKE with an explicit '!'
 * escape character works the same on SQLite, PostgreSQL and MySQL.
 */
import {
  DEFAULT_EXCLUDED_TYPES, WORKER_FINDING_TYPE, type SearchFilters,
} from '../search-filters.js';

/** WHERE fragments + their positional params. */
export interface FilterSql {
  clauses: string[];
  params: unknown[];
}

/** SA4E-468 — the options that change the filter MODE (not its narrowing). */
export interface SearchFilterOptions {
  /**
   * Lift the WORKER_FINDING exclusion for the session addressed by
   * `filters.sourcePrefix`. WORKER_TASK stays excluded always.
   */
  includeWorkerFindings?: boolean;
  /**
   * SA4E-461 Wave 2 — skip the Pega symbols dual-read (IC-43). The hybrid
   * BM25 leg fuses on `knowledge_entries.id`; symbols live in a DIFFERENT id
   * space (collision risk) and Pega knowledge rides the dedicated GraphLeg.
   * The legacy `mem_search` behaviour (flag off) is unchanged.
   */
  skipPegaDualRead?: boolean;
  /**
   * SA4E-461 Wave 2 — the FTS-error hook (IC-43 "lỗi không bị nuốt"). When
   * provided it REPLACES the legacy `console.warn` swallow: the caller
   * (Bm25Leg) surfaces the error instead of an empty silent result.
   */
  onFtsError?: (err: Error) => void;
}

/**
 * SA4E-461 Wave 2 — report an FTS failure (IC-43). With the hybrid hook the
 * error is surfaced to the caller; without it the legacy console.warn
 * behaviour is preserved bit-for-bit.
 */
export function reportFtsError(
  hook: ((err: Error) => void) | undefined, err: unknown, engineName: string,
): void {
  if (hook) {
    hook(err instanceof Error ? err : new Error(String(err)));
    return;
  }
  console.warn(`[MemoryEngine] search ${engineName} fts failed`, err);
}

/** Escape LIKE wildcards with '!' (paired with ESCAPE '!'). */
function escapeLike(value: string): string {
  return value.replace(/[!%_]/g, (c) => `!${c}`);
}

/** Column reference with optional table alias. */
function col(alias: string | undefined, name: string): string {
  return alias ? `${alias}.${name}` : name;
}

/** Exact-tag match against comma-separated storage ("a,b,c"). */
function tagClause(tagsCol: string, tag: string, out: FilterSql): void {
  const t = escapeLike(tag);
  out.clauses.push(
    `(${tagsCol} = ? OR ${tagsCol} LIKE ? ESCAPE '!' OR ${tagsCol} LIKE ? ESCAPE '!' OR ${tagsCol} LIKE ? ESCAPE '!')`,
  );
  out.params.push(tag, `${t},%`, `%,${t}`, `%,${t},%`);
}

/**
 * SA4E-445 v2.11 — module filter clause (prefix semantics over `module:<path>` tags).
 *
 * The KB stores the module as a `module:<path>` tag. A query path is a
 * PREFIX: "backend" must match tags "module:backend", "module:backend/src",
 * "module:backend/src/admin" — but NOT "module:backendx".
 *
 * {@link moduleTagPatterns} is the SINGLE SOURCE OF TRUTH for those LIKE
 * patterns — `mem_search` (below) and `get_module_context`'s KB-card pull
 * both consume it, so the two retrieval paths cannot drift apart.
 *
 * Six patterns cover every position of the tag inside the comma-separated
 * string, with either a `/` (deeper path) or a boundary (comma / start / end)
 * after the queried prefix:
 *
 *   1. `module:<p>/%`   start, deeper path
 *   2. `module:<p>,%`   start, exact then comma
 *   3. `%,module:<p>/%` mid/end, deeper path
 *   4. `%,module:<p>,%` mid, exact then comma
 *   5. `%,module:<p>`   end, exact (no trailing comma)
 *   6. `module:<p>`     sole tag (no commas at all)
 */
export function moduleTagPatterns(modulePath: string): string[] {
  const p = escapeLike(modulePath);
  return [
    `module:${p}/%`,
    `module:${p},%`,
    `%,module:${p}/%`,
    `%,module:${p},%`,
    `%,module:${p}`,
    `module:${p}`,
  ];
}

/** Adds the module filter clause (using the canonical patterns) to the filter. */
function moduleClause(tagsCol: string, modulePath: string, out: FilterSql): void {
  const patterns = moduleTagPatterns(modulePath);
  out.clauses.push(
    `(${patterns.map(() => `${tagsCol} LIKE ? ESCAPE '!'`).join(' OR ')})`,
  );
  out.params.push(...patterns);
}

/**
 * SA4E-468 — the types hidden from a search without an explicit type.
 * With the flag on, only WORKER_FINDING is un-hidden; WORKER_TASK stays
 * excluded always (a delegated task brief is an internal artefact).
 */
function excludedTypes(includeWorker: boolean): readonly string[] {
  return includeWorker
    ? DEFAULT_EXCLUDED_TYPES.filter((t) => t !== WORKER_FINDING_TYPE)
    : DEFAULT_EXCLUDED_TYPES;
}

/**
 * SA4E-481 (SEC-05): ref_name isolation clause shared by legacy, hybrid
 * fusion, and the vector leg (Pass 1 active ref, Pass 2 explicit NULL fallback).
 */
export function buildRefFilterSql(
  filters: Pick<SearchFilters, 'refName' | 'refNameNullOnly'> | undefined,
  alias?: string,
): FilterSql {
  const out: FilterSql = { clauses: [], params: [] };
  if (filters?.refNameNullOnly) {
    out.clauses.push(`${col(alias, 'ref_name')} IS NULL`);
  } else if (filters?.refName) {
    out.clauses.push(`${col(alias, 'ref_name')} = ?`);
    out.params.push(filters.refName);
  }
  return out;
}

/**
 * Build filter clauses for knowledge_entries.
 * When no explicit type is requested, session-scoped types (WORKER_FINDING)
 * are excluded so they never add noise to normal searches.
 * @param explicitType - Type the caller asked for (disables default exclusion)
 * @param filters - Optional source-prefix / tags / module narrowing
 * @param alias - Table alias (e.g. 'ke') or undefined for bare columns
 * @param options - SA4E-468 mode flag (includeWorkerFindings)
 */
export function buildFilterSql(
  explicitType: string | undefined,
  filters: SearchFilters | undefined,
  alias?: string,
  options?: SearchFilterOptions,
): FilterSql {
  const includeWorker = options?.includeWorkerFindings ?? filters?.includeWorkerFindings ?? false;
  const out: FilterSql = { clauses: [], params: [] };
  const excluded = excludedTypes(includeWorker);
  if (!explicitType && excluded.length > 0) {
    // NULL-safe: a bare NOT IN would also drop legacy rows with type = NULL.
    const typeCol = col(alias, 'type');
    out.clauses.push(`(${typeCol} IS NULL OR ${typeCol} NOT IN (${excluded.map(() => '?').join(', ')}))`);
    out.params.push(...excluded);
  }
  // SA4E-468 defense-in-depth: the flag is only safe with a session prefix.
  if (includeWorker && !filters?.sourcePrefix) {
    throw new Error('include_worker_findings requires source_prefix (e.g. "worker-findings/<sessionId>/")');
  }
  if (filters?.sourcePrefix) {
    out.clauses.push(`${col(alias, 'source')} LIKE ? ESCAPE '!'`);
    out.params.push(`${escapeLike(filters.sourcePrefix)}%`);
  }
  for (const tag of filters?.tags ?? []) tagClause(col(alias, 'tags'), tag, out);
  if (filters?.module) moduleClause(col(alias, 'tags'), filters.module, out);
  const ref = buildRefFilterSql(filters, alias);
  out.clauses.push(...ref.clauses);
  out.params.push(...ref.params);
  return out;
}
