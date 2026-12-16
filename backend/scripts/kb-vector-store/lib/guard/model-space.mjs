/**
 * model-space.mjs — the RE-A-2 guard of every embedding write path.
 *
 * SA4E-467 (B2). The searchable corpus must live in EXACTLY ONE vector space:
 * a write that persists an embedding of another model would create a second
 * space and make every distance meaningless (AC-A.7).
 *
 * The DECISION is pure and lives in
 * `backend/src/modules/memory/vector/model-space-guard.ts` (unit-tested
 * there); this module only wires it to the raw `pg` client of the scripts.
 */
import { checkModelSpace } from '../../../../src/modules/memory/vector/model-space-guard.ts';
import { RefusalError } from '../kb-vector-errors.mjs';

/**
 * The distinct models of the SEARCHABLE corpus.
 *
 * Only the rows that carry an embedding count: the quarantined rows
 * (`needs_reindex = true`) hold `embedding = NULL` and live in no space.
 */
export async function readCorpusModels(client) {
  const res = await client.query(
    `SELECT DISTINCT model FROM knowledge_vectors
      WHERE embedding IS NOT NULL AND needs_reindex = FALSE AND model IS NOT NULL
      ORDER BY model`,
  );
  return res.rows.map((r) => r.model).filter(Boolean);
}

/**
 * B2 — the guard of an embedding write path.
 *
 * A mismatch ⇒ `KB_VECTOR_MODEL_MISMATCH`, ZERO writes, and the target model
 * + the corpus models are logged (the evidence of the refusal).
 */
export async function assertModelSpace(client, activeModel, logger) {
  const corpusModels = await readCorpusModels(client);
  const guard = checkModelSpace({ corpusModels, activeModel });
  if (!guard.ok) {
    logger?.error(
      {
        code: guard.code,
        targetModel: guard.activeModel,
        corpusModels: guard.corpusModels,
      },
      'the model-space guard refused the embedding write (KB_VECTOR_MODEL_MISMATCH)',
    );
    throw new RefusalError(guard.code, guard.reason, {
      targetModel: guard.activeModel,
      corpusModels: guard.corpusModels,
    });
  }
  return guard;
}
