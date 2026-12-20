/**
 * Shared fixtures for the KBGraphModule test suites.
 * (Split from KBGraphModule.test.ts — BR-18 ≤200 lines/file.)
 */
import { vi } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { GraphService } from '../service/index.js';
import { KBGraphModule } from '../KBGraphModule.js';
import { registerQueryHandlers } from '../kb-graph-handlers.js';
import { GovernedAuditWriter } from '../../memory/security/GovernedAuditWriter.js';
import type { ToolHandler } from '../../../types/tool.js';
import pino from 'pino';

export const GRAPH_SCHEMA = `
CREATE TABLE IF NOT EXISTS graph_nodes (
  entry_id TEXT PRIMARY KEY, label TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'DOCUMENT', tier TEXT NOT NULL DEFAULT 'SHARED',
  project_id TEXT NOT NULL DEFAULT '',
  x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0, z REAL NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 2, cluster_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS graph_edges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL, target TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 0.5, rel_type TEXT NOT NULL DEFAULT 'RELATED_TO',
  UNIQUE(source, target)
);
-- SA4E-461 §5.7.6: governed audit sink (B-22 attribution columns inline —
-- mirrors production memory_audit after migration 010). Handlers wired with a
-- GovernedAuditWriter over this adapter write GRAPH_WRITE / GRAPH_SCOPE_VIOLATION
-- rows here; tests assert on them.
CREATE TABLE IF NOT EXISTS memory_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  operation TEXT NOT NULL,
  entry_id INTEGER,
  session_id TEXT,
  agent_name TEXT,
  details TEXT,
  project_id TEXT NOT NULL DEFAULT 'legacy',
  actor TEXT NOT NULL DEFAULT 'system',
  actor_source TEXT NOT NULL DEFAULT 'sentinel',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export const log = pino({ level: 'silent' }) as any;

/** Fresh in-memory graph module wired to a GraphService over the same adapter. */
export async function createGraphModule(): Promise<{ adapter: SqliteAdapter; module: KBGraphModule; svc: GraphService }> {
  const adapter = new SqliteAdapter(':memory:');
  await adapter.connect();
  await adapter.exec(GRAPH_SCHEMA);
  const svc = new GraphService(adapter as any, log);
  const module = new (class extends KBGraphModule {
    constructor() {
      super(log);
      (this as any).graphService = svc;
      // SA4E-461 FIX-461-01: query handlers resolve project-scoped edges through
      // the module adapter — point it at the in-memory fixture adapter, not the
      // real unified DB the base constructor picked up via getDbAdapter().
      (this as any).db = adapter;
    }
    async initialize() { (this as any)._status = 'ready'; }
  })();
  return { adapter, module, svc };
}

/** Test fixture shorthand for the repeated node INSERT. */
export function insertNode(
  adapter: SqliteAdapter,
  entryId: string, label: string, type: string, tier: string, projectId = '',
): void {
  adapter.prepare(`INSERT INTO graph_nodes (entry_id, label, type, tier, project_id, x, y, z, level)
    VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0)`).run(entryId, label, type, tier, projectId);
}

/** Test fixture shorthand for the repeated edge INSERT. */
export function insertEdge(
  adapter: SqliteAdapter,
  source: string, target: string, weight = 0.5, relType?: string,
): void {
  if (relType) {
    adapter.prepare(`INSERT INTO graph_edges (source, target, weight, rel_type) VALUES (?, ?, ?, ?)`)
      .run(source, target, weight, relType);
  } else {
    adapter.prepare(`INSERT INTO graph_edges (source, target, weight) VALUES (?, ?, ?)`)
      .run(source, target, weight);
  }
}

/** SA4E-461 Lot 1.5 harness — real adapter + handlers + governed audit + warn spy. */
export interface Lot15Harness {
  adapter: SqliteAdapter;
  handlers: Map<string, ToolHandler>;
  warnSpy: ReturnType<typeof vi.fn>;
  auditRows(): Promise<Array<Record<string, unknown>>>;
}

/**
 * Real SqliteAdapter + GRAPH_SCHEMA (+ memory_audit) + real GraphService +
 * real registerQueryHandlers wired with a REAL GovernedAuditWriter — the
 * Lot 1.5 vectors assert refusals AND governed audit rows end-to-end.
 */
export async function createLot15Harness(): Promise<Lot15Harness> {
  const adapter = new SqliteAdapter(':memory:');
  await adapter.connect();
  await adapter.exec(GRAPH_SCHEMA);
  const svc = new GraphService(adapter as any, log);
  const warnSpy = vi.fn();
  const logger = { warn: warnSpy, error: vi.fn(), info: vi.fn(), debug: vi.fn() } as any;
  const handlers = new Map<string, ToolHandler>();
  registerQueryHandlers(handlers, svc, logger, adapter, new GovernedAuditWriter(adapter));
  const auditRows = async () =>
    adapter.allAsync<Record<string, unknown>>('SELECT * FROM memory_audit ORDER BY id');
  return { adapter, handlers, warnSpy, auditRows };
}

/** Parse a tool result's JSON payload. */
export function parseTool(result: { content: Array<{ text?: string }> }): any {
  return JSON.parse(result.content[0].text as string);
}
