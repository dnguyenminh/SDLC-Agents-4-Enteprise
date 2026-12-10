import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import pino from 'pino';
import { SqliteAdapter } from '../../src/database/adapters/SqliteAdapter.js';
import { FileStatusRepository, type FileStatusRecord } from '../../src/database/repositories/FileStatusRepository.js';
import { DialectHelper } from '../../src/database/dialect/DialectHelper.js';
import { runFullIndex, type FullIndexCtx } from '../../src/engine/indexer/indexer-run-full.js';
import { indexFileSymbolsRegexFallback, type FileBatchCtx } from '../../src/engine/indexer/indexer-file-batch.js';
import { scanSingleFile, type ScannedFile } from '../../src/engine/indexer/file-scanner.js';
import { createFileStatusSchema, makeIndexerConfig } from './sa4e-449-fixtures.js';

const PROJECT = 'sa4e-449-it';
const USER = 'it-user';
const logger = pino({ level: 'silent' });

const INDEX_TABLES = `
  CREATE TABLE files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    path TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    language TEXT NOT NULL,
    module TEXT,
    content_hash TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    line_count INTEGER NOT NULL DEFAULT 0,
    last_indexed TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    file_created_at TEXT,
    file_author TEXT,
    file_version TEXT,
    UNIQUE(project_id, path)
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
    parent_symbol TEXT,
    visibility TEXT,
    doc_comment TEXT
  );
`;

describe('SA4E-449 indexer status persistence (real SQLite)', () => {
  let adapter: SqliteAdapter;
  let repo: FileStatusRepository;
  let workspace: string;
  let sourcePath: string;

  beforeEach(async () => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-449-indexer-'));
    sourcePath = path.join(workspace, 'alpha.ts');
    fs.writeFileSync(sourcePath, 'export function alpha(): number { return 42; }\n');
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await createFileStatusSchema(adapter);
    await adapter.execAsync(INDEX_TABLES);
    repo = new FileStatusRepository(adapter);
  });

  afterEach(async () => {
    await adapter.disconnect();
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  function batchContext(): FileBatchCtx {
    return {
      adapter,
      dialect: new DialectHelper('sqlite'),
      config: makeIndexerConfig(workspace),
      logger,
      treeSitterIndexer: null,
      treeSitterReady: false,
      emitProgress: () => undefined,
    };
  }

  it('SF-002: full-index initialization persists snake_case identity and path', async () => {
    const statusesDuringIndex: FileStatusRecord[] = [];
    const ctx: FullIndexCtx = {
      adapter,
      config: makeIndexerConfig(workspace),
      logger,
      indexing: new Set<string>(),
      emitProgress: () => undefined,
      getIndexSkipped: () => 0,
      indexFiles: async () => {
        const current = await repo.findByPath(PROJECT, 'alpha.ts');
        if (current) statusesDuringIndex.push(current);
      },
      registerWorkspace: async () => undefined,
      runResolvePhases: async () => undefined,
    };

    await runFullIndex(ctx, { projectId: PROJECT, workspace }, undefined, USER);

    expect(statusesDuringIndex).toHaveLength(1);
    expect(statusesDuringIndex[0]).toMatchObject({
      user_id: USER,
      project_id: PROJECT,
      relative_path: 'alpha.ts',
      status: 'PENDING',
    });
    expect(statusesDuringIndex[0].checksum).toBe(scanSingleFile(sourcePath, workspace)?.contentHash);
  });

  it('SF-003: successful regex indexing persists indexed_at and extracted symbols', async () => {
    const file = scanSingleFile(sourcePath, workspace) as ScannedFile;
    await repo.upsert({
      id: 'file-alpha', user_id: USER, project_id: PROJECT,
      relative_path: file.relativePath, checksum: file.contentHash,
    });
    await adapter.runAsync(
      `INSERT INTO files
       (id, project_id, path, relative_path, language, module, content_hash, size_bytes, line_count)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [PROJECT, file.absolutePath, file.relativePath, file.language, '', file.contentHash, file.sizeBytes, file.lineCount],
    );

    await indexFileSymbolsRegexFallback(batchContext(), [file], PROJECT, undefined, repo);

    const persisted = await repo.findByPath(PROJECT, file.relativePath);
    expect(persisted?.status).toBe('INDEXED');
    expect(persisted?.indexed_at).not.toBeNull();
    const symbols = await adapter.allAsync<{ name: string }>('SELECT name FROM symbols WHERE file_id = 1');
    expect(symbols.map(s => s.name)).toContain('alpha');
  });

  it('SF-003: failed regex indexing persists attempts and last_error', async () => {
    const file = scanSingleFile(sourcePath, workspace) as ScannedFile;
    const missing = { ...file, relativePath: 'missing.ts', absolutePath: path.join(workspace, 'missing.ts') };
    await repo.upsert({
      id: 'file-missing', user_id: USER, project_id: PROJECT,
      relative_path: missing.relativePath, checksum: missing.contentHash,
    });

    await indexFileSymbolsRegexFallback(batchContext(), [missing], PROJECT, undefined, repo);

    const persisted = await repo.findByPath(PROJECT, missing.relativePath);
    expect(persisted).toMatchObject({
      status: 'FAILED',
      attempts: 1,
      last_error: 'File row not found',
      indexed_at: null,
    });
  });
});
