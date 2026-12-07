/**
 * Pure SQL-string helpers shared by the PostgreSQL adapters — SA4E-335 hardening.
 *
 * Why a separate module: PostgresAdapter sits at its 200-line budget, and both
 * PG adapters shared the same naive `?`→$n replacement, which corrupts `?`
 * inside string literals. Pure functions keep the adapters lean and testable.
 */

export interface InsertTarget {
  /** Stable cache key (as parsed). */
  key: string;
  /** Schema for the information_schema lookup (default: public). */
  schema: string;
  /** Unqualified table name. */
  table: string;
}

/**
 * Restore camelCase column keys that PostgreSQL lowercased.
 *
 * Why: SQL like `SELECT f.relative_path AS filePath` is folded by Postgres to
 * `filepath` (unquoted identifiers are case-insensitive and come back
 * lowercased in `pg` row objects). The codebase's `SearchResult` /
 * `SymbolInfo` / traversal types expect `filePath` / `startLine`. SQLite
 * preserves the alias case, so this was only ever broken on Postgres — the
 * `code_search` tool returned `File: undefined:undefined` there.
 *
 * The real alias casing is recovered from the SQL text (single source of
 * truth): for every `... as <alias>` / `... <alias>` projection we map the
 * lowercased key back to the exact alias. Only keys that (a) are missing in
 * their exact form and (b) match a known alias are restored, so genuine
 * all-lowercase columns (`id`, `tablename`) and snake_case aliases are
 * untouched. Idempotent (a second pass is a no-op).
 */
export function restoreCamelCaseKeys<T>(row: T, sql?: string): T {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return row;
  const src = row as Record<string, unknown>;
  const aliasByLower = sql ? extractAliasCasing(sql) : undefined;
  if (!aliasByLower || aliasByLower.size === 0) return row;
  let out: Record<string, unknown> | null = null;
  for (const [lower, exact] of aliasByLower) {
    if (exact === lower) continue; // alias was already lowercase
    if (Object.prototype.hasOwnProperty.call(src, exact)) continue; // exact key present
    if (!Object.prototype.hasOwnProperty.call(src, lower)) continue; // no folded key
    if (out === null) out = { ...src };
    out[exact] = src[lower];
  }
  return (out ?? src) as T;
}

/** Map `restoreCamelCaseKeys` over a result array (leaves non-arrays intact). */
export function restoreCamelCaseRows<T>(rows: T[], sql?: string): T[] {
  if (!Array.isArray(rows)) return rows;
  return rows.map((r) => restoreCamelCaseKeys(r, sql));
}

/**
 * Parse `SELECT ... AS alias` / `... alias` projections and build a
 * lowercased-alias → exact-alias map. Handles both explicit `AS alias` and
 * bare trailing aliases (`SELECT expr alias FROM`). Best-effort: ignores
 * string literals; the caller treats a missing alias as "leave the key be".
 */
function extractAliasCasing(sql: string): Map<string, string> {
  const map = new Map<string, string>();
  const add = (raw: string): void => {
    const alias = raw.startsWith('"') ? raw.slice(1, -1).replace(/""/g, '"') : raw;
    if (alias) map.set(alias.toLowerCase(), alias);
  };
  // 1) Explicit `AS alias` (alias may be bare or "quoted").
  const asRe = /\bAS\s+("[^"]+"|[A-Za-z_][A-Za-z0-9_$]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = asRe.exec(sql)) !== null) add(m[1]!);
  // 2) Bare trailing alias: `... expr alias\n  FROM` — capture the identifier
  //    between a projection expression and FROM (handles `SELECT id, filePath FROM`).
  const bareRe = /,\s*(?:[^,]*?\s)?([A-Za-z_][A-Za-z0-9_$]*)\s+from\b/gi;
  while ((m = bareRe.exec(sql)) !== null) add(m[1]!);
  return map;
}

/**
 * Convert ? placeholders to $1, $2, ... for the pg driver — skipping any `?`
 * inside single-quoted string literals ('' doubling is the literal escape).
 */
export function translatePlaceholders(sql: string): string {
  let idx = 0;
  let out = '';
  let inString = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (inString) {
      out += ch;
      if (ch === "'") {
        if (sql[i + 1] === "'") { out += "'"; i++; } else { inString = false; }
      }
      continue;
    }
    if (ch === "'") {
      inString = true;
      out += ch;
    } else if (ch === '?') {
      out += `$${++idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Extract the target table of an INSERT statement (bare or quoted, optional
 * schema). Bare identifiers are lowercased (PG semantics); returns null when
 * the target is unparsable so callers can fall back to plain INSERT.
 */
export function parseInsertTarget(sql: string): InsertTarget | null {
  const m = /^\s*INSERT\s+INTO\s+(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_.$]*))/i.exec(sql);
  if (!m) return null;
  if (m[1] !== undefined) return { key: `"${m[1]}"`, schema: 'public', table: m[1] };
  const name = m[2].toLowerCase();
  const dot = name.lastIndexOf('.');
  if (dot === -1) return { key: name, schema: 'public', table: name };
  return { key: name, schema: name.slice(0, dot), table: name.slice(dot + 1) };
}

/**
 * Validate and quote a table identifier — throws on anything unsafe so a
 * caller-controlled name can never reach SQL as raw interpolation (SQLi guard).
 */
export function quoteIdentifier(name: string): string {
  const t = name.trim();
  if (!t) throw new Error('Empty table identifier');
  return t.split('.').map((seg) => {
    const isQuoted = seg.length >= 2 && seg.startsWith('"') && seg.endsWith('"');
    const bare = isQuoted ? seg.slice(1, -1) : seg;
    if (!/^[A-Za-z_][A-Za-z0-9_$]*$/.test(bare) && !isQuoted) {
      throw new Error(`Unsafe table identifier: ${name}`);
    }
    return `"${bare.replace(/"/g, '""')}"`;
  }).join('.');
}
