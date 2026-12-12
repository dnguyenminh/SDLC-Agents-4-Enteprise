/**
 * SA4E-413 — Live PostgreSQL DDL verification for migration-v6-pg.ts + migration-v7-v8-pg.ts.
 *
 * Runs inside an isolated temporary schema (sa4e413_it_<ts>), executes V6 + V7/V8
 * twice (idempotency), verifies all 29 V6 tables (+ staged_patch), composite FK
 * cross-snapshot rejection, trg_16k_aevent_run_seq auto-increment, and
 * trg_16k_staged_patch_immutable blocking UPDATE & DELETE.
 * Explicitly skips (never fakes PASS) if live PostgreSQL is unreachable.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import pg from 'pg';
import { applyMigrationV6Pg, V6_TABLES_PG } from '../migration-v6-pg.js';
import { applyMigrationV7V8Pg } from '../migration-v7-v8-pg.js';

function readEnvDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL?.trim()) return process.env.DATABASE_URL.trim();
  const candidates = [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), 'backend/.env')];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^DATABASE_URL=(.+)$/);
      if (match?.[1]?.trim()) return match[1].trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return null;
}

async function connectLivePg(): Promise<{ client: pg.Client } | { skipReason: string }> {
  const connectionString = readEnvDatabaseUrl();
  if (!connectionString) return { skipReason: 'DATABASE_URL not configured in env or backend/.env' };
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 3000,
    query_timeout: 5000,
  });
  try {
    await client.connect();
    return { client };
  } catch (err) {
    await client.end().catch(() => undefined);
    const code = (err as { code?: string }).code ?? 'CONNECT_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    return { skipReason: `Live PostgreSQL unreachable (${code}: ${message})` };
  }
}

async function seedFixtureHierarchy(client: pg.Client): Promise<void> {
  await client.query(`INSERT INTO repository (id, project_id, display_name) VALUES ('r1','p1','repo')`);
  await client.query(`INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1','p1','r1','sha1')`);
  await client.query(
    `INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
     VALUES ('S1','p1','r1','c1','fp1','v6','READY'), ('S2','p1','r1','c1','fp2','v6','READY')`,
  );
  await client.query(
    `INSERT INTO code_module (id, project_id, snapshot_id, name, root_path) VALUES ('M1','p1','S1','core','src')`,
  );
  await client.query(
    `INSERT INTO chat_session (id, project_id, repository_id, commit_id, pinned_code_index_snapshot_id)
     VALUES ('cs1','p1','r1','c1','S1')`,
  );
  await client.query(`INSERT INTO agent_run (id, project_id, chat_session_id) VALUES ('run1','p1','cs1')`);
  await client.query(`INSERT INTO change_set (id, project_id, agent_run_id, base_commit_id) VALUES ('chg1','p1','run1','c1')`);
}

async function assertPgTablesAndFk(client: pg.Client, schema: string): Promise<void> {
  const { rows } = await client.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = $1`, [schema],
  );
  const existing = new Set(rows.map((r) => r.table_name));
  for (const tbl of [...V6_TABLES_PG, 'staged_patch']) {
    expect(existing.has(tbl), `PG table ${tbl} missing in schema ${schema}`).toBe(true);
  }
  expect(V6_TABLES_PG).toHaveLength(29);
  await seedFixtureHierarchy(client);
  await expect(
    client.query(
      `INSERT INTO code_symbol (id, project_id, snapshot_id, module_id, name, kind, start_line, end_line)
       VALUES ('sym-bad','p1','S2','M1','BadSym','function',1,2)`,
    ),
  ).rejects.toMatchObject({ code: '23503' });
}

async function assertPgTriggers(client: pg.Client): Promise<void> {
  const ev1 = await client.query<{ run_seq: number }>(
    `INSERT INTO agent_event (project_id, agent_run_id, type, payload_json) VALUES ('p1','run1','STEP','{}'::jsonb) RETURNING run_seq`,
  );
  const ev2 = await client.query<{ run_seq: number }>(
    `INSERT INTO agent_event (project_id, agent_run_id, type, payload_json) VALUES ('p1','run1','STEP','{}'::jsonb) RETURNING run_seq`,
  );
  expect([ev1.rows[0].run_seq, ev2.rows[0].run_seq]).toEqual([1, 2]);
  await client.query(
    `INSERT INTO staged_patch (change_set_id, project_id, workspace_id, base_revision, file_path, original_content_hash, expected_new_hash, diff, diff_hash)
     VALUES ('chg1','p1','ws1','c1','src/a.ts','h0','h1','+a','dh1')`,
  );
  await expect(client.query(`UPDATE staged_patch SET diff = '+tampered' WHERE change_set_id = 'chg1'`)).rejects.toThrow(/immutable/i);
  await expect(client.query(`DELETE FROM staged_patch WHERE change_set_id = 'chg1'`)).rejects.toThrow(/immutable/i);
}

describe('SA4E-413: Live PostgreSQL V6 + V7/V8 DDL, composite FKs, and triggers', () => {
  it('applies V6 + V7/V8 idempotently (2x) and enforces all 29 tables, FKs, and triggers on live PG', async (ctx) => {
    const conn = await connectLivePg();
    if ('skipReason' in conn) {
      console.warn(`[SA4E-413 PG IT] Skipped: ${conn.skipReason}`);
      ctx.skip(conn.skipReason);
      return;
    }
    const { client } = conn;
    const schema = `sa4e413_it_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const exec = (sql: string) => client.query(sql);
    try {
      await client.query(`CREATE SCHEMA "${schema}"`);
      await client.query(`SET search_path TO "${schema}"`);

      // Idempotent 2x execution
      await applyMigrationV6Pg(exec);
      await applyMigrationV7V8Pg(exec);
      await applyMigrationV6Pg(exec);
      await applyMigrationV7V8Pg(exec);

      await assertPgTablesAndFk(client, schema);
      await assertPgTriggers(client);
    } finally {
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
      await client.end().catch(() => undefined);
    }
  }, 30_000);
});
