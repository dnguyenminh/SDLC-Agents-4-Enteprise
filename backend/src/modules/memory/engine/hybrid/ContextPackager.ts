/**
 * ContextPackager — IC-48 (AC2.5, TDD §5.1.7, FSD §6.4).
 *
 * Packages the ranked results into a budgeted context where EVERY segment
 * carries its source label (file + page/heading + chunk id — BR-W2-07, the
 * Phase 3 citations input for SA4E-462). The disclosure logic belongs to the
 * shipped `BudgetAllocator` (progressive disclosure full → signature →
 * reference + downgrade) and the accounting to the shipped
 * `TokenBudgetManager` — REUSE, never re-implemented (P23/P24).
 *
 * SA decision (TDD §5.1.7 pt 5): a chunk missing its source metadata is
 * EXCLUDED WITH a manifest record (`MISSING_SOURCE_METADATA`) — including an
 * unlabelled segment would violate AC2.5 directly. Every exclusion is
 * visible; nothing is silent.
 */
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { BudgetAllocator, type AllocatedResult } from '../../../../engine/context/budget-allocator.js';
import { TokenBudgetManager } from '../../../../engine/context/token-budget-manager.js';
import type { MergedResult } from '../../../../engine/context/types.js';
import type {
  HybridResult, PackagedContext, PackagingManifestEntry, ContextSegment,
} from './types.js';

/** The source metadata of one chunk (010 DDL — the label source). */
interface ChunkMeta {
  entry_id: number;
  chunk_id: number;
  source_file_path: string;
  page: number | null;
  heading_path: string;
  chunk_index: number;
}

export class ContextPackager {
  private readonly allocator = new BudgetAllocator();

  constructor(private readonly db: DatabaseAdapter) {}

  /**
   * Package the ranked results within the token budget.
   * @param ranked the paged (post-filter) ranked results.
   * @param budgetTokens the token budget (IC-48).
   */
  async package(ranked: readonly HybridResult[], budgetTokens: number): Promise<PackagedContext> {
    const metaByEntry = await this.loadChunkMeta(ranked);
    const manifest: PackagingManifestEntry[] = [];
    const { merged, labels } = this.labelResults(ranked, metaByEntry, manifest);
    // Progressive disclosure (BudgetAllocator) — full → signature → reference.
    const allocated = this.allocator.allocate(merged, budgetTokens);
    this.recordBudgetExclusions(merged, allocated, manifest);
    // Token accounting (TokenBudgetManager) — sections + included/excluded.
    const assembled = new TokenBudgetManager(budgetTokens).assemble(
      { context_segments: { content: allocated, priority: 1 }, packaging_manifest: { content: manifest, priority: 2 } },
      budgetTokens,
    );
    const segments = allocated.map((a) => toSegment(a, labels));
    return {
      segments, total_tokens: assembled.tokenCount, disclosures: segments.map((s) => s.disclosure_level),
      manifest, included: assembled.included, excluded: assembled.excluded,
    };
  }

  /** SA decision: no source metadata => excluded WITH a manifest record. */
  private labelResults(
    ranked: readonly HybridResult[], metaByEntry: ReadonlyMap<number, ChunkMeta>,
    manifest: PackagingManifestEntry[],
  ): { merged: MergedResult[]; labels: Map<number, ContextSegment['source']> } {
    const merged: MergedResult[] = [];
    const labels = new Map<number, ContextSegment['source']>();
    for (const result of ranked) {
      const meta = metaByEntry.get(result.entry.id);
      if (!meta || !meta.source_file_path) {
        manifest.push({ entry_id: result.entry.id, reason: 'MISSING_SOURCE_METADATA' });
        continue;
      }
      merged.push(toMergedResult(result, meta));
      labels.set(result.entry.id, toSourceLabel(meta));
    }
    return { merged, labels };
  }

  /** A result the allocator dropped is a visible BUDGET_EXHAUSTED record. */
  private recordBudgetExclusions(
    merged: readonly MergedResult[], allocated: readonly AllocatedResult[],
    manifest: PackagingManifestEntry[],
  ): void {
    const allocatedIds = new Set(allocated.map((a) => a.id).filter((id): id is number => id !== undefined));
    for (const entry of merged) {
      if (entry.id !== undefined && !allocatedIds.has(entry.id)) {
        manifest.push({ entry_id: entry.id, reason: 'BUDGET_EXHAUSTED' });
      }
    }
  }

  /**
   * The source metadata of each entry: the chunk that MATCHED the query (vector
   * leg) — or, when only the lexical/graph legs hit, the FIRST chunk (lowest
   * chunk_index). The label never points at an unrelated chunk of a hit entry.
   */
  private async loadChunkMeta(ranked: readonly HybridResult[]): Promise<Map<number, ChunkMeta>> {
    const byEntry = new Map<number, ChunkMeta>();
    const live = ranked.map((r) => r.entry.id).filter((id) => Number.isInteger(id) && id > 0);
    if (live.length === 0) return byEntry;
    const rows = await this.db.allAsync<ChunkMeta>(
      `SELECT entry_id, id AS chunk_id, source_file_path, page, heading_path, chunk_index
         FROM knowledge_chunk WHERE entry_id IN (${live.map(() => '?').join(',')})
        ORDER BY chunk_index ASC`,
      live,
    );
    const matched = new Map(ranked.map((r) => [r.entry.id, r.matchedChunkId]));
    const first = new Map<number, ChunkMeta>();
    for (const row of rows) {
      if (!first.has(row.entry_id)) first.set(row.entry_id, row); // rows are ordered by chunk_index
      if (matched.get(row.entry_id) === row.chunk_id) byEntry.set(row.entry_id, row);
    }
    // No (or a deleted) matched chunk => the first chunk of the entry.
    for (const [entryId, row] of first) if (!byEntry.has(entryId)) byEntry.set(entryId, row);
    return byEntry;
  }
}

/** One packaged segment of an allocated result. */
function toSegment(a: AllocatedResult, labels: ReadonlyMap<number, ContextSegment['source']>): ContextSegment {
  return { content: a.content, disclosure_level: a.detail, source: labels.get(a.id as number)! };
}
/** Map a ranked result + chunk meta to the BudgetAllocator input shape. */
function toMergedResult(result: HybridResult, meta: ChunkMeta): MergedResult {
  const entry = result.entry;
  return {
    id: entry.id,
    name: entry.summary || entry.content.slice(0, 50) || 'entry',
    kind: entry.type,
    file: meta.source_file_path,
    line: meta.page ?? 0,
    signature: entry.summary || entry.content.slice(0, 120),
    content: entry.content,
    relevance_score: result.score,
    sources: ['memory'],
  };
}

/** The source label of one segment (BR-W2-07 — file + page/heading + chunk). */
function toSourceLabel(meta: ChunkMeta): ContextSegment['source'] {
  const parts: string[] = [];
  if (meta.page !== null && meta.page !== undefined) parts.push(`page:${meta.page}`);
  if (meta.heading_path) parts.push(meta.heading_path);
  return {
    source_file: meta.source_file_path,
    page_or_heading: parts.length > 0 ? parts.join(' ') : null,
    chunk_id: meta.chunk_id,
    entry_id: meta.entry_id,
  };
}
