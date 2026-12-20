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
    const metaByEntry = await this.loadFirstChunkMeta(ranked.map((r) => r.entry.id));
    const manifest: PackagingManifestEntry[] = [];
    const merged: MergedResult[] = [];
    const labels = new Map<number, ContextSegment['source']>();

    for (const result of ranked) {
      const meta = metaByEntry.get(result.entry.id);
      // SA decision: no source metadata => excluded WITH a manifest record.
      if (!meta || !meta.source_file_path) {
        manifest.push({ entry_id: result.entry.id, reason: 'MISSING_SOURCE_METADATA' });
        continue;
      }
      merged.push(toMergedResult(result, meta));
      labels.set(result.entry.id, toSourceLabel(meta));
    }

    // Progressive disclosure (BudgetAllocator) — full → signature → reference.
    const allocated = this.allocator.allocate(merged, budgetTokens);
    const allocatedIds = new Set(allocated.map((a) => a.id).filter((id): id is number => id !== undefined));
    for (const entry of merged) {
      if (entry.id !== undefined && !allocatedIds.has(entry.id)) {
        manifest.push({ entry_id: entry.id, reason: 'BUDGET_EXHAUSTED' });
      }
    }

    // Token accounting (TokenBudgetManager) — sections + included/excluded.
    const assembled = new TokenBudgetManager(budgetTokens).assemble(
      {
        context_segments: { content: allocated, priority: 1 },
        packaging_manifest: { content: manifest, priority: 2 },
      },
      budgetTokens,
    );

    const segments: ContextSegment[] = allocated.map((a) => ({
      content: a.content,
      disclosure_level: a.detail,
      source: labels.get(a.id as number)!,
    }));

    return {
      segments,
      total_tokens: assembled.tokenCount,
      disclosures: segments.map((s) => s.disclosure_level),
      manifest,
      included: assembled.included,
      excluded: assembled.excluded,
    };
  }

  /** The FIRST chunk (lowest chunk_index) of each entry — batched. */
  private async loadFirstChunkMeta(entryIds: readonly number[]): Promise<Map<number, ChunkMeta>> {
    const byEntry = new Map<number, ChunkMeta>();
    const live = entryIds.filter((id) => Number.isInteger(id) && id > 0);
    if (live.length === 0) return byEntry;
    const rows = await this.db.allAsync<ChunkMeta>(
      `SELECT entry_id, id AS chunk_id, source_file_path, page, heading_path, chunk_index
         FROM knowledge_chunk WHERE entry_id IN (${live.map(() => '?').join(',')})
        ORDER BY chunk_index ASC`,
      live,
    );
    for (const row of rows) {
      if (!byEntry.has(row.entry_id)) byEntry.set(row.entry_id, row); // first chunk wins
    }
    return byEntry;
  }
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
