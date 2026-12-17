/**
 * SA4E-467 — the unit tests of the KB vector stats payload (TDD §6.1).
 *
 * The payload is engine-aware: the pgvector `embedding` column is
 * PostgreSQL-only (TDD §4.4 D-3) ⇒ the SQLite variant searches the BLOB
 * `vector` column and reports a structurally-0 hash count.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pino from 'pino';
import { buildHealth, buildStats } from '../kb-vector-stats.js';
import { readDriftArtefact } from '../kb-vector-drift-artefact.js';
import { stubAdapter } from './kb-vector-stats-stub.js';
import {
  AnnCircuitBreaker,
  VectorRuntimeMetrics,
} from '../../../modules/memory/vector/ann-circuit-breaker.js';

const logger = pino({ level: 'silent' });

describe('SA4E-467 the KB vector stats payload', () => {
  it('counts the distinct models of the SEARCHABLE corpus only', async () => {
    const db = stubAdapter('postgresql', {
      postgresColumns: ['embedding'],
      pgvectorVersion: '0.8.2',
      indexDef: 'CREATE INDEX idx_kv_embedding_hnsw USING hnsw (embedding vector_cosine_ops)',
      counters: {
        total_rows: 2591, with_embedding: 2010, with_bytea: 2591, stale: 581,
        distinct_models: 1, hash_in_onnx: 0,
      },
      groups: {
        model: [{ key: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', cnt: 2010 }],
        backend_kind: [{ key: 'onnx', cnt: 2010 }, { key: 'hash', cnt: 581 }],
        provenance_source: [
          { key: 'legacy_bytea_converted', cnt: 2010 },
          { key: 'legacy_bytea_hash_space', cnt: 581 },
        ],
      },
      legacyWithVector: 2591,
      // A database without a migration artefact ⇒ the DB-derived fallback.
      database: 'sa4e_db_uat_stub',
      quarantined: 581,
    });
    const stats = await buildStats(db) as any;
    expect(stats.engine).toBe('postgresql');
    expect(stats.pgvector.installed).toBe(true);
    expect(stats.pgvector.extversion).toBe('0.8.2');
    expect(stats.annIndex.present).toBe(true);
    expect(stats.annIndex.parameters).toEqual({ m: 16, ef_construction: 64 });
    expect(stats.vectors.totalRows).toBe(2591);
    expect(stats.vectors.withEmbedding).toBe(2010);
    expect(stats.vectors.staleNeedsReindex).toBe(581);
    expect(stats.distinctModels).toBe(1);
    expect(stats.hashRowsInOnnxColumn).toBe(0);
    expect(stats.legacyPool.knowledgeEntriesWithVector).toBe(2591);
    expect(stats.legacyPool.migrated).toBe(2010);
    expect(stats.legacyPool.skipped).toBe(581);
    expect(stats.legacyPool.reembedded).toBe(0);
    // N6: the keys of `skippedByReason` are the REASON codes of the verdict
    // function — never the `provenance_source` values.
    expect(Object.keys(stats.legacyPool.skippedByReason).every(
      (key) => !key.startsWith('legacy_bytea'),
    )).toBe(true);
  });

  it('degrades to the BLOB source on SQLite (no pgvector column)', async () => {
    const db = stubAdapter('sqlite', {
      sqliteColumns: ['vector', 'model'],
      counters: {
        total_rows: 5, with_embedding: 5, with_bytea: 5, stale: 2,
        distinct_models: 1, hash_in_onnx: 0,
      },
      groups: { model: [{ key: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', cnt: 5 }] },
      legacyWithVector: 5,
    });
    const stats = await buildStats(db) as any;
    expect(stats.engine).toBe('sqlite');
    expect(stats.pgvector.installed).toBe(false);
    expect(stats.annIndex.present).toBe(false);
    expect(stats.vectors.withEmbedding).toBe(5);
    expect(stats.hashRowsInOnnxColumn).toBe(0);
  });

  it('never presents an unmeasured drift metric as a number', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-drift-'));
    const artefact = readDriftArtefact(dir);
    expect(artefact.measured).toBe(false);
    expect(artefact.drifted).toBeNull();
    expect(artefact.driftedRate).toBeNull();
    expect(artefact.population).toBeNull();
  });

  it('serves the stored drift measurement when it exists', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-drift-'));
    fs.writeFileSync(path.join(dir, 'kb-vector-drift.json'), JSON.stringify({
      measured: true, population: 2010, drifted: 839, driftedRate: 0.4174,
    }), 'utf8');
    const artefact = readDriftArtefact(dir);
    expect(artefact.measured).toBe(true);
    expect(artefact.drifted).toBe(839);
    expect(artefact.driftedRate).toBe(0.4174);
    // C-1 (D41) — V-11 (TDD §4.8.3): `population` is the ROW COUNT (a NUMBER)
    // ⇒ the public contract of `legacyTextDrift.population` is a number,
    // never an object.
    expect(artefact.population).toBe(2010);
    // The legacy D33 artefact (`population` = an OBJECT) is NORMALISED ⇒ the
    // contract holds for an artefact of either vintage.
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-drift-legacy-'));
    fs.writeFileSync(path.join(legacyDir, 'kb-vector-drift.json'), JSON.stringify({
      measured: true,
      population: { filter: 'provenance_source = legacy_bytea_converted', count: 2010 },
      populationRows: 2010,
      drifted: 839,
      driftedRate: 0.4174,
    }), 'utf8');
    const legacy = readDriftArtefact(legacyDir);
    expect(legacy.population).toBe(2010);
    expect(legacy.populationFilter).toBe('provenance_source = legacy_bytea_converted');
  });
});

describe('SA4E-467 the health payload exposes the degradation counters (M13)', () => {
  it('exposes degraded_total, the breaker state and the three skip counters', async () => {
    const db = stubAdapter('postgresql', {
      postgresColumns: ['embedding'],
      pgvectorVersion: '0.8.2',
      indexDef: 'CREATE INDEX idx_kv_embedding_hnsw USING hnsw (embedding vector_cosine_ops)',
    });
    const metrics = new VectorRuntimeMetrics();
    const breaker = new AnnCircuitBreaker();
    for (let i = 0; i < 5; i++) breaker.recordFailure();
    metrics.attachBreaker(breaker);
    metrics.recordDegraded(3);
    metrics.recordSkipped('undecodable', 2);
    metrics.recordSkipped('dimension_mismatch', 7);
    metrics.recordSkipped('model_mismatch', 5);
    const health = await buildHealth(db, logger, metrics) as any;
    expect(health.annAvailable).toBe(true);
    expect(health.mode).toBe('ann');
    expect(typeof health.probeLatencyMs).toBe('number');
    expect(health.degraded_total).toBe(3);
    expect(health.breaker.state).toBe('open');
    expect(health.breaker.consecutiveFailures).toBe(5);
    expect(health.breaker.openedAt).not.toBeNull();
    expect(health.skipped).toEqual({ undecodable: 2, dimension_mismatch: 7, model_mismatch: 5 });
  });

  it('exposes the counters even when the ANN path is unavailable', async () => {
    const db = stubAdapter('sqlite', { sqliteColumns: ['vector'] });
    const metrics = new VectorRuntimeMetrics();
    metrics.recordDegraded();
    const health = await buildHealth(db, logger, metrics) as any;
    expect(health.annAvailable).toBe(false);
    expect(health.mode).toBe('exact_scan_fallback');
    expect(health.degraded_total).toBe(1);
    expect(health.breaker).toEqual({ state: 'closed', consecutiveFailures: 0, openedAt: null });
    expect(health.skipped).toEqual({ undecodable: 0, dimension_mismatch: 0, model_mismatch: 0 });
  });
});
