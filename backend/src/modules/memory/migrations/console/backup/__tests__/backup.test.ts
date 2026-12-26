/**
 * SA4E-479 FEAT-002 — backup: record verification (traversal fileName, symlink escape, replaced
 * file, bad magic, size), guard-check 11 (24 h, checksum re-verified), trigger args, capability.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SqliteAdapter } from '../../../../../../database/adapters/SqliteAdapter.js';
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import { ensureConsoleSchema } from '../../schema/ConsoleSchemaBootstrap.js';
import { BackupCapability, parseMajor } from '../BackupCapability.js';
import { verifyBackupFile } from '../BackupRecorder.js';
import { BackupRepository } from '../BackupRepository.js';
import { BackupService } from '../BackupService.js';
import { dumpArgs, triggerBackup } from '../BackupTrigger.js';

const TARGET = { database: 'sa4e_db_uat', engine: 'postgresql' as const, pgvector: '0.8.0', isProduction: false };
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

describe('backup', () => {
  let dir: string;
  let db: SqliteAdapter;
  let service: BackupService;
  let now: number;
  const write = (name: string, body: string) => { fs.writeFileSync(path.join(dir, name), body); return { fileName: name, sha256: sha(body), sizeBytes: Buffer.byteLength(body) }; };
  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e479-bk-'));
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await ensureConsoleSchema(db as unknown as DatabaseAdapter);
    now = Date.parse('2026-12-25T10:00:00Z');
    service = new BackupService({ repo: new BackupRepository(db as unknown as DatabaseAdapter), capability: new BackupCapability(), dir, now: () => now });
  });
  afterEach(async () => { await db.disconnect(); fs.rmSync(dir, { recursive: true, force: true }); });

  it('records a valid pg_dump archive and accepts it for apply', async () => {
    const claim = write('sa4e_db_uat_1.dump', 'PGDMP-archive-body');
    const rec = await service.record('u1', TARGET, { ...claim, takenAt: '2026-12-25T09:00:00Z' });
    expect(rec.mode).toBe('recorded');
    await expect(service.verifyForApply(rec.backupId, 'sa4e_db_uat', 'postgresql')).resolves.toMatchObject({ backupId: rec.backupId });
  });

  it('refuses a traversal fileName and a symlink that escapes the directory', async () => {
    await expect(verifyBackupFile(dir, { fileName: '../etc.dump', sha256: 'a'.repeat(64), sizeBytes: 1 }, 'postgresql')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    const outside = path.join(os.tmpdir(), `sa4e479-outside-${process.pid}.dump`);
    fs.writeFileSync(outside, 'PGDMP');
    try {
      fs.symlinkSync(outside, path.join(dir, 'link.dump'));
    } catch {
      return; // symlinks need privileges on Windows; the regex/traversal leg above still ran
    }
    await expect(verifyBackupFile(dir, { fileName: 'link.dump', sha256: sha('PGDMP'), sizeBytes: 5 }, 'postgresql')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    fs.rmSync(outside, { force: true });
  });

  it('bad magic and wrong checksum are CHECKSUM_MISMATCH', async () => {
    const bad = write('plain.dump', 'NOT-A-DUMP');
    await expect(service.record('u1', TARGET, { ...bad, takenAt: '2026-12-25T09:00:00Z' })).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' });
    const good = write('good.dump', 'PGDMP123');
    await expect(service.record('u1', TARGET, { ...good, sha256: 'b'.repeat(64), takenAt: '2026-12-25T09:00:00Z' })).rejects.toMatchObject({ code: 'CHECKSUM_MISMATCH' });
  });

  it('a file replaced after recording and an expired backup are BACKUP_REQUIRED', async () => {
    const rec = await service.record('u1', TARGET, { ...write('r.dump', 'PGDMP-one'), takenAt: '2026-12-25T09:00:00Z' });
    fs.writeFileSync(path.join(dir, 'r.dump'), 'PGDMP-two');
    await expect(service.verifyForApply(rec.backupId, 'sa4e_db_uat', 'postgresql')).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
    const old = await service.record('u1', TARGET, { ...write('o.dump', 'PGDMP-old'), takenAt: '2026-12-24T09:00:00Z' });
    await expect(service.verifyForApply(old.backupId, 'sa4e_db_uat', 'postgresql')).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
    await expect(service.verifyForApply(undefined, 'sa4e_db_uat', 'postgresql')).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
    await expect(service.verifyForApply(rec.backupId, 'sa4e_db', 'postgresql')).rejects.toMatchObject({ code: 'BACKUP_REQUIRED' });
  });

  it('trigger runs pg_dump with fixed args, PGPASSWORD only in the child env, then hashes', async () => {
    const conn = { host: 'h', port: 5432, user: 'u', password: 'pw', database: 'sa4e_db_uat' };
    let seen: { args: readonly string[]; env: NodeJS.ProcessEnv } | null = null;
    const made = await triggerBackup(conn, dir, async (args, env) => {
      seen = { args, env };
      fs.writeFileSync(args[args.length - 1], 'PGDMP-triggered');
    }, { PATH: 'x' });
    expect(seen!.args.slice(0, 9)).toEqual(dumpArgs(conn, 'f').slice(0, 9));
    expect(seen!.args).not.toContain('pw');
    expect(seen!.env).toEqual({ PATH: 'x', PGPASSWORD: 'pw' });
    expect(made.sha256).toBe(sha('PGDMP-triggered'));
  });

  it('capability: version parsing, too-old pg_dump, missing binary, SQLite, cache', async () => {
    expect(parseMajor('pg_dump (PostgreSQL) 16.2')).toBe(16);
    expect(parseMajor('17.1 (Debian 17.1-1)')).toBe(17);
    let calls = 0;
    const cap = new BackupCapability(async () => { calls += 1; return { stdout: 'pg_dump (PostgreSQL) 15.4' }; }, () => 0);
    expect(await cap.probe('16.1')).toMatchObject({ canTrigger: false, pgDumpMajor: 15, serverMajor: 16 });
    await cap.probe('16.1');
    expect(calls).toBe(1);
    const missing = new BackupCapability(async () => { throw new Error('ENOENT'); });
    expect((await missing.probe('16.1')).canTrigger).toBe(false);
    expect((await new BackupCapability().probe(null)).reason).toMatch(/PostgreSQL-only/);
  });
});
