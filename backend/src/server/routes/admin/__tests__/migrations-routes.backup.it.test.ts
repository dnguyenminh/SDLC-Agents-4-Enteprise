/**
 * SA4E-479 FEAT-003 — backup routes on SQLite (FSD UC-06, TDD 8): capability report, the
 * traversal-safe record flow (strict fileName, realpath confinement, size + SHA-256 re-check)
 * and the PostgreSQL-only trigger refusal. Backup files are never served over HTTP.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Harness } from './migrations-test-harness.js';
import { buildHarness, json, req } from './migrations-test-harness.js';

const BASE = '/api/admin/migrations';
const FILE = 'index.db_2026-01-01-00-00-00';
let h: Harness;

beforeEach(async () => { h = await buildHarness(); });
afterEach(async () => { await h.cleanup(); });

/** The record body of a real file written into the harness backup dir. */
function recordBody(content: Buffer, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    fileName: FILE, sha256: createHash('sha256').update(content).digest('hex'),
    sizeBytes: content.length, takenAt: new Date().toISOString(), ...overrides,
  };
}

describe('GET /backup', () => {
  it('reports the SQLite capability (no trigger) and no record yet', async () => {
    const res = await req(h.app, 'GET', `${BASE}/backup`);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.canTrigger).toBe(false);
    expect(body.reason).toContain('PostgreSQL-only');
    expect(body.latest).toBeNull();
  });
});

describe('POST /backup/record', () => {
  it('a traversal fileName is refused by the strict schema (400)', async () => {
    const res = await req(h.app, 'POST', `${BASE}/backup/record`, recordBody(Buffer.from('x'), { fileName: '../evil' }));
    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe('VALIDATION_FAILED');
  });

  it('a file missing from the backup directory is refused (400)', async () => {
    const res = await req(h.app, 'POST', `${BASE}/backup/record`, recordBody(Buffer.from('x')));
    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe('VALIDATION_FAILED');
  });

  it('a wrong sha256 or size is 422 CHECKSUM_MISMATCH', async () => {
    const content = Buffer.from('real backup content');
    writeFileSync(path.join(h.backupDir, FILE), content);
    const wrongSha = await req(h.app, 'POST', `${BASE}/backup/record`, recordBody(content, { sha256: 'a'.repeat(64) }));
    expect(wrongSha.status).toBe(422);
    expect((await json(wrongSha)).error).toBe('CHECKSUM_MISMATCH');
    const wrongSize = await req(h.app, 'POST', `${BASE}/backup/record`, recordBody(content, { sizeBytes: content.length + 1 }));
    expect(wrongSize.status).toBe(422);
  });

  it('a verified file is recorded (200 + BACKUP_RECORD audit + latest on the list)', async () => {
    const content = Buffer.from('sqlite backup copy');
    writeFileSync(path.join(h.backupDir, FILE), content);
    const res = await req(h.app, 'POST', `${BASE}/backup/record`, recordBody(content, { note: 'operator copy' }));
    expect(res.status).toBe(200);
    expect((await json(res)).backupId).toBeTruthy();
    expect(h.audits.some((a) => a.action === 'BACKUP_RECORD')).toBe(true);
    const list = await json(await req(h.app, 'GET', BASE));
    expect(list.backup.latest).toMatchObject({ fileName: FILE, mode: 'recorded' });
  });
});

describe('POST /backup/trigger', () => {
  it('on SQLite the automatic trigger is 409 TRIGGER_UNAVAILABLE', async () => {
    const res = await req(h.app, 'POST', `${BASE}/backup/trigger`, {});
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe('TRIGGER_UNAVAILABLE');
  });
});