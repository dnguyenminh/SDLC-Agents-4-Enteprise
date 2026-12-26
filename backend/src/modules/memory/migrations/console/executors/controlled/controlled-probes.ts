/**
 * SA4E-479 — live-state probes of the controlled versions 9, 11 and 22 (TDD 3.1: ledger plus
 * index or table probe). Each probe lists the steps the migration owns and whether they exist.
 */
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import {
  BACKLOG_COLUMNS, DEDUPE_INDEX_NAME, ERROR_CLASS_INDEX_NAME, NEXT_ATTEMPT_INDEX_NAME,
} from '../../../009-pending-task-backlog-ddl.js';
import { KB_GRAPH_UNIQUE_INDEX } from '../../../011-kb-graph-unique-index.js';
import { columnsOf, indexExists, readLedger, tableExists } from '../support/schema-probe.js';
import type { ProbeItem } from '../support/effects.js';

/** Probe result: steps plus data-level pending work and warnings. */
export interface ControlledProbe {
  readonly items: ProbeItem[];
  /** Data changes the apply would make besides the DDL (011 duplicate edges). */
  readonly dataChanges: number;
  readonly warnings: string[];
}

/** Column steps + index steps of a table. */
async function schemaItems(db: DatabaseAdapter, table: string, cols: readonly string[], idx: readonly string[]): Promise<ProbeItem[]> {
  const have = await columnsOf(db, table);
  const items: ProbeItem[] = cols.map((c) => ({ step: `ADD COLUMN ${table}.${c}`, present: have.has(c) }));
  for (const name of idx) items.push({ step: `CREATE INDEX ${name}`, present: await indexExists(db, name) });
  return items;
}

/** Version 9: backlog columns and indexes on `pending_tasks`. */
async function probe009(db: DatabaseAdapter): Promise<ControlledProbe> {
  const warnings = (await tableExists(db, 'pending_tasks')) ? [] : ['pending_tasks is missing: the task queue schema must exist first'];
  const items = await schemaItems(db, 'pending_tasks', BACKLOG_COLUMNS,
    [DEDUPE_INDEX_NAME, NEXT_ATTEMPT_INDEX_NAME, ERROR_CLASS_INDEX_NAME]);
  warnings.push('apply also back-fills content_hash of existing tasks (bounded, idempotent)');
  return { items, dataChanges: 0, warnings };
}

/** Duplicate (source, target, relation) edges that 011 would delete. */
async function duplicateEdges(db: DatabaseAdapter): Promise<number> {
  if (!(await tableExists(db, 'knowledge_graph_edges'))) return 0;
  const row = await db.getAsync<{ cnt: number | string }>(
    'SELECT COUNT(*) AS cnt FROM knowledge_graph_edges WHERE id NOT IN (SELECT MIN(id) FROM knowledge_graph_edges GROUP BY source_id, target_id, relation)');
  return Number(row?.cnt ?? 0);
}

/** Version 11: chunk columns, unique index and chunk indexes on `knowledge_graph_edges`. */
async function probe011(db: DatabaseAdapter): Promise<ControlledProbe> {
  const items = await schemaItems(db, 'knowledge_graph_edges', ['source_chunk_id', 'target_chunk_id'],
    [KB_GRAPH_UNIQUE_INDEX, 'idx_kge_source_chunk', 'idx_kge_target_chunk']);
  const dataChanges = await duplicateEdges(db);
  const warnings = dataChanges > 0 ? [`${dataChanges} duplicate edge(s) will be deleted (lowest id kept)`] : [];
  return { items, dataChanges, warnings };
}

/** Version 22: the two generation tables and the ledger row. */
async function probe022(db: DatabaseAdapter): Promise<ControlledProbe> {
  const items: ProbeItem[] = [];
  for (const t of ['generation_citations', 'generation_jobs']) items.push({ step: `CREATE TABLE ${t}`, present: await tableExists(db, t) });
  const ledger = await readLedger(db, [22]);
  items.push({ step: 'LEDGER ROW version 22', present: ledger.length > 0 });
  const hasLedger = await tableExists(db, 'kb_schema_ledger');
  return { items, dataChanges: 0, warnings: hasLedger ? [] : ['kb_schema_ledger is missing: the apply cannot write its ledger row'] };
}

/** Probe registry keyed by controlled version. */
export const CONTROLLED_PROBES: Readonly<Record<number, (db: DatabaseAdapter) => Promise<ControlledProbe>>> = {
  9: probe009,
  11: probe011,
  22: probe022,
};

/** Ledger versions that are part of the plan hash per controlled version. */
export const CONTROLLED_LEDGER_VERSIONS: Readonly<Record<number, readonly number[]>> = { 9: [], 11: [], 22: [22] };
