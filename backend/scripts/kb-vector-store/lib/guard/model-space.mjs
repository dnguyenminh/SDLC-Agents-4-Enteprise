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
import {
  checkModelSpace,
  readCorpusModels,
} from '../../../../src/modules/memory/vector/model-space-guard.ts';
import { RefusalError } from '../kb-vector-errors.mjs';

/**
 * The `pg` client as a `ModelSpaceReader`.
 *
 * The measurement lives in ONE place (the TypeScript module) — the scripts
 * never re-implement the SQL ⇒ no drift between the CLI and the runtime.
 */
function asReader(client) {
  return {
    allAsync: async (sql) => (await client.query(sql)).rows,
  };
}

/**
 * The distinct models of the SEARCHABLE corpus.
 *
 * Only the rows that carry an embedding count: the quarantined rows
 * (`needs_reindex = true`) hold `embedding = NULL` and live in no space.
 */
export async function readCorpusModelsOf(client) {
  return readCorpusModels(asReader(client));
}

/**
 * B2 — the guard of an embedding write path.
 *
 * A mismatch ⇒ `KB_VECTOR_MODEL_MISMATCH`, ZERO writes, and the target model
 * + the corpus models are logged (the evidence of the refusal).
 */
export async function assertModelSpace(client, activeModel, logger) {
  const corpusModels = await readCorpusModelsOf(client);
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
