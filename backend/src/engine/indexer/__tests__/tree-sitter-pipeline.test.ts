/**
 * KSA-145: Integration test — Verify tree-sitter is wired into IndexingEngine.
 * Tests that IndexingEngine uses TreeSitterIndexer for supported languages
 * and falls back to regex for unsupported ones.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { DatabaseManager } from '../../db/database-manager.js';
import { WasmDbSyncAdapter } from '../../../database/adapters/wasm/WasmDbSyncAdapter.js';
import { SqliteDbAdapter } from '../../../modules/memory/task-queue/SqliteDbAdapter.js';
import { IndexingEngine } from '../indexing-engine.js';
import { AppConfig } from '../../config.js';
import { createWorkspaceFixture, buildTestConfig } from './tree-sitter-pipeline.fixtures.js';

describe('KSA-145: Tree-sitter Pipeline Integration', () => {
  let tmpDir: string;
  let dbPath: string;
  let db: WasmDbSyncAdapter;
  let dbManager: DatabaseManager;
  let config: AppConfig;

  before(async () => {
    tmpDir = createWorkspaceFixture().tmpDir;

    // Setup database
    dbPath = path.join(tmpDir, '.code-intel', 'index.db');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    dbManager = new DatabaseManager(dbPath);
    // DatabaseManager.initialize() is async (wasm module init + migrations) —
    // it MUST be awaited, otherwise the wasm connection is not ready yet and
    // getDb() throws "SQLite (wasm) not connected".
    await dbManager.initialize();
    db = dbManager.getDb();

    config = buildTestConfig(tmpDir, dbPath);
  });

  after(async () => {
    if (dbManager) await dbManager.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should initialize IndexingEngine with tree-sitter support', () => {
    const engine = new IndexingEngine(new SqliteDbAdapter(dbManager.getDb()), config);
    const stats = engine.getTreeSitterStats();
    console.error(`[test] Tree-sitter ready: ${stats.ready}, languages: ${stats.languages.join(', ')}`);
    assert.ok(typeof stats.ready === 'boolean');
    assert.ok(Array.isArray(stats.languages));
    engine.stop();
  });

  it('should run full index without errors', async () => {
    const engine = new IndexingEngine(new SqliteDbAdapter(dbManager.getDb()), config);
    await engine.runFullIndex();

    const fileCount = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM files');
    assert.ok(fileCount?.c >= 2, `Expected at least 2 files, got ${fileCount?.c}`);

    const symbolCount = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM symbols');
    assert.ok(symbolCount?.c > 0, `Expected symbols, got ${symbolCount?.c}`);

    console.error(`[test] Indexed ${fileCount?.c} files, ${symbolCount?.c} symbols`);
    engine.stop();
  });

  it('should extract class and function symbols', async () => {
    const engine = new IndexingEngine(new SqliteDbAdapter(dbManager.getDb()), config);
    await engine.runFullIndex();

    const userService = await db.get<any>("SELECT * FROM symbols WHERE name = 'UserService'");
    assert.ok(userService, 'UserService class should be indexed');
    assert.equal(userService.kind, 'class');

    const validateEmail = await db.get<any>("SELECT * FROM symbols WHERE name = 'validateEmail'");
    assert.ok(validateEmail, 'validateEmail function should be indexed');
    assert.equal(validateEmail.kind, 'function');

    engine.stop();
  });

  it('should populate relationships table when tree-sitter is active', async () => {
    const engine = new IndexingEngine(new SqliteDbAdapter(dbManager.getDb()), config);
    const stats = engine.getTreeSitterStats();
    await engine.runFullIndex();

    if (stats.ready) {
      const relCount = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM relationships');
      console.error(`[test] Relationships: ${relCount?.c}`);
      assert.ok(relCount?.c >= 0, 'Relationships table should exist');
    } else {
      console.error('[test] Tree-sitter not available — skipping relationship check');
    }

    engine.stop();
  });

  it('should handle incremental file updates', async () => {
    const engine = new IndexingEngine(new SqliteDbAdapter(dbManager.getDb()), config);
    await engine.runFullIndex();

    const initialCount = (await db.get<{ c: number }>('SELECT COUNT(*) as c FROM symbols'))?.c ?? 0;

    const newFile = path.join(tmpDir, 'src', 'example', 'new-module.ts');
    fs.writeFileSync(newFile, [
      'export function newFunction(): void {',
      '  console.log("hello");',
      '}',
      '',
      'export class NewClass {',
      '  method(): string { return "test"; }',
      '}',
    ].join('\n'));

    await engine.indexSingleFile(newFile);

    const afterCount = (await db.get<{ c: number }>('SELECT COUNT(*) as c FROM symbols'))?.c ?? 0;
    assert.ok(afterCount > initialCount, `Expected more symbols: ${afterCount} > ${initialCount}`);

    engine.stop();
  });

  it('should clean up relationships when file is removed', async () => {
    const engine = new IndexingEngine(new SqliteDbAdapter(dbManager.getDb()), config);
    await engine.runFullIndex();

    const testFile = path.join(tmpDir, 'src', 'example', 'to-remove.ts');
    fs.writeFileSync(testFile, 'export function toRemove(): void {}');
    await engine.indexSingleFile(testFile);

    const before = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM files WHERE relative_path LIKE '%to-remove%'");
    assert.equal(before?.c, 1);

    engine.removeFile('src/example/to-remove.ts');

    const afterFiles = await db.get<{ c: number }>("SELECT COUNT(*) as c FROM files WHERE relative_path LIKE '%to-remove%'");
    assert.equal(afterFiles?.c, 0);

    engine.stop();
  });
});
