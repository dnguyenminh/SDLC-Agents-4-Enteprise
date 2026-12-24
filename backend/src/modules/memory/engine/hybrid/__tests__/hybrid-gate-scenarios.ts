/**
 * SA4E-459 Wave A (A5) — engine-neutral scenarios of the hybrid default-on gate.
 * One project, two users: A's personal (WORKSPACE-scope) entry, B's personal entry, a PROJECT entry and a
 * HELD (open quarantine) entry. All three legs (BM25, vector, graph) see all four;
 * the fused result must expose only what the caller may read and never the held one.
 * Used by the SQLite suite and by the PG UAT isolated-schema suite.
 */
import { expect } from 'vitest';
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import { MemoryEngine } from '../../core.js';
import { HybridSearchService, type EmbeddingSeam } from '../HybridSearchService.js';
import { VectorLeg } from '../legs/VectorLeg.js';
import { GraphLeg } from '../legs/GraphLeg.js';
import { DEFAULT_ACTIVE_MODEL } from '../../../vector/provenance.js';
import { deterministicVector } from './hybrid-test-fixtures.js';

export const GATE_PROJECT = 'proj-gate-461';
export const GATE_QUERY = 'zebra gate';
export interface GateIds { aUser: number; bUser: number; shared: number; held: number }
/** Engine-specific SQL fragments (SQLite BLOB vs PG pgvector literal). */
export interface GateDialect {
  vectorPlaceholder: string;
  falseLiteral: string;
  vectorParam(vec: number[]): unknown;
}
export const SQLITE_DIALECT: GateDialect = {
  vectorPlaceholder: '?', falseLiteral: '0',
  vectorParam: (v) => Buffer.from(new Float32Array(v).buffer),
};
export const PG_DIALECT: GateDialect = {
  vectorPlaceholder: '?::vector', falseLiteral: 'FALSE',
  vectorParam: (v) => `[${v.map((x) => x.toPrecision(9)).join(',')}]`,
};

const ROWS: Array<{ id: number; scope: string; user: string; key: keyof GateIds }> = [
  { id: 1, scope: 'WORKSPACE', user: 'user-a', key: 'aUser' },
  { id: 2, scope: 'WORKSPACE', user: 'user-b', key: 'bUser' },
  { id: 3, scope: 'PROJECT', user: 'user-b', key: 'shared' },
  { id: 4, scope: 'PROJECT', user: 'user-b', key: 'held' },
];
const hash = (s: string) => (s + '0'.repeat(64)).replace(/[^0-9a-f]/g, 'a').slice(0, 64);

async function seedRow(db: DatabaseAdapter, d: GateDialect, r: (typeof ROWS)[number]): Promise<void> {
  const text = `${GATE_QUERY} ${r.key} note ${r.id}`;
  await db.runAsync(
    `INSERT INTO knowledge_entries (id, content, summary, type, tier, scope, project_id, user_id, tags)
     VALUES (?, ?, ?, 'CONTEXT', 'WORKING', ?, ?, ?, '')`, [r.id, text, text, r.scope, GATE_PROJECT, r.user]);
  await db.runAsync(
    `INSERT INTO knowledge_chunk (id, entry_id, source_file_path, page, heading_path, chunk_index, token_count,
       content_hash, type, tier, scope, project_id, actor, actor_source, trust_tier, body)
     VALUES (?, ?, ?, 1, 'H', 0, 10, ?, 'CONTEXT', 'WORKING', ?, ?, 'tester', 'explicit', 'trusted', ?)`,
    [r.id, r.id, `seed/${r.id}.md`, hash(`c${r.id}`), r.scope, GATE_PROJECT, text]);
  await db.runAsync(
    `INSERT INTO knowledge_chunk_vector (chunk_id, embedding, model, dimensions, content_hash, backend_kind,
       needs_reindex, provenance_source, provenance_confidence, actor, actor_source, project_id)
     VALUES (?, ${d.vectorPlaceholder}, ?, 384, ?, 'onnx', ${d.falseLiteral}, 'chunk_ingest', 'verified_recompute',
       'tester', 'explicit', ?)`,
    [r.id, d.vectorParam(deterministicVector(GATE_PROJECT, r.id)), DEFAULT_ACTIVE_MODEL, hash(`v${r.id}`), GATE_PROJECT]);
  await db.runAsync(
    `INSERT INTO graph_nodes (entry_id, label, type, tier, project_id) VALUES (?, ?, 'DOCUMENT', 'SHARED', ?)`,
    [String(r.id), text, GATE_PROJECT]);
}

/** Seed the four rows (+ chunks, vectors, graph nodes) and open the hold on `held`. */
export async function seedGateCorpus(db: DatabaseAdapter, d: GateDialect): Promise<GateIds> {
  for (const r of ROWS) await seedRow(db, d, r);
  await db.runAsync(
    `INSERT INTO knowledge_quarantine (entry_id, project_id, state, reason_code, reason_detail, trust_tier, actor, actor_source)
     VALUES (4, ?, 'quarantined', 'KB_TRUST_UNVERIFIED', 'x', 'unverified', 'tester', 'explicit')`, [GATE_PROJECT]);
  return { aUser: 1, bUser: 2, shared: 3, held: 4 };
}

/** The stub query embedder: a vector in the corpus space. */
export const gateEmbedder: EmbeddingSeam = {
  generateEmbeddingDetailed: async () => ({ vector: deterministicVector(GATE_PROJECT, 1), modelId: DEFAULT_ACTIVE_MODEL }),
};

export function gateService(db: DatabaseAdapter, embedder: EmbeddingSeam = gateEmbedder): HybridSearchService {
  return new HybridSearchService({ db, engine: new MemoryEngine(db as never), embedder });
}

/** Fused entry ids as seen by `userId`. */
export async function fusedIds(db: DatabaseAdapter, userId: string): Promise<number[]> {
  const res = await gateService(db).search({ query: GATE_QUERY, scopeCtx: { userId, projectId: GATE_PROJECT }, limit: 50 });
  return res.results.map((r) => r.entry.id);
}

/** The vector and graph legs alone see all four rows (they bind only the project): fusion is the filter under test. */
export async function legUnion(db: DatabaseAdapter): Promise<Record<string, number[]>> {
  const q = deterministicVector(GATE_PROJECT, 1);
  const vec = await new VectorLeg(db).search(q, GATE_PROJECT, 50);
  const graph = await new GraphLeg(db).search(GATE_QUERY, GATE_PROJECT, 50);
  return { vector: [...vec.rankedEntryIds], graph: [...graph.rankedEntryIds] };
}

/** (a) two users, same project: neither sees the other's USER entry. (b) the held entry is excluded for both. */
export async function assertGateIsolation(db: DatabaseAdapter, ids: GateIds): Promise<void> {
  const asA = await fusedIds(db, 'user-a');
  const asB = await fusedIds(db, 'user-b');
  expect(asA.sort()).toEqual([ids.aUser, ids.shared].sort());
  expect(asB.sort()).toEqual([ids.bUser, ids.shared].sort());
  for (const got of [asA, asB]) expect(got).not.toContain(ids.held);
}
