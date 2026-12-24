/**
 * SA4E-471 AC-E.1/E.2 — backfill of knowledge_graph_edges for entries ingested before the lifecycle
 * was wired. Plan-first (`plan` writes nothing), idempotent (insertEdgesIfAbsent: a second apply
 * inserts 0), per-project (an entry is only linked to entries of its own project), per-strategy log.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { extractIngestEdges } from '../engine/edge-strategies.js';
import type { IngestGraphEdge, NodeInfo } from '../engine/models/EdgeTypes.js';
import { attachChunkIds } from './ChunkLocator.js';
import { insertEdgesIfAbsent } from './EdgeWriter.js';
import { countByStrategy, normalizeEdges } from './EdgeLifecycle.js';
import type { BackfillReport } from './models/DocGraphTypes.js';
const logger = pino({ name: 'kb-doc-graph' });
/** Options of one backfill run. */
export interface BackfillOptions { readonly mode: 'plan' | 'apply'; readonly projectId?: string | null }
interface Totals { entries: number; found: number; fresh: number; inserted: number; by: Record<string, number> }
const sum = (a: Record<string, number>, b: Record<string, number>) => { for (const [k, v] of Object.entries(b)) a[k] = (a[k] ?? 0) + v; };
/** Project ids to process (NULL project included as `null`). */
async function listProjects(db: DatabaseAdapter, only: string | null | undefined): Promise<(string | null)[]> {
  if (only !== undefined) return [only];
  const rows = await db.allAsync<{ project_id: string | null }>('SELECT DISTINCT project_id FROM knowledge_entries WHERE archived = 0');
  return rows.map((r) => r.project_id);
}
/** All live entries of one project as extraction nodes. */
function loadNodes(db: DatabaseAdapter, projectId: string | null): Promise<(NodeInfo & { project_id: string | null })[]> {
  const where = projectId === null ? 'project_id IS NULL' : 'project_id = ?';
  return db.allAsync(`SELECT id, content, source, tags, project_id FROM knowledge_entries WHERE archived = 0 AND ${where} ORDER BY id`, projectId === null ? [] : [projectId]);
}
/** How many of the edges are not stored yet. */
async function countNew(db: DatabaseAdapter, edges: readonly IngestGraphEdge[]): Promise<number> {
  let fresh = 0;
  for (const e of edges) {
    const row = await db.getAsync('SELECT 1 AS x FROM knowledge_graph_edges WHERE source_id = ? AND target_id = ? AND relation = ?', [e.sourceId, e.targetId, e.label]);
    if (!row) fresh++;
  }
  return fresh;
}
/** Process one entry against its project's nodes. */
async function processEntry(db: DatabaseAdapter, node: NodeInfo & { project_id: string | null }, nodes: NodeInfo[], mode: BackfillOptions['mode'], t: Totals): Promise<void> {
  // The entry itself is excluded from the candidates (same as the ingest path: WHERE id != ?).
  const others = nodes.filter((n) => n.id !== node.id);
  const raw = extractIngestEdges({ entryId: node.id, content: node.content, source: node.source, tags: node.tags, projectId: node.project_id }, others);
  const edges = await attachChunkIds(db, normalizeEdges(raw));
  t.entries++;
  t.found += edges.length;
  sum(t.by, countByStrategy(edges));
  t.fresh += await countNew(db, edges);
  if (mode === 'apply') t.inserted += await insertEdgesIfAbsent(db, edges);
}
/**
 * Run the backfill.
 * @returns the measured report (plan = what apply would do).
 */
export async function runDocGraphBackfill(db: DatabaseAdapter, options: BackfillOptions): Promise<BackfillReport> {
  const started = Date.now();
  const t: Totals = { entries: 0, found: 0, fresh: 0, inserted: 0, by: {} };
  for (const projectId of await listProjects(db, options.projectId)) {
    const nodes = await loadNodes(db, projectId);
    for (const node of nodes) await processEntry(db, node, nodes, options.mode, t);
  }
  for (const [strategy, count] of Object.entries(t.by)) logger.info({ strategy, count, mode: options.mode }, '[kb-doc-graph] backfill edges by strategy');
  return { mode: options.mode, entriesScanned: t.entries, edgesFound: t.found, edgesNew: t.fresh, edgesInserted: t.inserted, byStrategy: t.by, durationMs: Date.now() - started };
}
