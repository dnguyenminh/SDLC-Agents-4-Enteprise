/**
 * SA4E-411 DEV-FIX-1 — Migration V7: legacy-v6 upgrade, missing same-snapshot
 * ownership triggers (413-B1/B2) and READY-snapshot immutability (SEC-09).
 * Each trigger case first proves the gap exists on V6-only, then that V7 closes it.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../migration-v6.js';
import { applyMigrationV7 } from '../migration-v7.js';

const P = 'proj1';

async function makeDb(): Promise<SqliteAdapter> {
  const a = new SqliteAdapter(':memory:');
  await a.connect();
  a.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
          INSERT INTO schema_version (version) VALUES (5);`);
  await applyMigrationV6(a as any);
  return a;
}

/** Two repos / commits / snapshots (all BUILDING so artifacts can be seeded). */
function seed(a: SqliteAdapter): void {
  a.exec(`
    INSERT INTO repository (id, project_id, display_name) VALUES ('r1','${P}','repo1'), ('r2','${P}','repo2');
    INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES
      ('c1','${P}','r1','sha1'), ('c2','${P}','r1','sha2'), ('c9','${P}','r2','sha9');
    INSERT INTO source_file_revision (id, project_id, repository_id, commit_id, relative_path, content_hash) VALUES
      ('f1','${P}','r1','c1','a.ts','h1'), ('f2','${P}','r1','c2','a.ts','h2');
    INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status) VALUES
      ('S1','${P}','r1','c1','fp','v1','BUILDING'), ('S2','${P}','r1','c1','fp2','v1','BUILDING');
    INSERT INTO code_module (id, project_id, snapshot_id, name, root_path) VALUES
      ('m1','${P}','S1','m','src'), ('m2','${P}','S2','m','src');
    INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line) VALUES
      ('sym1','${P}','S1','f1','A','class',1,10), ('sym2','${P}','S2','f1','B','class',1,10);
    INSERT INTO symbol_occurrence (id, project_id, snapshot_id, symbol_id, sfr_id, kind, line) VALUES
      ('o1','${P}','S1','sym1','f1','DEF',1), ('o2','${P}','S2','sym2','f1','DEF',1);
    INSERT INTO code_chunk (id, project_id, snapshot_id, symbol_id, sfr_id, chunk_index, start_line, end_line) VALUES
      ('ch1','${P}','S1','sym1','f1',0,1,10), ('ch2','${P}','S2','sym2','f1',0,1,10);
    INSERT INTO embedding_set (id, project_id, code_index_snapshot_id, model_key, model_version, dimensions,
      preprocessing_version, tokenizer_version, chunker_version) VALUES ('e1','${P}','S1','m','1',4,'p','t','c');
  `);
}

const expectAbort = (a: SqliteAdapter, sql: string, msg = /SA4E-413/) =>
  expect(() => a.exec(sql)).toThrow(msg);

describe('SA4E-411 migration V7 — legacy v6 upgrade', () => {
  let a: SqliteAdapter;
  beforeEach(async () => { a = await makeDb(); });
  afterEach(async () => { if (a.isConnected()) await a.disconnect(); });

  it('upgrades a DB created by ORIGINAL v6 (no agent_event, sfr_id NOT NULL) and keeps data', async () => {
    seed(a);
    a.exec(`INSERT INTO code_embedding (project_id, embedding_set_id, chunk_id, embedding) VALUES ('${P}','e1','ch1',X'00')`);
    // Recreate the ORIGINAL v6 shape: no agent_event, code_chunk.sfr_id NOT NULL.
    a.exec(`DROP TABLE agent_event;
      PRAGMA foreign_keys = OFF;
      CREATE TABLE code_chunk_old AS SELECT * FROM code_chunk;
      DROP TABLE code_chunk;
      CREATE TABLE code_chunk (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, snapshot_id TEXT NOT NULL REFERENCES code_index_snapshot(id),
        symbol_id TEXT REFERENCES code_symbol(id), sfr_id TEXT NOT NULL REFERENCES source_file_revision(id),
        chunk_index INTEGER NOT NULL, start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, content_ref TEXT, token_count INTEGER,
        UNIQUE (snapshot_id, sfr_id, chunk_index));
      INSERT INTO code_chunk SELECT * FROM code_chunk_old; DROP TABLE code_chunk_old;
      PRAGMA foreign_keys = ON;`);
    expect(() => a.exec(`INSERT INTO code_chunk (id, project_id, snapshot_id, chunk_index, start_line, end_line)
      VALUES ('ext','${P}','S1',5,0,0)`)).toThrow(/NOT NULL/); // REPRO: external chunk rejected on v6 DB

    await applyMigrationV7(a as any);

    a.exec(`INSERT INTO code_chunk (id, project_id, snapshot_id, chunk_index, start_line, end_line) VALUES ('ext','${P}','S1',5,0,0)`);
    a.exec(`INSERT INTO agent_event (project_id, agent_run_id, type) SELECT '${P}', 'x', 't' WHERE 0`);
    expect(a.get<{ c: number }>(`SELECT COUNT(*) c FROM code_chunk`)?.c).toBe(3);
    expect(a.get<{ c: number }>(`SELECT COUNT(*) c FROM code_embedding`)?.c).toBe(1);
    expect(a.get<{ v: number }>('SELECT MAX(version) v FROM schema_version')?.v).toBe(7);
    // FK to code_chunk still enforced after the rebuild
    expectAbort(a, `DELETE FROM code_chunk WHERE id='ch1'`, /FOREIGN KEY/);
  });

  it('is idempotent', async () => {
    await applyMigrationV7(a as any);
    await expect(applyMigrationV7(a as any)).resolves.not.toThrow();
  });
});

