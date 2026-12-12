/** Query layer search backends — FTS5 / tsvector / ILIKE (BR-18 extraction). */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { buildCodeScopeFilter, type CodeScopeFilter } from './code-intel-isolation.js';
import type { SearchResult, SymbolInfo } from './query-utils.js';
import { SYMBOL_COLUMNS, sanitizeFtsQuery, sanitizeLikeQuery } from './query-utils.js';

/** Dual-dialect entry point: SQLite FTS5, PostgreSQL tsvector, ILIKE fallback. */
export async function searchCode(
  adapter: DatabaseAdapter,
  projectId: string | undefined,
  query: string,
  limit = 20,
): Promise<SearchResult[]> {
  const scope = buildCodeScopeFilter(projectId, 's');
  if (adapter.getEngine() === 'sqlite') {
    try {
      return await searchCodeSqlite(adapter, scope, sanitizeFtsQuery(query), limit);
    } catch {
      return [];
    }
  }
  return searchCodePortable(adapter, scope, query, limit);
}

/** SQLite FTS5 search against the symbols_fts virtual table. */
async function searchCodeSqlite(
  adapter: DatabaseAdapter,
  scope: CodeScopeFilter,
  ftsQuery: string,
  limit: number,
): Promise<SearchResult[]> {
  return adapter.allAsync<SearchResult>(
    `SELECT s.name, s.kind, s.signature, f.relative_path as filePath,
            s.start_line as startLine, s.end_line as endLine,
            s.doc_comment as docComment, rank
     FROM symbols_fts
     JOIN symbols s ON symbols_fts.rowid = s.id
     JOIN files f ON s.file_id = f.id
     WHERE symbols_fts MATCH ? AND ${scope.clause}
     ORDER BY rank LIMIT ?`,
    [ftsQuery, ...scope.params, limit],
  );
}

/**
 * Full-text search for PostgreSQL using the `search_tsv` tsvector column
 * (created by the graph migrator). Ranks by ts_rank and falls back to an
 * ILIKE substring search when the query has no usable full-text terms.
 */
async function searchCodePortable(
  adapter: DatabaseAdapter,
  scope: CodeScopeFilter,
  query: string,
  limit: number,
): Promise<SearchResult[]> {
  const tsTerms = sanitizeLikeQuery(query);
  if (adapter.getEngine() === 'postgresql' && tsTerms) {
    const rows = await searchCodePostgresFts(adapter, scope, tsTerms, limit);
    if (rows.length > 0) return rows;
  }
  return searchCodeLike(adapter, scope, tsTerms, limit);
}

/**
 * Build a safe to_tsquery fragment from one search term. Only word characters
 * survive — a path like `c:\Users\...\settings.json` splits into its name
 * tokens joined with AND. to_tsquery syntax characters (& | ! ( ) : ' \ *) can
 * therefore never come from user input, so arbitrary terms can neither raise a
 * syntax error nor inject tsquery operators.
 */
function toSafeTsQueryTerm(term: string): string {
  return (term.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).join(' & ');
}

/** PostgreSQL tsvector full-text search ranked by ts_rank. */
async function searchCodePostgresFts(
  adapter: DatabaseAdapter,
  scope: CodeScopeFilter,
  terms: string,
  limit: number,
): Promise<SearchResult[]> {
  const tsQuery = terms.split(/\s+/).filter(Boolean).map(toSafeTsQueryTerm).filter(Boolean).join(' | ');
  if (!tsQuery) return []; // no word-like tokens → caller falls back to ILIKE
  return adapter.allAsync<SearchResult>(
    `SELECT s.name, s.kind, s.signature, f.relative_path as filePath,
            s.start_line as startLine, s.end_line as endLine,
            s.doc_comment as docComment,
            ts_rank(s.search_tsv, to_tsquery('english', ?)) as rank
     FROM symbols s
     JOIN files f ON s.file_id = f.id
     WHERE s.search_tsv @@ to_tsquery('english', ?) AND ${scope.clause}
     ORDER BY rank DESC LIMIT ?`,
    [tsQuery, tsQuery, ...scope.params, limit],
  );
}

/**
 * Portable ILIKE substring search — used as the PostgreSQL fallback and for
 * any other non-SQLite engine. Matches name, signature and doc comment.
 */
async function searchCodeLike(
  adapter: DatabaseAdapter,
  scope: CodeScopeFilter,
  terms: string,
  limit: number,
): Promise<SearchResult[]> {
  const pattern = `%${terms}%`;
  return adapter.allAsync<SearchResult>(
    `SELECT s.name, s.kind, s.signature, f.relative_path as filePath,
            s.start_line as startLine, s.end_line as endLine,
            s.doc_comment as docComment, 0 as rank
     FROM symbols s
     JOIN files f ON s.file_id = f.id
     WHERE (s.name ILIKE ? OR s.signature ILIKE ? OR s.doc_comment ILIKE ?)
       AND ${scope.clause}
     ORDER BY s.name LIMIT ?`,
    [pattern, pattern, pattern, ...scope.params, limit],
  );
}

/**
 * SA4E-445 v2.11 — list symbols whose FILE PATH starts with a module prefix.
 *
 * Root cause it closes: `searchCode` goes through the FTS5 `symbols_fts`
 * virtual table, which indexes ONLY name/signature/doc_comment/kind — the file
 * path is NOT indexed (backend/src/engine/db/schema.ts). On top of that,
 * `sanitizeFtsQuery('backend/src/engine/tools')` turns the path into four
 * whitespace tokens that FTS5 AND-s together, so a module-path query can never
 * match anything. A module pipeline therefore needs a PATH query, not a text
 * query.
 *
 * Prefix semantics with a path boundary: "backend/src/engine" matches
 * "backend/src/engine/tools/x.ts" but NOT "backend/src/enginefoo/x.ts".
 *
 * Rows are ordered API-surface first (classes/interfaces/types), then by file
 * and line, so a capped result is a useful module map rather than an arbitrary
 * slice of the alphabet.
 */
export async function findSymbolsByPathPrefix(
  adapter: DatabaseAdapter,
  projectId: string | undefined,
  pathPrefix: string,
  limit = 50,
): Promise<SymbolInfo[]> {
  const scope = buildCodeScopeFilter(projectId, 's');
  const prefix = sanitizeLikeQuery(pathPrefix);
  if (!prefix) return [];
  const like = adapter.getEngine() === 'postgresql' ? 'ILIKE' : 'LIKE';
  const boundary = `(f.relative_path ${like} ? ESCAPE '\\' OR f.relative_path ${like} ? ESCAPE '\\')`;
  return adapter.allAsync<SymbolInfo>(
    `SELECT ${SYMBOL_COLUMNS} FROM symbols s
       JOIN files f ON s.file_id = f.id
      WHERE ${boundary} AND ${scope.clause}
      ORDER BY CASE s.kind WHEN 'class' THEN 0 WHEN 'interface' THEN 1
                           WHEN 'type' THEN 2 WHEN 'type_alias' THEN 2
                           WHEN 'enum' THEN 3 WHEN 'function' THEN 4 ELSE 5 END,
               f.relative_path, s.start_line
      LIMIT ?`,
    [`${prefix}/%`, prefix, ...scope.params, limit],
  );
}
