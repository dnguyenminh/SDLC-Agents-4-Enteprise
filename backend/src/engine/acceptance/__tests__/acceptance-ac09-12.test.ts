/**
 * SA4E-427 — Acceptance criteria 09–12: filtered recall, re-index after
 * dependency change, failure cascade, resume (16K Doc §19).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { SnapshotIndexPipeline } from '../../pipeline/index-pipeline.js';
import { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { AgentPersistenceService } from '../../agent/agent-persistence.js';
import { loadRunState, summarizeRunState } from '../../agent/agent-state-recovery.js';
import { vec, makeAcceptanceDb, P } from './ac-fixtures.js';

const TARGET = (snapshotId: string) => ({ projectId: P, repositoryId: 'r1', commitId: 'c1', snapshotId });

describe('SA4E-427 acceptance criteria 09–12', () => {
  let adapter: SqliteAdapter;
  let retrieval: SnapshotRetrievalService;

  beforeEach(async () => {
    adapter = await makeAcceptanceDb();
    retrieval = new SnapshotRetrievalService(adapter as any);
  });
  afterEach(async () => {
    if (adapter.isConnected()) await adapter.disconnect();
  });

  /** Deterministic PRNG (mulberry32) so the dataset and the verdict are reproducible. */
  function prng(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const DIM = 16;
  const randomVector = (rnd: () => number): number[] => Array.from({ length: DIM }, () => rnd() * 2 - 1);
  /** Independent oracle: exact cosine top-k over the vectors WE generated (never reads the system's results). */
  function bruteForceTopK(vectors: Map<string, number[]>, query: number[], k: number): string[] {
    const norm = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0) / (norm(a) * norm(b));
    return [...vectors.entries()].map(([id, v]) => ({ id, score: cos(v, query) }))
      .sort((x, y) => y.score - x.score || x.id.localeCompare(y.id)).slice(0, k).map((e) => e.id);
  }
  function seedSnapshotVectors(snapshotId: string, setId: string, prefix: string, vectors: Map<string, number[]>): void {
    adapter.exec(`INSERT INTO embedding_set (id, project_id, code_index_snapshot_id, model_key, model_version, dimensions,
      preprocessing_version, tokenizer_version, chunker_version) VALUES ('${setId}', '${P}', '${snapshotId}', 'm16', '1', ${DIM}, 'p', 't', 'c')`);
    let i = 0;
    for (const [id, v] of vectors) {
      adapter.exec(`INSERT INTO code_chunk (id, project_id, snapshot_id, symbol_id, sfr_id, chunk_index, start_line, end_line)
        VALUES ('${id}', '${P}', '${snapshotId}', NULL, 'f1', ${i++}, 1, 2)`);
      adapter.run(`INSERT INTO code_embedding (project_id, embedding_set_id, chunk_id, embedding) VALUES (?, ?, ?, ?)`,
        [P, setId, id, Buffer.from(new Float32Array(v).buffer)]);
    }
    void prefix;
  }
  it('AC-09 recall@10 against an independent exact brute-force oracle, snapshot filter applied first', async () => {
    const rnd = prng(20261109);
    const target = new Map<string, number[]>(Array.from({ length: 300 }, (_, i) => [`t${i}`, randomVector(rnd)] as [string, number[]]));
    const queries = Array.from({ length: 20 }, () => randomVector(rnd));
    // distractor snapshot: contains the EXACT query vectors (cosine 1.0) — must never leak into S7 results
    const distractors = new Map<string, number[]>(queries.map((q, i) => [`d${i}`, q] as [string, number[]]));
    seedSnapshotVectors('S7', 'es-ac09-t', 't', target);
    seedSnapshotVectors('S8', 'es-ac09-d', 'd', distractors);
    adapter.exec("UPDATE code_index_snapshot SET status = 'READY' WHERE id IN ('S7', 'S8')");
    const K = 10;
    let hits = 0;
    for (const q of queries) {
      const got = (await retrieval.vectorSearch('S7', 'm16', '1', Buffer.from(new Float32Array(q).buffer), K)).map((h) => h.chunkId);
      const truth = bruteForceTopK(target, q, K);
      hits += got.filter((id) => truth.includes(id)).length;
      expect(got.some((id) => id.startsWith('d')), 'cross-snapshot leak').toBe(false);
      expect(got).toHaveLength(K);
    }
    const recall = hits / (queries.length * K);
    expect(recall).toBeGreaterThanOrEqual(0.99); // exact scan (ADR-001): any miss is a real defect, 0.99 leaves float32 tie slack
    // result counts per snapshot (multi-snapshot dataset)
    const count = async (s: string, model = 'local-minilm', ver = '1.0') =>
      (await retrieval.vectorSearch(s, model, ver, vec(1, 0, 0, 0), 500)).length;
    expect({ S1: await count('S1'), S2: await count('S2'), S3: await count('S3'), S5: await count('S5') })
      .toEqual({ S1: 2, S2: 1, S3: 1, S5: 1 });
  });

  it('AC-10 semantic re-run after dependency/classpath change (source unchanged)', async () => {
    const calls: string[] = [];
    const handlers: any = {
      E_DEPENDENCY_RESOLUTION: { kind: 'per-language', handlers: { typescript: async () => { calls.push('E'); return { status: 'OK' }; } } },
      F_SEMANTIC_INDEX: { kind: 'per-language', handlers: { typescript: async () => { calls.push('F'); return { status: 'OK' }; } } },
    };
    const sourceBefore = adapter.all<{ relative_path: string; content_hash: string }>(
      `SELECT relative_path, content_hash FROM source_file_revision WHERE commit_id = 'c1' ORDER BY relative_path`);
    const s1Before = adapter.get<{ n: number }>(`SELECT COUNT(*) AS n FROM code_symbol WHERE snapshot_id = 'S1'`)?.n;
    const result = await new SnapshotIndexPipeline(adapter as any, handlers, TARGET('S7'), ['typescript']).run();
    expect(calls).toEqual(['E', 'F']); // semantic pipeline re-ran
    expect(result.snapshotStatus).toBe('READY');
    const s7 = adapter.get<any>(`SELECT commit_id, config_fingerprint FROM code_index_snapshot WHERE id = 'S7'`);
    expect(s7).toMatchObject({ commit_id: 'c1', config_fingerprint: 'fp-reindex' }); // same source, new config
    expect(adapter.all(`SELECT relative_path, content_hash FROM source_file_revision WHERE commit_id = 'c1' ORDER BY relative_path`))
      .toEqual(sourceBefore); // source bytes unchanged
    expect(adapter.get<{ n: number }>(`SELECT COUNT(*) AS n FROM code_symbol WHERE snapshot_id = 'S1'`)?.n).toBe(s1Before);
    expect(adapter.get<any>(`SELECT status FROM code_index_snapshot WHERE id = 'S1'`)?.status).toBe('READY');
  });

  it('AC-11 dependency failure → no fake semantic coverage cascade', async () => {
    const calls: string[] = [];
    const handlers: any = {
      E_DEPENDENCY_RESOLUTION: {
        kind: 'per-language',
        handlers: {
          typescript: async () => ({ status: 'OK' }),
          java: async () => { throw new Error('no JDK toolchain'); },
        },
      },
      F_SEMANTIC_INDEX: {
        kind: 'per-language',
        handlers: {
          typescript: async () => ({ status: 'OK' }),
          java: async () => { calls.push('F:java'); return { status: 'OK' }; },
        },
      },
    };
    const result = await new SnapshotIndexPipeline(adapter as any, handlers, TARGET('S8'), ['typescript', 'java']).run();
    const coverage = Object.fromEntries(result.coverage.map((c) => [c.language, c.capability]));
    expect(coverage).toEqual({ typescript: 'supported', java: 'failed' }); // never "supported" on failure
    expect(calls).toEqual([]); // F never ran for the failed language
    expect(result.snapshotStatus).toBe('READY'); // language failures are soft, not fake coverage
  });

  it('AC-12 agent restart → resume from persisted plan/step/approval', async () => {
    const svc1 = new AgentPersistenceService(adapter as any);
    const sessionId = await svc1.createSession(P, 'r1', 'c1', 'S1');
    const runId = await svc1.createRun(sessionId, P);
    const planId = await svc1.savePlan(runId, P, 'fix payment retry', 'tests pass');
    await svc1.setPlanStatus(planId, P, runId, 'APPROVED');
    const s0 = await svc1.addStep(runId, P, planId, 0);
    const s1 = await svc1.addStep(runId, P, planId, 1);
    await svc1.setStepStatus(s0, runId, P, 'DONE');
    const approvalId = await svc1.requestApproval(runId, P, 'write_file', 'src/auth.ts');
    const state = await loadRunState(adapter as any, runId);
    const summary = summarizeRunState(state);
    expect(summary).toMatchObject({ objective: 'fix payment retry', planStatus: 'APPROVED', nextStepId: s1, nextStepIndex: 1 });
    expect(summary.pendingApprovalIds).toEqual([approvalId]);
    // a FRESH service instance resumes without in-memory state
    const svc2 = new AgentPersistenceService(adapter as any);
    expect(await svc2.resumePoint(runId)).toMatchObject({ lastCompletedStepIndex: 0, nextStepId: s1 });
  });
});
