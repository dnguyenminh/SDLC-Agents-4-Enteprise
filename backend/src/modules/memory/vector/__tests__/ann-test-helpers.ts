/**
 * The helpers of the SA4E-467 ANN integration suite.
 *
 * The corpus seeding, the exact-scan ground truth and the recording adapter
 * live here so the suite file stays inside the 200-line budget.
 */

import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import type { KbVectorStore } from '../vector-store.js';
import { toBytes, toLiteral, MODEL } from './onnx-corpus.js';
import type { PgFixture } from './pg-fixture.js';

/** The embedding dimensionality. */
export const DIMENSIONS = 384;

/** Insert the corpus rows (the bytea + the pgvector column, in lock-step). */
export async function seedCorpus(fx: PgFixture, vectors: Float32Array[]): Promise<void> {
  const CHUNK = 1500;
  for (let start = 0; start < vectors.length; start += CHUNK) {
    const slice = vectors.slice(start, start + CHUNK);
    const entries: number[] = [];
    const bytes: Buffer[] = [];
    const literals: string[] = [];
    slice.forEach((v, i) => {
      entries.push(start + i + 1);
      bytes.push(toBytes(v));
      literals.push(toLiteral(v));
    });
    await fx.client.query(
      `INSERT INTO knowledge_entries (id, summary, content, type, source)
       SELECT g, 'summary ' || g, 'content ' || g, 'CONTEXT', 'documents/SA4E-467'
         FROM generate_series($1::int, $2::int) AS g`,
      [start + 1, start + slice.length],
    );
    await fx.client.query(
      `INSERT INTO knowledge_vectors
         (entry_id, vector, embedding, model, dimensions, content_hash, source,
          backend_kind, needs_reindex, provenance_source, provenance_confidence)
       SELECT e, b, l::vector, $4, $5, '', 'documents/SA4E-467', 'onnx', FALSE,
              'onnx_reembed', 'verified_recompute'
         FROM unnest($1::int[], $2::bytea[], $3::text[]) AS t(e, b, l)`,
      [entries, bytes, literals, MODEL, DIMENSIONS],
    );
  }
}

/** The cosine similarity of two vectors. */
export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** The top-10 entry ids of the exact scan (the ground truth of the recall). */
export function exactTop10(
  candidates: Awaited<ReturnType<KbVectorStore['exactCandidates']>>,
  query: Float32Array,
): number[] {
  return candidates
    .filter((c) => c.model === MODEL && c.dimensions === DIMENSIONS)
    .map((c) => ({ id: c.entryId, score: cosine(c.values, query) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((r) => r.id);
}

/** A wrapper that records the SQL sequence and the transaction context. */
export function recordingAdapter(base: DatabaseAdapter, events: string[]): DatabaseAdapter {
  let inTx = false;
  const record = (kind: string, sql: string): void => {
    events.push(`${inTx ? 'TX' : 'NO_TX'} ${kind} ${sql.replace(/\s+/g, ' ').slice(0, 400)}`);
  };
  return {
    ...base,
    getEngine: () => base.getEngine(),
    runAsync: async (sql: string, params: unknown[] = []) => {
      record('RUN', sql);
      return base.runAsync(sql, params);
    },
    allAsync: async (sql: string, params: unknown[] = []) => {
      record('ALL', sql);
      return base.allAsync(sql, params);
    },
    transactionAsync: async <T>(fn: () => Promise<T>): Promise<T> => {
      inTx = true;
      try {
        return await base.transactionAsync(fn);
      } finally {
        inTx = false;
      }
    },
  } as DatabaseAdapter;
}
