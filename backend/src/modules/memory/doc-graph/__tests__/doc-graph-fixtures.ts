/**
 * SA4E-471 — shared fixtures of the doc-graph suites: a small decision-centred corpus (engine neutral)
 * and helpers to count / list edges. The ground truth for "which documents relate to decision Y" lives in
 * fixtures/doc-graph-ground-truth.json.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
export const DG_PROJECT = 'proj-docgraph';
export const OTHER_PROJECT = 'proj-other';
/** One corpus document. */
export interface DgDoc { id: number; project: string; source: string; content: string; tags?: string }
interface GroundTruth { decisionId: number; question: string; depth1: number[]; depth2: number[]; unrelated: number[]; corpus: DgDoc[] }
/** Load the ground-truth fixture. */
export function loadGroundTruth(): GroundTruth {
  return JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/doc-graph-ground-truth.json', import.meta.url)), 'utf8')) as GroundTruth;
}
/** Insert the corpus rows (explicit ids so both engines get the same graph). */
export async function seedDocs(db: DatabaseAdapter, docs: readonly DgDoc[]): Promise<void> {
  for (const d of docs) {
    await db.runAsync(
      `INSERT INTO knowledge_entries (id, content, summary, type, tier, scope, project_id, user_id, source, tags)
       VALUES (?, ?, ?, 'DECISION', 'WORKING', 'PROJECT', ?, 'tester', ?, ?)`,
      [d.id, d.content, d.content.slice(0, 60), d.project, d.source, d.tags ?? '']);
  }
}
/** All edges, sorted, as "source>target:relation" strings (engine-neutral comparison). */
export async function edgeKeys(db: DatabaseAdapter): Promise<string[]> {
  const rows = await db.allAsync<{ source_id: number; target_id: number; relation: string }>(
    'SELECT source_id, target_id, relation FROM knowledge_graph_edges');
  return rows.map((r) => `${Number(r.source_id)}>${Number(r.target_id)}:${r.relation}`).sort();
}
/** Edges whose source or target is not a live entry (must be 0, AC-E.3). */
export async function orphanCount(db: DatabaseAdapter): Promise<number> {
  const row = await db.getAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM knowledge_graph_edges e
      WHERE NOT EXISTS (SELECT 1 FROM knowledge_entries k WHERE k.id = e.source_id)
         OR NOT EXISTS (SELECT 1 FROM knowledge_entries k WHERE k.id = e.target_id)`);
  return Number(row?.cnt ?? 0);
}
