/**
 * The PostgreSQL fixture schema of the SA4E-467 integration suites.
 *
 * The tables mirror the POST-migration shape of §4.3 (the pgvector column,
 * the provenance columns, the UNIQUE index on entry_id and the auxiliary
 * indexes) so the integration suites exercise the real DDL contract.
 */

import type { Client } from 'pg';

/** Create the fixture tables (the 467 schema — the pgvector column included). */
export async function createTables(client: Client): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS knowledge_entries (
      id SERIAL PRIMARY KEY,
      summary TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'CONTEXT',
      source TEXT,
      vector BYTEA,
      project_id TEXT
    )`);
  await client.query(`
    CREATE TABLE IF NOT EXISTS knowledge_vectors (
      id SERIAL PRIMARY KEY,
      entry_id INTEGER NOT NULL,
      vector BYTEA,
      embedding vector(384),
      model TEXT NOT NULL DEFAULT 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
      dimensions INTEGER NOT NULL DEFAULT 384,
      content_hash TEXT NOT NULL DEFAULT '',
      source TEXT,
      backend_kind TEXT NOT NULL DEFAULT 'onnx',
      needs_reindex BOOLEAN NOT NULL DEFAULT FALSE,
      provenance_source TEXT,
      provenance_confidence TEXT,
      embedded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  // D-2: the UNIQUE index on entry_id — the UPSERT target of the migration.
  await client.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors (entry_id)');
  // The auxiliary provenance indexes of migration 008.
  await client.query(
    'CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors (needs_reindex)');
  await client.query(
    'CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors (model)');
}

/**
 * Seed the legacy population in ONE statement.
 *
 * The rows carry the two MEASURED profiles of §4.6.1:
 *   - `onnxCount` rows with a mixed-sign, L2-normalised float32 vector
 *   - `hashCount` rows with an all-non-negative vector (the hash signature)
 *
 * The vectors are generated in the application layer (the same code path as
 * the production corpus) and pushed as `bytea[]` — the insert stays a single
 * round-trip even for thousands of rows.
 */
export async function seedLegacyPopulation(
  client: Client,
  onnxCount: number,
  hashCount: number,
  dimensions = 384,
): Promise<void> {
  const summaries: string[] = [];
  const contents: string[] = [];
  const vectors: Buffer[] = [];
  for (let i = 0; i < onnxCount + hashCount; i++) {
    const isHash = i >= onnxCount;
    const values = new Float32Array(dimensions);
    let norm = 0;
    for (let d = 0; d < dimensions; d++) {
      const raw = Math.sin((i + 1) * (d + 1) * (isHash ? 0.031 : 0.017)) * 1000;
      values[d] = isHash ? Math.abs(raw) : raw;
      norm += values[d] * values[d];
    }
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < dimensions; d++) values[d] /= norm;
    if (!isHash && !values.some((v) => v < 0)) values[0] = -1e-6;
    const bytes = Buffer.alloc(dimensions * 4);
    new Float32Array(bytes.buffer, bytes.byteOffset, dimensions).set(values);
    summaries.push(`summary ${i}`);
    contents.push(`content ${i}`);
    vectors.push(bytes);
  }
  await client.query(
    `INSERT INTO knowledge_entries (summary, content, type, source, vector)
     SELECT s, c, 'CONTEXT', 'documents/SA4E-467', v
       FROM unnest($1::text[], $2::text[], $3::bytea[]) AS t(s, c, v)`,
    [summaries, contents, vectors],
  );
}
