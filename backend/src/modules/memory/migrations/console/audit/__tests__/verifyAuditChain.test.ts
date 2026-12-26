import { describe, expect, it } from 'vitest';
import { entryHash, type AuditPayload } from '../MigrationAudit.js';
import { AUDIT_GENESIS_HASH, verifyAuditChain } from '../verifyAuditChain.js';

function makeRow(prevHash: string, payload: AuditPayload) {
  const hash = entryHash(prevHash, payload);
  return { hash, row: { action: 'MIGRATION_PLAN', changes: JSON.stringify({ ...payload, prevHash, entryHash: hash }) } };
}

describe('verifyAuditChain', () => {
  it('returns ok:true on empty and valid chained rows', () => {
    expect(verifyAuditChain([])).toEqual({ ok: true, checked: 0, headHash: AUDIT_GENESIS_HASH });
    const a = makeRow(AUDIT_GENESIS_HASH, { migrationId: 'kb-chunk', planHash: 'p1' });
    const b = makeRow(a.hash, { migrationId: 'kb-chunk', jobId: 'j1', result: 'succeeded' });
    expect(verifyAuditChain([a.row, b.row])).toEqual({ ok: true, checked: 2, headHash: b.hash });
  });

  it('detects tampered payload (entryHash mismatch) and broken prevHash link', () => {
    const a = makeRow(AUDIT_GENESIS_HASH, { migrationId: 'kb-chunk', planHash: 'p1' });
    const tampered = { action: 'MIGRATION_PLAN', changes: a.row.changes.replace('p1', 'p2') };
    const r1 = verifyAuditChain([tampered]);
    expect(r1.ok).toBe(false);
    expect(r1.brokenAt).toBe(0);
    expect(r1.reason).toBe('entryHash mismatch');

    const badLink = makeRow('f'.repeat(64), { migrationId: 'kb-chunk', result: 'failed' });
    const r2 = verifyAuditChain([a.row, badLink.row]);
    expect(r2.ok).toBe(false);
    expect(r2.brokenAt).toBe(1);
    expect(r2.reason).toBe('prevHash mismatch');
  });

  it('detects invalid JSON or missing chain fields', () => {
    expect(verifyAuditChain([{ changes: '{not-json' }]).reason).toBe('invalid JSON payload');
    expect(verifyAuditChain([{ changes: '{"migrationId":"x"}' }]).reason).toBe('missing chain hash fields');
  });
});
