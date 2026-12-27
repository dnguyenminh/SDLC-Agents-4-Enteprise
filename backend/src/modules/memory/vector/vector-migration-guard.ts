/**
 * The model-space guard of the migration writer — SA4E-467 (M5, RE-A-2).
 *
 * `applyMigrationPlan()` is a PUBLIC write path: it applies the LEGACY bytea
 * plan. Without the guard it could persist a second ONNX space into the corpus
 * (R-14) ⇒ every distance becomes meaningless (AC-A.7).
 *
 * The guard lives in its own module so the plan builder keeps ONE
 * responsibility (the PURE plan) and the guard keeps ONE (the refusal).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import {
  guardAggregatedModelSpace,
  KbVectorModelMismatchError,
} from './model-space-guard.js';
import type { MigrationPlanRow } from './vector-migration.js';

/**
 * The distinct models of the rows that would JOIN the searchable space.
 *
 * M5 — only the rows that carry an `embedding` literal enter a vector space
 * (the quarantined rows hold `embedding = NULL` ⇒ they live in no space).
 */
export function selectMigrationTargetModels(rows: readonly MigrationPlanRow[]): string[] {
  const models = new Set<string>();
  for (const row of rows) {
    if (row.embedding !== null && row.embedding !== undefined && row.model) models.add(row.model);
  }
  return [...models].sort();
}

/**
 * M5 (RE-A-2) — the model-space guard of the migration writer.
 *
 * The guard runs BEFORE the first write ⇒ a mismatch means ZERO write
 * (`KB_VECTOR_MODEL_MISMATCH`). A plan that would itself write TWO spaces is
 * refused as well — the plan is the defect.
 */
export async function assertMigrationModelSpace(
  db: DatabaseAdapter,
  rows: readonly MigrationPlanRow[],
): Promise<void> {
  const targets = selectMigrationTargetModels(rows);
  if (targets.length === 0) return;
  if (targets.length > 1) {
    throw new KbVectorModelMismatchError(
      `the plan writes ${targets.length} vector spaces (${targets.join(', ')}) — `
      + 'a migration may only join ONE space',
      { targetModel: targets.join(','), corpusModels: targets },
    );
  }
  const guard = await guardAggregatedModelSpace(db, targets[0]);
  if (guard.ok) return;
  throw new KbVectorModelMismatchError(
    guard.reason ?? 'the model does not match the corpus space',
    { targetModel: targets[0], corpusModels: guard.corpusModels },
  );
}
