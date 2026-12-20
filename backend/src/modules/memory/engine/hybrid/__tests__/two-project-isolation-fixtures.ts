/**
 * SA4E-461 Wave 2 — two-project isolation fixtures (K10, FSD §6.2).
 *
 * SQLite: the in-memory hybrid schema (makeHybridDb) + the deterministic
 * seed corpus. PostgreSQL: the TEST-STACK database (`sa4e_db_test`, compose
 * project `sa4e-test`, port 5433) — the fixture returns null when the target
 * is unreachable or the 020 schema is not applied, and the caller skips WITH
 * a reason (the SA4E-467 U-20 pattern — never a silent pass).
 */
import { PostgresAdapter } from '../../../../../database/adapters/PostgresAdapter.js';
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import { deterministicVector, makeHybridDb, seedProject } from './hybrid-test-fixtures.js';

/** A seeded two-project corpus (SQLite or PostgreSQL). */
export interface IsolationCorpus {
  readonly projectIdA: string;
  readonly projectIdB: string;
  readonly entriesA: readonly number[];
  readonly entriesB: readonly number[];
  readonly db: DatabaseAdapter;
  cleanup?(): Promise<void>;
}

/** The PostgreSQL target of the isolation fixture (test stack — never prod). */
export const PG_TEST_URL = process.env.TEST_PG_URL
  ?? 'postgresql://sa4e_user:sa4e_test_password@localhost:5433/sa4e_db_test';

/** Seed the SQLite corpus: two projects, 50 vectors each (FSD §6.2 methodology). */
export async function seedSqliteCorpus(
  projectIdA = 'proj-iso-a', projectIdB = 'proj-iso-b', perProject = 50,
): Promise<{ db: Awaited<ReturnType<typeof makeHybridDb>>; corpus: IsolationCorpus }> {
  const db = await makeHybridDb();
  const entriesA = (await seedProject(db, projectIdA, corpusEntries(projectIdA, perProject))).entryIds;
  const entriesB = (await seedProject(db, projectIdB, corpusEntries(projectIdB, perProject))).entryIds;
  return {
    db,
    corpus: { projectIdA, projectIdB, entriesA, entriesB, db },
  };
}

/** N corpus entries with project-distinct content (BM25 separable). */
function corpusEntries(projectId: string, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    content: `${projectId} document topic ${i}: the hybrid retrieval pipeline segment ${i}`,
    summary: `${projectId} summary ${i}`,
  }));
}

/**
 * The PostgreSQL isolation fixture — seeds two projects into the TEST-STACK
 * database and returns the corpus + a cleanup. Returns null when the target
 * is unreachable or the 020 schema is absent (the caller skips with reason).
 */
export async function createPgIsolationCorpus(
  runId: string,
): Promise<IsolationCorpus | null> {
  const projectIdA = `proj-iso-pg-a-${runId}`;
  const projectIdB = `proj-iso-pg-b-${runId}`;
  let adapter: PostgresAdapter | null = null;
  try {
    adapter = new PostgresAdapter({
      host: 'localhost', port: 5433, username: 'sa4e_user',
      password: 'sa4e_test_password', database: 'sa4e_db_test', ssl: false,
    });
    await adapter.connect();
    if (!(await schemaReady(adapter))) return null;
    const entriesA = await seedPgProject(adapter, projectIdA, 5);
    const entriesB = await seedPgProject(adapter, projectIdB, 4);
    return {
      projectIdA, projectIdB, entriesA, entriesB, db: adapter,
      cleanup: async () => {
        await adapter!.runAsync('DELETE FROM knowledge_chunk_vector WHERE chunk_id IN (SELECT id FROM knowledge_chunk WHERE project_id IN (?, ?))', [projectIdA, projectIdB]);
        await adapter!.runAsync('DELETE FROM knowledge_chunk WHERE project_id IN (?, ?)', [projectIdA, projectIdB]);
        await adapter!.runAsync('DELETE FROM knowledge_entries WHERE project_id IN (?, ?)', [projectIdA, projectIdB]);
      },
    };
  } catch {
    await adapter?.disconnect?.().catch(() => {});
    return null;
  }
}

/** Is the 020 schema applied (chunk vector table + project_id column)? */
async function schemaReady(adapter: PostgresAdapter): Promise<boolean> {
  try {
    const rows = await adapter.allAsync<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
        WHERE table_name = 'knowledge_chunk_vector' AND column_name = 'project_id'`,
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** Seed one PG project (entries + chunks + real pgvector embeddings). */
async function seedPgProject(adapter: PostgresAdapter, projectId: string, count: number): Promise<number[]> {
  const entryIds: number[] = [];
  const base = await adapter.getAsync<{ max: number }>('SELECT COALESCE(MAX(id), 0) AS max FROM knowledge_entries');
  let entryId = Number(base?.max ?? 0) + 1;
  for (let i = 0; i < count; i++) {
    await adapter.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, tier, scope, project_id, user_id)
       VALUES (?, ?, ?, 'CONTEXT', 'WORKING', 'PROJECT', ?, 'pg-fixture')`,
      [entryId, `${projectId} document topic ${i}: the hybrid retrieval pipeline segment ${i}`,
        `${projectId} summary ${i}`, projectId],
    );
    await adapter.runAsync(
      `INSERT INTO knowledge_chunk
         (id, entry_id, source_file_path, page, heading_path, chunk_index, token_count,
          content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
       VALUES (?, ?, ?, ?, ?, 0, 10, ?, 'CONTEXT', 'WORKING', 'PROJECT', ?, 'pg-fixture', 'explicit', 'trusted', ?)`,
      [entryId, entryId, `seed/${projectId}/doc-${i}.md`, i + 1, `Heading ${i}`,
        hash64(`pghash:${projectId}:${i}`), projectId, `body ${i}`],
    );
    const vector = deterministicVector(projectId, i);
    const literal = `[${vector.map((v) => v.toPrecision(9)).join(',')}]`;
    await adapter.runAsync(
      `INSERT INTO knowledge_chunk_vector
         (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
          needs_reindex, provenance_source, provenance_confidence, actor, actor_source, project_id)
       VALUES (?, ?::vector, 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', 384, ?, 'onnx',
               FALSE, 'chunk_ingest', 'verified_recompute', 'pg-fixture', 'explicit', ?)`,
      [entryId, literal, hash64(`pgvec:${projectId}:${i}`), projectId],
    );
    entryIds.push(entryId);
    entryId++;
  }
  return entryIds;
}

/** A deterministic 64-char hex-ish hash (the content_hash CHECK constraint). */
function hash64(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'))
    .repeat(4).slice(0, 64);
}
