/**
 * SA4E-411 DEV-FIX-1 / SA4E-418 B1 — edge weight must use the TARGET symbol's
 * name terms (16K Doc §6): a call to a ubiquitous utility is down-weighted, a call
 * to a rare symbol is up-weighted. Using the caller's name made both edges equal.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../../db/migration-v6.js';
import { RepositoryMapService } from '../repo-map-service.js';

const P = 'proj1';

describe('SA4E-418 fix — edge term comes from the referenced (target) symbol', () => {
  let adapter: SqliteAdapter;
  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    adapter.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
      INSERT INTO schema_version (version) VALUES (5);`);
    await applyMigrationV6(adapter as any);
    const files = ['caller.ts', 'a-common.ts', 'z-rare.ts', 'f1.ts', 'f2.ts', 'f3.ts', 'f4.ts', 'f5.ts'];
    const names: Record<string, string> = { 'caller.ts': 'handler', 'a-common.ts': 'format', 'z-rare.ts': 'zygomorph' };
    adapter.exec(`
      INSERT INTO repository (id, project_id, display_name) VALUES ('r1', '${P}', 'repo');
      INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1', '${P}', 'r1', 'sha');
      INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
        VALUES ('S1', '${P}', 'r1', 'c1', 'fp', 'v1', 'READY');
      ${files.map((f, i) => `INSERT INTO source_file_revision (id, project_id, repository_id, commit_id, relative_path, content_hash)
        VALUES ('sfr${i}', '${P}', 'r1', 'c1', 'src/${f}', 'h${i}');`).join('\n')}
      ${files.map((f, i) => `INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line)
        VALUES ('sym${i}', '${P}', 'S1', 'sfr${i}', '${names[f] ?? 'format'}', 'function', 1, 5);`).join('\n')}
      INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, to_symbol_id, kind) VALUES
        ('e1', '${P}', 'S1', 'sym0', 'sym1', 'CALLS'),
        ('e2', '${P}', 'S1', 'sym0', 'sym2', 'CALLS');`);
  });
  afterEach(async () => { if (adapter.isConnected()) await adapter.disconnect(); });

  it('rare target outranks the ubiquitous utility target (fan-in is identical)', async () => {
    const { dsl } = await new RepositoryMapService(adapter as any).generate('S1');
    expect(dsl.indexOf('src/z-rare.ts:')).toBeGreaterThan(-1);
    expect(dsl.indexOf('src/z-rare.ts:')).toBeLessThan(dsl.indexOf('src/a-common.ts:'));
  });
});