describe('SA4E-411 migration V7 — same-snapshot ownership triggers (413-B1/B2)', () => {
  let a: SqliteAdapter;
  beforeEach(async () => { a = await makeDb(); seed(a); });
  afterEach(async () => { if (a.isConnected()) await a.disconnect(); });

  const cases: Array<[string, string]> = [
    ['code_embedding chunk from another snapshot',
      `INSERT INTO code_embedding (project_id, embedding_set_id, chunk_id, embedding) VALUES ('${P}','e1','ch2',X'00')`],
    ['occurrence_resolution occurrence from another snapshot',
      `INSERT INTO symbol_occurrence_resolution (id, project_id, snapshot_id, occurrence_id, resolution_kind) VALUES ('r','${P}','S1','o2','EXACT')`],
    ['occurrence_resolution resolved symbol from another snapshot',
      `INSERT INTO symbol_occurrence_resolution (id, project_id, snapshot_id, occurrence_id, resolved_symbol_id, resolution_kind) VALUES ('r','${P}','S1','o1','sym2','EXACT')`],
    ['code_symbol.sfr_id from another commit',
      `INSERT INTO code_symbol (id, project_id, snapshot_id, sfr_id, name, kind, start_line, end_line) VALUES ('x','${P}','S1','f2','X','class',1,2)`],
    ['symbol_occurrence.sfr_id from another commit',
      `INSERT INTO symbol_occurrence (id, project_id, snapshot_id, symbol_id, sfr_id, kind, line) VALUES ('x','${P}','S1','sym1','f2','REF',1)`],
    ['code_chunk.sfr_id from another commit',
      `INSERT INTO code_chunk (id, project_id, snapshot_id, sfr_id, chunk_index, start_line, end_line) VALUES ('x','${P}','S1','f2',9,1,2)`],
    ['dependency_resolution module from another snapshot',
      `INSERT INTO dependency_resolution_snapshot (id, project_id, snapshot_id, module_id, repository_id, dep_name) VALUES ('d','${P}','S1','m2','r1','lib')`],
    ['repository_ref_index_state snapshot of another repository',
      `INSERT INTO repository_ref_index_state (project_id, repository_id, ref_name, active_code_index_snapshot_id, generation) VALUES ('${P}','r2','main','S1',1)`],
    ['git_ref target commit of another repository',
      `INSERT INTO git_ref (project_id, repository_id, ref_name, ref_type, target_commit_id) VALUES ('${P}','r1','main','BRANCH','c9')`],
  ];

  it.each(cases)('V6 alone ACCEPTS (repro): %s', (_n, sql) => {
    expect(() => a.exec(sql)).not.toThrow();
  });

  it.each(cases)('V7 REJECTS: %s', async (_n, sql) => {
    await applyMigrationV7(a as any);
    expectAbort(a, sql);
  });

  it('V7 still accepts valid same-snapshot rows', async () => {
    await applyMigrationV7(a as any);
    a.exec(`INSERT INTO code_embedding (project_id, embedding_set_id, chunk_id, embedding) VALUES ('${P}','e1','ch1',X'00');
      INSERT INTO symbol_occurrence_resolution (id, project_id, snapshot_id, occurrence_id, resolved_symbol_id, resolution_kind) VALUES ('r','${P}','S1','o1','sym1','EXACT');
      INSERT INTO repository_ref_index_state (project_id, repository_id, ref_name, active_code_index_snapshot_id, generation) VALUES ('${P}','r1','main','S1',1);
      INSERT INTO git_ref (project_id, repository_id, ref_name, ref_type, target_commit_id) VALUES ('${P}','r1','main','BRANCH','c1');`);
  });
});

