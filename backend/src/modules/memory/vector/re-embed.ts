/**
 * The re-embed pass — SA4E-467 (TDD §4.6.5, §7.2a).
 *
 * The pass turns the quarantined hash rows into real ONNX embeddings. Its
 * abort rules live in `re-embed-guards.ts` (RE-A-1 … RE-A-4); RE-A-5 (a
 * single entry fails ⇒ that task alone fails) is implemented here.
 *
 * The pass is RESUMABLE: a re-run re-embeds only the rows that are still
 * stale (`needs_reindex = true`).
 */

import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { decideDeadLetter, markDeadLettered } from '../task-queue/dead-letter.js';
import { buildEmbeddingText, contentHash } from './provenance.js';
import { persistLiveEmbedding } from './vector-writer.js';
import type { VectorBackendKind } from './models.js';

/** The report of one re-embed pass (TDD §4.6.5). */
export interface ReembedReport {
  staleFound: number;
  requeued: number;
  reembedded: number;
  failed: number;
  deadLettered: number;
  remainingStale: number;
  backendKind: VectorBackendKind;
  model: string;
  errors: Array<{ entryId: number; error: string }>;
}

/** The row of the stale population. */
export interface StaleVectorRow {
  entryId: number;
  summary: string | null;
  content: string | null;
}

/** The embedder contract — the real ONNX backend is injected. */
export type ReembedEmbedder = (text: string) => Promise<number[]>;

/** The dependencies of the pass. */
export interface ReembedDeps {
  readonly db: DatabaseAdapter;
  readonly logger: Logger;
  readonly embedder: ReembedEmbedder;
  readonly activeModel: string;
}

/**
 * The pass itself — bounded by `limit`.
 *
 * Every entry is embedded with the REAL ONNX backend and written through the
 * ONE writer (`persistLiveEmbedding`) so the provenance columns stay
 * consistent with the live write path.
 */
export class ReembedPass {
  constructor(private readonly deps: ReembedDeps) {}

  /** Run the pass over at most `limit` stale rows. */
  async run(limit: number): Promise<ReembedReport> {
    const rows = await this.staleRows(limit);
    const report: ReembedReport = {
      staleFound: rows.length,
      requeued: 0,
      reembedded: 0,
      failed: 0,
      deadLettered: 0,
      remainingStale: 0,
      backendKind: 'onnx',
      model: this.deps.activeModel,
      errors: [],
    };
    for (const row of rows) {
      await this.embedOne(row, report);
    }
    report.remainingStale = await this.countStale();
    return report;
  }

  /** The stale rows (bounded). */
  private async staleRows(limit: number): Promise<StaleVectorRow[]> {
    const rows = await this.deps.db.allAsync<StaleVectorRow>(
      `SELECT v.entry_id AS "entryId", e.summary AS summary, e.content AS content
         FROM knowledge_vectors v
         JOIN knowledge_entries e ON e.id = v.entry_id
        WHERE v.needs_reindex = true
        ORDER BY v.entry_id
        LIMIT ?`,
      [limit],
    );
    return rows;
  }

  /** The number of rows that are still stale. */
  private async countStale(): Promise<number> {
    const row = await this.deps.db.getAsync<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM knowledge_vectors WHERE needs_reindex = true');
    return Number(row?.cnt ?? 0);
  }

  /** Embed + write one row (RE-A-5: a failure is local). */
  private async embedOne(row: StaleVectorRow, report: ReembedReport): Promise<void> {
    try {
      const text = buildEmbeddingText(row.summary, row.content);
      const vector = await this.deps.embedder(text);
      await persistLiveEmbedding(this.deps.db, this.deps.logger, {
        entryId: row.entryId,
        vector,
        modelId: this.deps.activeModel,
        text,
        source: null,
        provenanceSource: 'onnx_reembed',
        provenanceConfidence: 'verified_recompute',
      });
      report.reembedded += 1;
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const decision = decideDeadLetter(raw);
      if (decision.terminal) {
        await markDeadLettered(this.deps.db, row.entryId, decision.errorClass, raw);
        report.deadLettered += 1;
      } else {
        report.failed += 1;
      }
      report.errors.push({ entryId: row.entryId, error: raw });
      this.deps.logger.warn(
        { entryId: row.entryId, errorClass: decision.errorClass, component: 'ReembedPass' },
        're-embed failed for one entry — the pass continues',
      );
    }
  }
}

/** The content hash of the re-embedded text (the re-index / dedupe key). */
export { contentHash };
