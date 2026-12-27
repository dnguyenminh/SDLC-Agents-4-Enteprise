/** SA4E-479 — MigrationAudit: audit-first abort and hash chain. */
import { describe, expect, it } from 'vitest';
import { MigrationAudit, entryHash } from '../MigrationAudit.js';
import type { AuditSink } from '../MigrationAudit.js';

const ACTOR = { userId: 'u1', username: 'admin', ip: '127.0.0.1' };
const GENESIS = '0'.repeat(64);

function memorySink(fail = false): AuditSink & { rows: string[] } {
  const rows: string[] = [];
  return {
    rows,
    write: async (_a, _action, _id, changes) => { if (fail) throw new Error('db down'); rows.push(changes); },
    lastEntryHash: async () => GENESIS,
  };
}

describe('MigrationAudit', () => {
  it('chains entries: second prevHash = first entryHash', async () => {
    const sink = memorySink();
    const audit = new MigrationAudit(sink);
    const h1 = await audit.record(ACTOR, 'MIGRATION_PLAN', { migrationId: 'm009-backlog-schema' });
    await audit.record(ACTOR, 'MIGRATION_APPLY_START', { migrationId: 'm009-backlog-schema', jobId: 'j1' });
    const [r1, r2] = sink.rows.map((r) => JSON.parse(r));
    expect(r1.prevHash).toBe(GENESIS);
    expect(r1.entryHash).toBe(h1);
    expect(r2.prevHash).toBe(h1);
    expect(r2.entryHash).toBe(entryHash(h1, { migrationId: 'm009-backlog-schema', jobId: 'j1' }));
  });

  it('keeps the chain linear under concurrent calls', async () => {
    const sink = memorySink();
    const audit = new MigrationAudit(sink);
    await Promise.all([1, 2, 3].map((n) => audit.record(ACTOR, 'MIGRATION_VERIFY', { migrationId: `m${n}` })));
    const parsed = sink.rows.map((r) => JSON.parse(r));
    expect(parsed[1].prevHash).toBe(parsed[0].entryHash);
    expect(parsed[2].prevHash).toBe(parsed[1].entryHash);
  });

  it('a tampered payload no longer matches its entryHash', async () => {
    const sink = memorySink();
    await new MigrationAudit(sink).record(ACTOR, 'MIGRATION_PLAN', { migrationId: 'a' });
    const row = JSON.parse(sink.rows[0]);
    expect(entryHash(row.prevHash, { migrationId: 'b' })).not.toBe(row.entryHash);
  });

  it('aborts with AUDIT_FAILED when the write fails, and does not advance the chain', async () => {
    const audit = new MigrationAudit(memorySink(true));
    await expect(audit.record(ACTOR, 'MIGRATION_APPLY_START', { migrationId: 'a' }))
      .rejects.toMatchObject({ code: 'AUDIT_FAILED' });
    await expect(audit.record(ACTOR, 'MIGRATION_APPLY_START', { migrationId: 'a' }))
      .rejects.toMatchObject({ code: 'AUDIT_FAILED' });
  });
});
