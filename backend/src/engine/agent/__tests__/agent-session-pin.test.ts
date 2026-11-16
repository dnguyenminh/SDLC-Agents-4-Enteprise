/**
 * SA4E-413 B3 (TA-REVIEW-A) — a chat session may only pin a READY snapshot.
 * Decision (DEV-FIX-3): enforced in AgentPersistenceService.createSession, the V6
 * trigger is left untouched (DROP/CREATE would risk existing seeds and PG parity).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { applyMigrationV6 } from '../../db/migration-v6.js';
import { applyMigrationV8 } from '../../db/migration-v8.js';
import { AgentPersistenceService } from '../agent-persistence.js';

const P = 'proj1';
let adapter: SqliteAdapter;
let svc: AgentPersistenceService;

beforeEach(async () => {
  adapter = new SqliteAdapter(':memory:');
  await adapter.connect();
  adapter.exec(`CREATE TABLE schema_version (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
    INSERT INTO schema_version (version) VALUES (5);`);
  await applyMigrationV6(adapter as any);
  await applyMigrationV8(adapter as any);
  adapter.exec(`
    INSERT INTO repository (id, project_id, display_name) VALUES ('r1', '${P}', 'repo');
    INSERT INTO git_commit (id, project_id, repository_id, commit_sha) VALUES ('c1', '${P}', 'r1', 'sha-1');
    INSERT INTO code_index_snapshot (id, project_id, repository_id, commit_id, config_fingerprint, code_model_version, status)
      VALUES ('SB', '${P}', 'r1', 'c1', 'fp1', 'v1', 'BUILDING'),
             ('SR', '${P}', 'r1', 'c1', 'fp2', 'v1', 'READY');`);
  svc = new AgentPersistenceService(adapter as any);
});
afterEach(async () => { if (adapter.isConnected()) await adapter.disconnect(); });

const sessions = () => adapter.get<{ n: number }>(`SELECT COUNT(*) AS n FROM chat_session`)!.n;

describe('SA4E-413 B3 createSession pins READY only', () => {
  it('rejects a BUILDING snapshot and writes no session', async () => {
    await expect(svc.createSession(P, 'r1', 'c1', 'SB')).rejects.toThrow(/SNAPSHOT_NOT_READY/);
    expect(sessions()).toBe(0);
  });
  it('rejects an unknown snapshot', async () => {
    await expect(svc.createSession(P, 'r1', 'c1', 'nope')).rejects.toThrow(/SNAPSHOT_NOT_READY/);
  });
  it('accepts a READY snapshot', async () => {
    const id = await svc.createSession(P, 'r1', 'c1', 'SR');
    expect(id).toBeTruthy();
    expect(sessions()).toBe(1);
  });
});