describe('SA4E-411 SEC-07 — approval decision is final at the DB level', () => {
  let a: SqliteAdapter;
  beforeEach(async () => {
    a = await makeDb(); seed(a);
    a.exec(`INSERT INTO chat_session (id, project_id, repository_id, commit_id, pinned_code_index_snapshot_id) VALUES ('cs','${P}','r1','c1','S1');
      INSERT INTO agent_run (id, project_id, chat_session_id) VALUES ('ar','${P}','cs');
      INSERT INTO approval_request (id, project_id, agent_run_id, action, scope) VALUES ('ap','${P}','ar','w','x');`);
  });
  afterEach(async () => { if (a.isConnected()) await a.disconnect(); });

  it('V6 alone lets APPROVED be overwritten (repro); V7 blocks it but allows PENDING→decision', async () => {
    a.exec(`UPDATE approval_request SET decision='APPROVED' WHERE id='ap'`);
    expect(() => a.exec(`UPDATE approval_request SET decision='REJECTED' WHERE id='ap'`)).not.toThrow();
    a.exec(`UPDATE approval_request SET decision='PENDING' WHERE id='ap'`);
    await applyMigrationV7(a as any);
    a.exec(`UPDATE approval_request SET decision='APPROVED' WHERE id='ap'`);
    expectAbort(a, `UPDATE approval_request SET decision='REJECTED' WHERE id='ap'`, /SEC-07/);
  });
});

describe('SA4E-411 SEC-09 — READY snapshot is immutable', () => {
  let a: SqliteAdapter;
  beforeEach(async () => { a = await makeDb(); seed(a); });
  afterEach(async () => { if (a.isConnected()) await a.disconnect(); });
  const flip = (to: string) => a.exec(`UPDATE code_index_snapshot SET status='${to}' WHERE id='S1'`);

  it('V6 alone lets READY go back to BUILDING and accepts artifacts (repro)', () => {
    flip('READY');
    expect(() => flip('BUILDING')).not.toThrow();
    flip('READY');
    expect(() => a.exec(`INSERT INTO code_symbol (id, project_id, snapshot_id, name, kind, start_line, end_line)
      VALUES ('late','${P}','S1','L','class',1,2)`)).not.toThrow();
  });

  it('V7 blocks READY→BUILDING/FAILED/PENDING but allows READY→SUPERSEDED', async () => {
    await applyMigrationV7(a as any);
    flip('READY');
    for (const s of ['BUILDING', 'FAILED', 'PENDING']) expectAbort(a, `UPDATE code_index_snapshot SET status='${s}' WHERE id='S1'`);
    flip('SUPERSEDED');
    expectAbort(a, `UPDATE code_index_snapshot SET status='READY' WHERE id='S1'`);
  });

  it('V7 blocks insert/update/delete of graph artifacts on a READY snapshot', async () => {
    await applyMigrationV7(a as any);
    flip('READY');
    expectAbort(a, `INSERT INTO code_symbol (id, project_id, snapshot_id, name, kind, start_line, end_line) VALUES ('late','${P}','S1','L','class',1,2)`);
    expectAbort(a, `UPDATE code_symbol SET name='Z' WHERE id='sym1'`);
    expectAbort(a, `DELETE FROM code_symbol WHERE id='sym1'`);
    expectAbort(a, `INSERT INTO symbol_relationship (id, project_id, snapshot_id, from_symbol_id, kind) VALUES ('rl','${P}','S1','sym1','USES')`);
    expectAbort(a, `DELETE FROM code_module WHERE id='m1'`);
  });

  it('V7 keeps BUILDING snapshots writable and publish BUILDING→READY works', async () => {
    await applyMigrationV7(a as any);
    a.exec(`INSERT INTO code_symbol (id, project_id, snapshot_id, name, kind, start_line, end_line) VALUES ('ok','${P}','S1','K','class',1,2)`);
    flip('READY');
    expect(a.get<{ status: string }>(`SELECT status FROM code_index_snapshot WHERE id='S1'`)?.status).toBe('READY');
  });

  it('V7 leaves chunks/embeddings writable on READY (re-embed without reparse, TDD §10.4)', async () => {
    await applyMigrationV7(a as any);
    flip('READY');
    a.exec(`INSERT INTO embedding_set (id, project_id, code_index_snapshot_id, model_key, model_version, dimensions,
      preprocessing_version, tokenizer_version, chunker_version) VALUES ('e2','${P}','S1','m2','1',4,'p','t','c');
      INSERT INTO code_embedding (project_id, embedding_set_id, chunk_id, embedding) VALUES ('${P}','e2','ch1',X'00')`);
  });
});
