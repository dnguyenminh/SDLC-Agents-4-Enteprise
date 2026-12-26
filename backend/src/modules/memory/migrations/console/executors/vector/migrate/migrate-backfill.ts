/**
 * SA4E-467 / SA4E-479 — the ORDERED backfill (moved from scripts/kb-vector-store/lib/migrate/
 * migrate-backfill.mjs): columns + indexes -> model-space guard -> batch writer -> HNSW build
 * or REINDEX -> ANALYZE. G-2 (a): the guard runs ONCE before the first write.
 */
import { assertModelSpace, type VectorLogger } from '../model-space.js';
import { applyDdl, applyRows, buildAnnIndex } from './migrate-apply.js';
import type { ClientConn } from './migrate-plan.js';

/** Options of the backfill. */
export interface BackfillOptions { readonly activeModel: string; readonly logger?: VectorLogger }

/** Run the ordered backfill; returns the guard verdict and the index rebuild report. */
export async function applyBackfill(conn: ClientConn, plan: readonly any[], batchSize: number, options: BackfillOptions) {
  await applyDdl(conn);
  const guard = await assertModelSpace(conn.client, options.activeModel, options.logger);
  await applyRows(conn, plan, batchSize);
  const annIndex = await buildAnnIndex(conn);
  return { ...guard, annIndex };
}
