/**
 * MemoryEngine (facade) — facade for the KB Memory system.
 * Single entry point for all memory operations in the backend.
 * SA4E-53: converted to async API for PostgreSQL compatibility.
 *
 * Implementation submodules (same directory):
 * - crud.ts                     — CRUD + graph operations (base)
 * - MemoryEngineSessionsAudit.ts — sessions + audit trail
 * - MemoryEngineScopeTools.ts   — scope transitions + tool usage
 * - composite-scoring.ts        — composite scoring of FTS rows (SA4E-461 extract)
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type {
  KnowledgeEntry, SearchResult,
  ScopeContext,
} from '../models.js';
import type { CompositeScoreOptions } from '../evolution/models.js';
import { CompositeScorer } from '../evolution/CompositeScorer.js';
import { searchPegaSymbols, mergeDedupResults } from './pega-search.js';
import { MemoryEngineScopeTools } from './MemoryEngineScopeTools.js';
import type { SearchFilters } from '../search-filters.js';
import { buildFilterSql, reportFtsError, type SearchFilterOptions } from './search-filter-sql.js';
import { scoreFtsRows, ftsFallbackRows } from './composite-scoring.js';
import { notHeldClause } from './quarantine-hold-sql.js';

export class MemoryEngine extends MemoryEngineScopeTools {
  private compositeScorer: CompositeScorer;
  private cachedScoringOptions: CompositeScoreOptions | null = null;

  constructor(adapter: DatabaseAdapter) {
    super(adapter);
    this.compositeScorer = new CompositeScorer(adapter);
  }

  getSessionId(): string | null { return this.currentSessionId; }

  // ─── FTS Search ───────────────────────────────────────────────────

  async findFiltered(tier?: string, type?: string, limit = 20, scopeCtx?: ScopeContext, filters?: SearchFilters): Promise<KnowledgeEntry[]> {
    const clauses: string[] = ['archived = 0'];
    const params: unknown[] = [];
    if (tier) { clauses.push('tier = ?'); params.push(tier); }
    if (type) { clauses.push('type = ?'); params.push(type); }
    const extra = buildFilterSql(type, filters);
    clauses.push(...extra.clauses); params.push(...extra.params);
    if (scopeCtx) {
      clauses.push(this.buildScopeClause(scopeCtx));
      params.push(...this.buildScopeParams(scopeCtx));
    }
    const where = `WHERE ${clauses.join(' AND ')}`;
    params.push(limit);
    return this.adapter.allAsync<KnowledgeEntry>(
      `SELECT * FROM knowledge_entries ${where} ORDER BY created_at DESC LIMIT ?`,
      params,
    );
  }

  /** FTS search. No explicit type → WORKER_FINDING excluded; filters narrow by source prefix/tags. */
  async search(query: string, limit = 10, tier?: string, type?: string, scopeCtx?: ScopeContext, filters?: SearchFilters, options?: SearchFilterOptions): Promise<SearchResult[]> {
    const { clauses, params } = await this.buildSearchFilter(tier, type, scopeCtx, filters, options);
    const legacyResults = await this.searchByEngine(query, clauses, params, limit, tier, type, scopeCtx, filters, options);
    // Pega symbols are not knowledge entries — skip them for narrowed searches
    // (and for the hybrid BM25 leg, SA4E-461: different id space — GraphLeg rides Pega).
    if (options?.skipPegaDualRead || type || filters?.sourcePrefix || filters?.tags?.length) return legacyResults;

    // SA4E-171: Dual-read — also search symbols_fts for Pega rules
    const pegaResults = await searchPegaSymbols(this.adapter, query, limit, scopeCtx);
    return mergeDedupResults(legacyResults, pegaResults, limit);
  }

  /** The WHERE clauses + params of an FTS search: liveness, hold exclusion, tier/type, filters, scope. */
  private async buildSearchFilter(
    tier?: string, type?: string, scopeCtx?: ScopeContext, filters?: SearchFilters, options?: SearchFilterOptions,
  ): Promise<{ clauses: string[]; params: unknown[] }> {
    const clauses: string[] = [
      'ke.archived = 0',
      this.dialect.expiryCheck('ke.expires_at'),
      await notHeldClause(this.adapter, 'ke.id'), // B-19: an open hold is never searchable
    ];
    const params: unknown[] = [];
    if (tier) { clauses.push('ke.tier = ?'); params.push(tier); }
    if (type) { clauses.push('ke.type = ?'); params.push(type); }
    const extra = buildFilterSql(type, filters, 'ke', options);
    clauses.push(...extra.clauses); params.push(...extra.params);
    if (scopeCtx) {
      clauses.push(this.buildScopeClause(scopeCtx, 'ke'));
      params.push(...this.buildScopeParams(scopeCtx));
    }
    return { clauses, params };
  }
  /** Engine-specific FTS query dispatch (sqlite / postgresql / mysql fallback). */
  private async searchByEngine(
    query: string, clauses: string[], params: unknown[], limit: number,
    tier?: string, type?: string, scopeCtx?: ScopeContext, filters?: SearchFilters,
    options?: SearchFilterOptions,
  ): Promise<SearchResult[]> {
    const engine = this.adapter.getEngine();
    if (engine === 'sqlite') return this.searchSqlite(query, clauses, params, limit, options);
    if (engine === 'postgresql') return this.searchPostgres(query, clauses, params, limit, tier, type, scopeCtx, filters, options);
    return this.searchMysql(query, clauses, params, limit, options);
  }

  private async searchSqlite(
    query: string, clauses: string[], params: unknown[], limit: number,
    options?: SearchFilterOptions,
  ): Promise<SearchResult[]> {
    const ftsQuery = query.replace(/[^\w\s*":.]/g, ' ').trim() || '*';
    const sql = `SELECT ke.*, f.rank FROM
      (SELECT rowid, rank FROM knowledge_fts WHERE knowledge_fts MATCH ?) f
      JOIN knowledge_entries ke ON f.rowid = ke.id
      WHERE ${clauses.join(' AND ')}
      ORDER BY f.rank LIMIT ?`;
    try {
      const rows = await this.adapter.allAsync<any>(sql, [ftsQuery, ...params, limit]);
      return this.applyCompositeScoring(rows);
    } catch (e) {
      reportFtsError(options?.onFtsError, e, 'sqlite');
      return [];
    }
  }

  private async searchPostgres(
    query: string, clauses: string[], params: unknown[], limit: number,
    tier?: string, type?: string, scopeCtx?: ScopeContext, filters?: SearchFilters,
    options?: SearchFilterOptions,
  ): Promise<SearchResult[]> {
    const sanitized = query.replace(/[^\w\s*":.]/g, ' ').trim();
    if (!sanitized) {
      const filtered = await this.findFiltered(tier, type, limit, scopeCtx, filters);
      return filtered.map(e => ({ entry: e, score: 0, matchType: 'all' }));
    }
    const sql = `SELECT ke.*, ts_rank(ke.tsvector_content, plainto_tsquery('english', ?)) as rank
      FROM knowledge_entries ke
      WHERE ke.tsvector_content @@ plainto_tsquery('english', ?) AND ${clauses.join(' AND ')}
      ORDER BY rank DESC LIMIT ?`;
    try {
      const rows = await this.adapter.allAsync<any>(sql, [sanitized, sanitized, ...params, limit]);
      return this.applyCompositeScoring(rows);
    } catch (e) {
      reportFtsError(options?.onFtsError, e, 'pg');
      return [];
    }
  }

  private async searchMysql(
    query: string, clauses: string[], params: unknown[], limit: number,
    options?: SearchFilterOptions,
  ): Promise<SearchResult[]> {
    const sql = `SELECT ke.*, MATCH(ke.content, ke.summary) AGAINST(? IN NATURAL LANGUAGE MODE) as rank
      FROM knowledge_entries ke
      WHERE MATCH(ke.content, ke.summary) AGAINST(? IN NATURAL LANGUAGE MODE) AND ${clauses.join(' AND ')}
      ORDER BY rank DESC LIMIT ?`;
    try {
      const rows = await this.adapter.allAsync<any>(sql, [query, query, ...params, limit]);
      return this.applyCompositeScoring(rows);
    } catch (e) {
      reportFtsError(options?.onFtsError, e, 'mysql');
      return [];
    }
  }

  private applyCompositeScoring(rows: any[]): SearchResult[] {
    try {
      const options = this.readScoringOptionsSync();
      return scoreFtsRows(rows, this.compositeScorer, options);
    } catch (e) {
      console.warn('[MemoryEngine] applyCompositeScoring failed', e);
      return ftsFallbackRows(rows);
    }
  }

  /**
   * Sync scoring options read — only called after allAsync returns rows.
   * SA4E-53: scoring config is read via sync path since it's called from applyCompositeScoring
   * which is a synchronous post-processing step on already-fetched rows.
   * TODO: convert to fully async in future if needed.
   */
  private readScoringOptionsSync(): CompositeScoreOptions {
    try {
      // PostgreSQL only supports async — return defaults (non-fatal)
      if (this.adapter.getEngine() === 'postgresql') {
        return this.cachedScoringOptions ?? {};
      }
      const row = (this.adapter as any).get?.(
        `SELECT value FROM decay_config WHERE key = 'enable_predictive'`,
      ) as { value: string } | undefined;
      const opts = { enablePredictive: row?.value === 'true' };
      this.cachedScoringOptions = opts;
      return opts;
    } catch (err) {
      console.debug('[memory-core] Failed to read decay_config, using cached scoring options:', (err as Error).message);
      return this.cachedScoringOptions ?? {};
    }
  }
}
