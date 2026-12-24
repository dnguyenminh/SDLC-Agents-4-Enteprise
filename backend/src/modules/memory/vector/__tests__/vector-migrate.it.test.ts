/**
 * The legacy bytea → pgvector migration — SA4E-467 integration tests.
 *
 * TDD §13.5 (`vector-migrate.it.test.ts`, M-1 … M-8) against a REAL
 * PostgreSQL with pgvector. The suite runs inside its OWN schema (the
 * production tables are never touched) and skips itself when no PostgreSQL
 * is reachable — the UAT (`sa4e_db_uat`) is the primary target.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { seedLegacyPopulation } from './pg-fixture-schema.js';
import { planLegacyMigration, applyMigrationPlan } from '../vector-migration.js';
import { EMBEDDING_DIMENSIONS } from '../bytea-to-vector.js';
import { hashBytes, literalOf, onnxBytes } from './vector-fixtures.js';
import { NO_PG_REASON, requireDependency } from './skip-guard.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

let fixture: PgFixture | null = null;

/** Insert a legacy row into the fixture `knowledge_entries`. */
async function insertLegacy(bytes: Buffer, type = 'CONTEXT'): Promise<number> {
  const res = await fixture!.client.query(
    `INSERT INTO knowledge_entries (summary, content, type, source, vector)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [`summary ${type}`, 'content of the legacy row', type, 'documents/SA4E-467', bytes]);
  return Number(res.rows[0].id);
}

/** Read the legacy rows of the fixture (the migration's input). */
async function readLegacyRows(): Promise<Array<Record<string, unknown>>> {
  const res = await fixture!.client.query(
    `SELECT id, source, type, summary, content, vector FROM knowledge_entries
      WHERE vector IS NOT NULL ORDER BY id`);
  return res.rows.map((row) => ({ ...row, vector: row.vector as Buffer }));
}

describe('SA4E-467 the legacy migration (real PostgreSQL + pgvector)', () => {
  beforeAll(async () => {
    fixture = await createPgFixture();
    if (!fixture) {
      logger.warn('[SA4E-467] no PostgreSQL with pgvector is reachable — the suite is skipped');
    }
  }, 120_000);

  afterAll(async () => {
    await fixture?.cleanup();
    fixture = null;
  });

  it('M-1 — migrates a mixed-sign legacy row with the ONNX provenance', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    const id = await insertLegacy(onnxBytes(1));
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    const row = plan.rows.find((r) => r.entryId === id);
    expect(row).toBeDefined();
    expect(row!.backendKind).toBe('onnx');
    expect(row!.needsReindex).toBe(false);
    expect(row!.provenanceSource).toBe('legacy_bytea_converted');
    expect(row!.embedding).not.toBeNull();
  });

  it('M-2 — skips a legacy row whose bytea is not 1,536 B', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    const id = await insertLegacy(Buffer.alloc(100));
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    const row = plan.rows.find((r) => r.entryId === id);
    expect(row).toBeDefined();
    expect(row!.backendKind).toBe('unknown');
    expect(row!.needsReindex).toBe(true);
    expect(plan.skippedByReason.byte_length_or_not_finite).toBeGreaterThan(0);
  });

  it('M-3 — quarantines a hash-signature row and preserves its bytes', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    const bytes = hashBytes(2);
    const id = await insertLegacy(bytes);
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    const row = plan.rows.find((r) => r.entryId === id);
    expect(row!.backendKind).toBe('hash');
    expect(row!.needsReindex).toBe(true);
    expect(row!.embedding).toBeNull();
    expect(plan.skippedByReason.hash_backend_signature_not_comparable).toBeGreaterThan(0);
    await applyMigrationPlan(pg.adapter, [row!]);
    const stored = await pg.client.query(
      'SELECT vector, embedding FROM knowledge_vectors WHERE entry_id = $1', [id]);
    expect(stored.rows[0].embedding).toBeNull();
    expect(Buffer.compare(stored.rows[0].vector as Buffer, bytes)).toBe(0);
  });

  it('M-4 — the migration on an empty corpus reports 0 rows', () => {
    const plan = planLegacyMigration([], MODEL);
    expect(plan.scanned).toBe(0);
    expect(plan.migrated).toBe(0);
    expect(plan.skipped).toBe(0);
  });

  it('M-5 — the bytea round-trip is lossless (the bytea and the pgvector agree byte-for-byte)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    const bytes = onnxBytes(3);
    const id = await insertLegacy(bytes);
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    const row = plan.rows.find((r) => r.entryId === id)!;
    await applyMigrationPlan(pg.adapter, [row]);
    const stored = await pg.client.query(
      'SELECT embedding::text AS embedding FROM knowledge_vectors WHERE entry_id = $1', [id]);
    const decoded = stored.rows[0].embedding as string;
    const values = JSON.parse(decoded) as number[];
    // Re-encode the pgvector values as float32 and compare the BYTES.
    const reencoded = Buffer.alloc(EMBEDDING_DIMENSIONS * 4);
    new Float32Array(reencoded.buffer, reencoded.byteOffset, EMBEDDING_DIMENSIONS).set(values);
    expect(Buffer.compare(reencoded, bytes)).toBe(0);
  });

  it('M-6 — the report shape: scanned = migrated + skipped + mismatch', async (ctx) => {
    requireDependency(ctx, fixture, NO_PG_REASON);
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    expect(plan.scanned).toBe(plan.migrated + plan.skipped + plan.mismatch);
    for (const reason of Object.keys(plan.skippedByReason)) {
      expect(reason.length).toBeGreaterThan(0);
    }
  });

  it('M-7 — the mixed population: the ONNX group migrates, the hash group is quarantined', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_entries, knowledge_vectors');
    // The two MEASURED population profiles (§4.6.1): 2,010 ONNX-shaped +
    // 581 hash-shaped legacy vectors.
    await seedLegacyPopulation(pg.client, 2010, 581);
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    expect(plan.migrated).toBe(2010);
    expect(plan.skipped).toBe(581);
    expect(plan.mismatch).toBe(0);
    expect(plan.skippedByReason.hash_backend_signature_not_comparable).toBe(581);
    await applyMigrationPlan(pg.adapter, plan.rows, 500);
    const counts = await pg.client.query(
      `SELECT COUNT(*) FILTER (WHERE needs_reindex = TRUE)::int AS stale,
              COUNT(*) FILTER (WHERE backend_kind = 'hash' AND embedding IS NOT NULL)::int AS hash_in_onnx,
              COUNT(*) FILTER (WHERE embedding IS NOT NULL)::int AS searchable,
              COUNT(DISTINCT model)::int AS models
         FROM knowledge_vectors`);
    expect(counts.rows[0].stale).toBe(581);
    expect(counts.rows[0].hash_in_onnx).toBe(0);
    expect(counts.rows[0].searchable).toBe(2010);
    expect(counts.rows[0].models).toBe(2); // the ONNX model + the hash pseudo model
  }, 600_000);

  it('M-8 — the re-embed UPSERT on a stale row clears the quarantine', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    // Independent fixture: a hash-signature row is migrated (quarantined) and
    // then re-embedded with the real ONNX space.
    await pg.client.query('TRUNCATE knowledge_entries, knowledge_vectors');
    const bytes = hashBytes(777);
    const id = await insertLegacy(bytes);
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    await applyMigrationPlan(pg.adapter, plan.rows);
    const quarantined = await pg.client.query(
      'SELECT backend_kind, needs_reindex FROM knowledge_vectors WHERE entry_id = $1', [id]);
    expect(quarantined.rows[0].needs_reindex).toBe(true);

    const onnx = onnxBytes(999);
    await pg.client.query(
      `UPDATE knowledge_vectors
          SET vector = $2, embedding = $3::vector, model = $4, backend_kind = 'onnx',
              needs_reindex = FALSE, provenance_source = 'onnx_reembed',
              provenance_confidence = 'verified_recompute', embedded_at = NOW()
        WHERE entry_id = $1`,
      [id, onnx, literalOf(onnx), MODEL]);
    const row = await pg.client.query(
      'SELECT backend_kind, needs_reindex, provenance_source, provenance_confidence, embedding, vector FROM knowledge_vectors WHERE entry_id = $1',
      [id]);
    expect(row.rows[0].backend_kind).toBe('onnx');
    expect(row.rows[0].needs_reindex).toBe(false);
    expect(row.rows[0].provenance_source).toBe('onnx_reembed');
    expect(row.rows[0].provenance_confidence).toBe('verified_recompute');
    expect(row.rows[0].embedding).not.toBeNull();
    expect(Buffer.compare(row.rows[0].vector as Buffer, onnx)).toBe(0);
  });

  it('M-9 — migrating the data TWICE is idempotent (same rows, same checksum)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_entries, knowledge_vectors');
    await seedLegacyPopulation(pg.client, 20, 5);
    const snapshot = async () => (await pg.client.query(
      `SELECT COUNT(*)::int AS n, COALESCE(md5(string_agg(entry_id::text || ':' || content_hash || ':' || needs_reindex::text, ',' ORDER BY entry_id)), '') AS checksum
         FROM knowledge_vectors`)).rows[0];
    const plan = planLegacyMigration(await readLegacyRows(), MODEL);
    await applyMigrationPlan(pg.adapter, plan.rows, 10);
    const first = await snapshot();
    await applyMigrationPlan(pg.adapter, planLegacyMigration(await readLegacyRows(), MODEL).rows, 10);
    const second = await snapshot();
    expect(first.n).toBe(25);
    expect(second).toEqual(first);
  }, 120_000);});
