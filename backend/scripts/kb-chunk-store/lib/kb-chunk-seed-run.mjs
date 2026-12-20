/**
 * kb-chunk-seed-run.mjs — the seed mechanics of the UAT corpus (TDD §5.8.3).
 *
 * SA4E-461 BR-W2-16. One doc = ONE governed ingest (the full pipeline: mask
 * B-19 → trust → chunking → real ONNX → stamp §5.8.1) ⇒ the seed doubles as
 * the production verification of the write-path stamp. The CONTRACT assertion
 * (2 chunks/doc for the recall corpus) aborts LOUD — a chunking-contract drift
 * never passes silently (TDD §5.8.3 point 5).
 */
import { GovernedChunkIngest } from '../../../src/modules/memory/chunking/GovernedChunkIngest.ts';
import { insertEntryRow } from '../../../src/modules/memory/dispatchers/ingest-entry-support.ts';
import { tierForType } from '../../../src/modules/memory/dispatchers/helpers.ts';

/** A controlled failure of the seed — exit code 1 (the gate ran, the contract broke). */
export class ChunkSeedFailure extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ChunkSeedFailure';
    this.code = code;
  }
}

/** The project-scoped row counts (entries / chunks / vectors). */
export async function countProjectRows(adapter, projectId) {
  const row = await adapter.getAsync(
    `SELECT
       (SELECT count(*) FROM knowledge_entries WHERE project_id = ?) AS entries,
       (SELECT count(*) FROM knowledge_chunk WHERE project_id = ?) AS chunks,
       (SELECT count(*) FROM knowledge_chunk_vector v
         JOIN knowledge_chunk c ON c.id = v.chunk_id WHERE c.project_id = ?) AS vectors`,
    [projectId, projectId, projectId],
  );
  return {
    entries: Number(row?.entries ?? 0), chunks: Number(row?.chunks ?? 0),
    vectors: Number(row?.vectors ?? 0),
  };
}

/** The corpus-wide health counters the seed verifies by DELTA (TDD §5.8.3 pt 6). */
export async function readHealthCounters(adapter) {
  const row = await adapter.getAsync(
    `SELECT
       (SELECT count(*) FROM knowledge_chunk c
         WHERE NOT EXISTS (SELECT 1 FROM knowledge_chunk_vector v WHERE v.chunk_id = c.id)) AS chunks_without_vector,
       (SELECT count(*) FROM knowledge_chunk_vector v
         WHERE NOT EXISTS (SELECT 1 FROM knowledge_chunk c WHERE c.id = v.chunk_id)) AS vectors_without_chunk,
       (SELECT count(*) FROM knowledge_chunk_vector
         WHERE project_id IS NULL OR project_id = '') AS vector_rows_missing_project`,
  ).catch(() => null);
  return {
    chunks_without_vector: Number(row?.chunks_without_vector ?? 0),
    vectors_without_chunk: Number(row?.vectors_without_chunk ?? 0),
    vector_rows_missing_project: Number(row?.vector_rows_missing_project ?? 0),
  };
}

/** The attribution of the seed operator (B-22 — explicit, never a sentinel). */
export function seedOperator(env = process.env) {
  return { actor: (env.KB_CHUNK_SEED_ACTOR ?? '').trim() || 'kb-chunk-seed', actorSource: 'explicit' };
}

/**
 * Seed ONE doc — entry creation (the shipped `insertEntryRow` pattern) + the
 * governed ingest + the contract assertion. Returns the manifest rows.
 */
export async function seedDoc(adapter, engine, projectId, spec, operator) {
  const { doc, expectedChunks, labelOf } = spec;
  const entryId = await insertEntryRow(engine, {
    content: doc.text, summary: doc.title, type: 'DOCUMENT', scope: 'PROJECT',
    userId: operator.actor, projectId, source: doc.file, tags: 'seed,uat,sa4e-461',
    agentName: operator.actor,
  });
  const result = await new GovernedChunkIngest(adapter).ingest({
    entryId, text: doc.text, sourceFilePath: doc.file,
    sourceKind: 'project_file', insideAllowedRoot: true,
    projectId, scope: 'PROJECT', type: 'DOCUMENT', tier: tierForType('DOCUMENT'),
    actor: operator,
  });
  assertContract(doc, result, expectedChunks);
  const rows = await adapter.allAsync(
    'SELECT id, chunk_index FROM knowledge_chunk WHERE entry_id = ? ORDER BY chunk_index',
    [entryId],
  );
  return rows.map((row, index) => ({
    label: labelOf(doc, row.chunk_index), entryId, chunkId: Number(row.id),
    chunkIndex: Number(row.chunk_index), source: doc.file, projectId,
  }));
}

/** The contract — held=false ∧ 0 quarantined ∧ expected chunks ∧ 1 vector each. */
function assertContract(doc, result, expectedChunks) {
  const ok = !result.held && result.skipped === null && result.chunksQuarantined === 0
    && result.chunksCreated === expectedChunks && result.vectorsWritten === result.chunksCreated;
  if (!ok) {
    throw new ChunkSeedFailure('KB_CHUNK_SEED_CONTRACT_VIOLATION',
      `doc ${doc.file}: held=${result.held} skipped=${result.skipped} `
      + `chunks=${result.chunksCreated} (expected ${expectedChunks}) `
      + `vectors=${result.vectorsWritten} quarantined=${result.chunksQuarantined} — abort LOUD`);
  }
}
