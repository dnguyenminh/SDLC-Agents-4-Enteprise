/**
 * HybridFilterPipeline — IC-46 + IC-47 (AC2.3/AC2.4, TDD §5.1.6).
 *
 * The OPTIONAL filters (type, tier, tags, source_prefix, module, page,
 * heading, scope narrowing) apply to the WHOLE fused candidate set BEFORE
 * paging (filter-before-paging — P21, the `symbol-search.ts:89-98` pattern):
 * paging first and filtering after would starve the page (BR-W2-06).
 *
 * The MANDATORY filters (project + scope clauses) are bound at the LEG layer
 * (IsolationLayer fail-closed) — this pipeline does NOT re-check them
 * (S-13 single responsibility; the isolation tests prove it end-to-end).
 *
 * Fail-closed: a malformed filter parameter refuses with INVALID_FILTER —
 * never a partial result set (BR-W2-03).
 */
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import type { KnowledgeEntry } from '../../models.js';
import type { SearchFilters } from '../../search-filters.js';
import { HybridSearchError, type HybridResult } from './types.js';

/** The optional filter parameters of one hybrid search (IC-46). */
export interface HybridFilterParams {
  readonly type?: string;
  readonly tier?: string;
  readonly scope?: string;
  readonly filters?: SearchFilters;
  /** knowledge_chunk.page — exact match on the entry's chunks. */
  readonly page?: number;
  /** knowledge_chunk.heading_path — case-insensitive substring. */
  readonly heading?: string;
}

/** The validated filter params (trimmed/uppercased — undefined = absent). */
export interface ValidatedFilterParams {
  type?: string;
  tier?: string;
  scope?: string;
  filters?: SearchFilters;
  page?: number;
  heading?: string;
}

export class HybridFilterPipeline {
  constructor(private readonly db: DatabaseAdapter) {}

  /**
   * Apply the optional filters to the ranked candidates (BEFORE paging).
   * @throws HybridSearchError INVALID_FILTER on a malformed parameter.
   */
  async apply(candidates: readonly HybridResult[], params: HybridFilterParams): Promise<HybridResult[]> {
    const { type, tier, scope, filters, page, heading } = validateFilterParams(params);
    let result = candidates.filter((c) => {
      const entry = c.entry;
      if (type !== undefined && !matchesType(entry, type)) return false;
      if (tier !== undefined && entry.tier !== tier) return false;
      if (scope !== undefined && !matchesScope(entry, scope)) return false;
      if (filters?.sourcePrefix !== undefined && !startsWith(entry.source, filters.sourcePrefix)) return false;
      if (filters?.tags?.length && !hasAllTags(entry, filters.tags)) return false;
      if (filters?.module !== undefined && !hasModuleTag(entry, filters.module)) return false;
      if (!matchesRefFilter(entry, filters)) return false;
      return true;
    });
    // page/heading filter on the CHUNK metadata — an entry qualifies when at
    // least ONE of its chunks matches (applied after the join, before paging).
    if (page !== undefined || heading !== undefined) {
      result = await this.applyChunkMetadataFilter(result, page, heading);
    }
    return result;
  }

  /** Keep the entries owning a chunk matching the page/heading filter. */
  private async applyChunkMetadataFilter(
    candidates: readonly HybridResult[], page: number | undefined, heading: string | undefined,
  ): Promise<HybridResult[]> {
    if (candidates.length === 0) return [];
    const entryIds = candidates.map((c) => c.entry.id);
    const clauses: string[] = [`entry_id IN (${entryIds.map(() => '?').join(',')})`];
    const params: unknown[] = [...entryIds];
    if (page !== undefined) { clauses.push('page = ?'); params.push(page); }
    if (heading !== undefined) { clauses.push('LOWER(heading_path) LIKE ?'); params.push(`%${heading.toLowerCase()}%`); }
    const rows = await this.db.allAsync<{ entry_id: number }>(
      `SELECT DISTINCT entry_id FROM knowledge_chunk WHERE ${clauses.join(' AND ')}`, params,
    );
    const matching = new Set(rows.map((r) => r.entry_id));
    return candidates.filter((c) => matching.has(c.entry.id));
  }
}

/** Validate + normalize the filter params — INVALID_FILTER on malformed. */
export function validateFilterParams(params: HybridFilterParams): ValidatedFilterParams {
  const { type, tier, scope, filters, page, heading } = params;
  if (type !== undefined && (typeof type !== 'string' || type.trim() === '')) invalid('type');
  if (tier !== undefined && (typeof tier !== 'string' || tier.trim() === '')) invalid('tier');
  if (scope !== undefined && typeof scope !== 'string') invalid('scope');
  if (page !== undefined && (!Number.isInteger(page) || page < 0)) invalid('page');
  if (heading !== undefined && (typeof heading !== 'string' || heading.trim() === '')) invalid('heading');
  if (filters?.sourcePrefix !== undefined && filters.sourcePrefix.trim() === '') invalid('source_prefix');
  if (filters?.tags?.some((t) => typeof t !== 'string' || t.trim() === '')) invalid('tags');
  return {
    type: type?.trim(), tier: tier?.trim(), scope: scope?.trim().toUpperCase(),
    page, heading: heading?.trim(), filters,
  };
}

/** The INVALID_FILTER refusal (fail-closed — no partial results). */
function invalid(field: string): never {
  throw new HybridSearchError('INVALID_FILTER', `invalid filter parameter: ${field}`);
}

/** Case-insensitive type match (the parser uppercases; rows vary). */
function matchesType(entry: KnowledgeEntry, type: string): boolean {
  return (entry.type ?? '').toUpperCase() === type.toUpperCase();
}

/** Scope narrowing — rows without an explicit scope report 'USER'. */
function matchesScope(entry: KnowledgeEntry, scope: string): boolean {
  if (scope === 'ALL') return true;
  return (entry.scope ?? 'USER').toUpperCase() === scope;
}

/** SA4E-481 (SEC-05): defense-in-depth ref_name match against the resolved entry. */
function matchesRefFilter(entry: KnowledgeEntry, filters: SearchFilters | undefined): boolean {
  const ref = (entry as KnowledgeEntry & { ref_name?: string | null }).ref_name ?? null;
  if (filters?.refNameNullOnly) return ref === null;
  if (filters?.refName) return ref === filters.refName;
  return true;
}

/** Null-safe prefix check. */
function startsWith(source: string | null, prefix: string): boolean {
  return (source ?? '').startsWith(prefix);
}

/** Exact-tag match against the comma-separated storage (tagClause parity). */
export function hasAllTags(entry: KnowledgeEntry, tags: readonly string[]): boolean {
  const stored = (entry.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const set = new Set(stored);
  return tags.every((tag) => set.has(tag));
}

/**
 * Module tag prefix semantics — the in-memory mirror of the canonical
 * `moduleTagPatterns` LIKE set: a tag EQUALS `module:<p>` (exact, any tag
 * position) or STARTS WITH `module:<p>/` (deeper path). The comma-separated
 * storage makes the tag boundary explicit — no LIKE escaping needed.
 */
export function hasModuleTag(entry: KnowledgeEntry, modulePath: string): boolean {
  const exact = `module:${modulePath}`;
  const deeper = `module:${modulePath}/`;
  const tags = (entry.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  return tags.some((tag) => tag === exact || tag.startsWith(deeper));
}
