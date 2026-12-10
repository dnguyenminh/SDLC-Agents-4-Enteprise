import type { DatabaseAdapter } from '../../src/database/adapters/DatabaseAdapter.js';
import type { AppConfig } from '../../src/engine/config.js';
import * as path from 'path';
import { Hono } from 'hono';
import pino from 'pino';
import { MemoryEngine } from '../../src/modules/memory/engine/index.js';
import { MemoryModule } from '../../src/modules/memory/MemoryModule.js';
import { MemoryToolDispatcher } from '../../src/modules/memory/dispatchers/index.js';
import { TABLES } from '../../src/modules/memory/schema/tables.js';
import { ModuleRegistry } from '../../src/modules/ModuleRegistry.js';
import { QueryLayer } from '../../src/engine/query/query-layer.js';
import { createToolsRoute } from '../../src/server/routes/tools.js';
import { ToolRouter } from '../../src/tool-router/ToolRouter.js';

/** Real SA4E-449 schema used by the integration suites (SQLite dialect). */
export async function createFileStatusSchema(adapter: DatabaseAdapter): Promise<void> {
  await adapter.execAsync(`
    CREATE TABLE index_file_status (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      relative_path TEXT NOT NULL,
      checksum TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','INDEXING','INDEXED','FAILED','SYNCED')),
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      indexed_at TIMESTAMP,
      synced_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, project_id, relative_path)
    )
  `);
}

const SYNC_RACE_TABLES = `
  CREATE TABLE index_operations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    status TEXT NOT NULL,
    phase TEXT NOT NULL,
    current INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    current_file TEXT,
    started_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    relative_path TEXT NOT NULL
  );
  CREATE TABLE symbols (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    file_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    signature TEXT,
    start_line INTEGER NOT NULL,
    end_line INTEGER NOT NULL,
    visibility TEXT,
    doc_comment TEXT,
    parent_symbol TEXT
  );
`;

/** Create the production memory schema and tables used by the sync race IT. */
export async function createSyncRaceSchema(adapter: DatabaseAdapter): Promise<void> {
  await adapter.execAsync(TABLES);
  await adapter.execAsync(SYNC_RACE_TABLES);
}

/** Build a real in-process MCP route backed by the supplied SQLite adapter. */
export function createSyncRaceApp(adapter: DatabaseAdapter): Hono {
  const logger = pino({ level: 'silent' });
  const engine = new MemoryEngine(adapter);
  const dispatcher = new MemoryToolDispatcher(engine, '', new QueryLayer(adapter));
  const memory = new MemoryModule(logger);
  memory.setEngine(engine);
  memory.setDispatcher(dispatcher);
  memory.setStatus('ready');
  const registry = new ModuleRegistry(logger);
  registry.register(memory);
  const app = new Hono();
  app.route('/', createToolsRoute(new ToolRouter(registry, logger), logger));
  return app;
}

/** Seed one indexed class and its durable file-status row for the race IT. */
export async function seedSyncRaceData(
  adapter: DatabaseAdapter, userId: string, projectId: string,
): Promise<void> {
  await adapter.runAsync(
    'INSERT INTO files (id, project_id, relative_path) VALUES (1, ?, ?)',
    [projectId, 'src/race.ts'],
  );
  await adapter.runAsync(
    `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line)
     VALUES (?, 1, 'RaceClass', 'class', 'class RaceClass {}', 1, 3)`,
    [projectId],
  );
  await adapter.runAsync(
    `INSERT INTO index_file_status
     (id, user_id, project_id, relative_path, checksum, status)
     VALUES ('race-file', ?, ?, 'src/race.ts', 'race-checksum', 'INDEXED')`,
    [userId, projectId],
  );
}

export function makeIndexerConfig(workspace: string): AppConfig {
  const dbPath = path.join(workspace, 'index.db');
  return {
    port: 0,
    host: '127.0.0.1',
    onnxModelPath: '',
    logLevel: 'info',
    projectId: 'sa4e-449-it',
    dataDir: workspace,
    sqliteDbPath: dbPath,
    orchestrationConfigPath: path.join(workspace, 'orchestration.json'),
    workspace,
    indexTempDir: path.join(workspace, 'CodeIntel'),
    viewerPort: 0,
    dbPath,
    configPath: path.join(workspace, 'config.json'),
    watchEnabled: false,
    watchDebounceMs: 500,
    ollamaUrl: null,
    ollamaModel: 'nomic-embed-text',
    excludePatterns: ['node_modules', '.git', '.code-intel'],
    includeExtensions: ['.ts'],
    maxFileSize: 512_000,
    sandbox: {} as AppConfig['sandbox'],
    entra: { ssoEnabled: false, config: null },
  };
}
