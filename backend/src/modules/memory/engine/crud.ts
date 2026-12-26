/**
 * MemoryEngine Crud Base — core CRUD + graph operations.
 * SA4E-53: converted to async API for PostgreSQL compatibility.
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import { reconcileOrphanGraphNodes } from './graph-cleanup.js';
import { EdgeLifecycle } from '../doc-graph/EdgeLifecycle.js';
import { hasEdgeTable } from '../doc-graph/EdgeWriter.js';
import { upsertKnowledgeEntry, type InsertEntryInput } from './crud-upsert.js';
import type { KnowledgeEntry, GraphEdge } from '../models.js';

export class MemoryEngineCrud {
  protected readonly adapter: DatabaseAdapter;
  protected readonly dialect: DialectHelper;

  constructor(adapter: DatabaseAdapter) {
    this.adapter = adapter;
    this.dialect = new DialectHelper(adapter.getEngine());
  }

  /** @deprecated Use adapter directly. Removed in SA4E-47. */
  getDb(): unknown { return (this.adapter as any).db ?? this.adapter; }

  /** SA4E-53: Public accessor for async DB operations. */
  getAdapter(): DatabaseAdapter { return this.adapter; }

  /** SA4E-53: Public accessor for dialect helper. */
  getDialect(): DialectHelper { return this.dialect; }

  /** SA4E-47: Update structured_map JSON column for an entry. SA4E-53: async. */
  async updateStructuredMap(id: number, structuredMap: string): Promise<void> {
    await this.adapter.runAsync(
      `UPDATE knowledge_entries SET structured_map = ?, updated_at = ${this.dialect.now()} WHERE id = ?`,
      [structuredMap, id],
    );
  }

  async insert(entry: InsertEntryInput): Promise<number> {
    return upsertKnowledgeEntry(this.adapter, entry);
  }

  /**
   * Remove orphan graph nodes whose source entities no longer exist.
   * Also removes ALL legacy 'kb-entry:*' nodes (replaced by 'doc-{id}' format).
   * Ensures graph_nodes stays consistent with source tables over time.
   * Runs on startup (non-fatal). (BR-18: body in ./graph-cleanup.ts)
   */
  async reconcileOrphanGraphNodes(): Promise<number> {
    return reconcileOrphanGraphNodes(this.adapter);
  }

  async findById(id: number): Promise<KnowledgeEntry | undefined> {
    return this.adapter.getAsync<KnowledgeEntry>('SELECT * FROM knowledge_entries WHERE id = ?', [id]);
  }

  /** SA4E-471 AC-E.3: edges + entry in ONE transaction (0 orphans); the table probe runs before it. */
  private async deleteEntryWithEdges(id: number): Promise<void> {
    const edges = await hasEdgeTable(this.adapter);
    await this.adapter.transactionAsync(async () => {
      if (edges) await new EdgeLifecycle(this.adapter).removeEntry(id);
      await this.adapter.runAsync('DELETE FROM knowledge_entries WHERE id = ?', [id]);
    });
  }
  async deleteEntry(id: number): Promise<void> {
    // Delete FK-dependent records first (CASCADE may not work in all SQLite configurations)
    try { await this.adapter.runAsync('DELETE FROM knowledge_vectors WHERE entry_id = ?', [id]); } catch { /* non-fatal */ }
    try { await this.adapter.runAsync('DELETE FROM consolidation_log WHERE entry_id = ?', [id]); } catch { /* non-fatal */ }
    try { await this.adapter.runAsync('DELETE FROM citations WHERE entry_id = ?', [id]); } catch { /* non-fatal */ }
    try { await this.adapter.runAsync('DELETE FROM entry_quality_scores WHERE entry_id = ?', [id]); } catch { /* non-fatal */ }
    try { await this.adapter.runAsync('DELETE FROM pending_tasks WHERE entry_id = ?', [id]); } catch { /* non-fatal */ }
    try { await this.adapter.runAsync('DELETE FROM entry_outcomes WHERE entry_id = ?', [id]); } catch { /* non-fatal */ }
    try { await this.adapter.runAsync('DELETE FROM scope_promotion_log WHERE entry_id = ?', [id]); } catch { /* non-fatal */ }
    try { await this.adapter.runAsync('DELETE FROM contradiction_log WHERE entry_id_a = ? OR entry_id_b = ?', [id, id]); } catch { /* non-fatal */ }
    await this.deleteEntryWithEdges(id);
    // Cascade: remove corresponding graph node (same unified DB — SA4E-49)
    try {
      await this.adapter.runAsync(`DELETE FROM graph_nodes WHERE entry_id = ?`, [`doc-${id}`]);
    } catch {
      // Non-fatal: graph_nodes table may not exist in test environments
    }
  }

  async updateTags(id: number, tags: string): Promise<void> {
    await this.adapter.runAsync(
      `UPDATE knowledge_entries SET tags = ?, updated_at = ${this.dialect.now()} WHERE id = ?`,
      [tags, id],
    );
  }

  async recordAccess(id: number): Promise<void> {
    await this.adapter.runAsync(`
      UPDATE knowledge_entries
      SET access_count = access_count + 1, last_accessed_at = ${this.dialect.now()}
      WHERE id = ?
    `, [id]);
  }

  async addEdge(sourceId: number, targetId: number, relation = 'RELATES_TO', weight = 1.0): Promise<number> {
    const result = await this.adapter.runAsync(
      `INSERT INTO knowledge_graph_edges (source_id, target_id, relation, weight) VALUES (?, ?, ?, ?)`,
      [sourceId, targetId, relation, weight],
    );
    return result.lastInsertRowid as number;
  }

  async getNeighbors(nodeId: number): Promise<GraphEdge[]> {
    return this.adapter.allAsync<GraphEdge>(
      'SELECT * FROM knowledge_graph_edges WHERE source_id = ? OR target_id = ?',
      [nodeId, nodeId],
    );
  }

  async countEdges(): Promise<number> {
    const row = await this.adapter.getAsync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM knowledge_graph_edges');
    return row?.cnt ?? 0;
  }
}
