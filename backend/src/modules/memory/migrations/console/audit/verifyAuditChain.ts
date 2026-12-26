/**
 * SA4E-479 — verify the hash chain integrity of persisted `MIGRATION_*` audit entries.
 * Reuses `entryHash` from `MigrationAudit.ts` as the single source of truth.
 */
import { entryHash, type AuditPayload } from './MigrationAudit.js';

export const AUDIT_GENESIS_HASH = '0'.repeat(64);

export interface AuditChainRow {
  readonly action?: string;
  readonly changes: string;
}

export interface AuditChainVerifyResult {
  readonly ok: boolean;
  readonly checked: number;
  readonly headHash: string;
  readonly brokenAt?: number;
  readonly reason?: string;
}

function stripHashFields(parsed: Record<string, unknown>): AuditPayload {
  const { prevHash: _p, entryHash: _e, ...rest } = parsed;
  return rest as unknown as AuditPayload;
}

/**
 * Verify ordered (oldest → newest) audit rows against the linear SHA-256 chain.
 */
export function verifyAuditChain(rows: readonly AuditChainRow[]): AuditChainVerifyResult {
  let expectedPrev = AUDIT_GENESIS_HASH;
  for (let i = 0; i < rows.length; i++) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rows[i].changes) as Record<string, unknown>;
    } catch {
      return { ok: false, checked: i, headHash: expectedPrev, brokenAt: i, reason: 'invalid JSON payload' };
    }
    const prevHash = parsed.prevHash;
    const storedHash = parsed.entryHash;
    if (typeof prevHash !== 'string' || typeof storedHash !== 'string') {
      return { ok: false, checked: i, headHash: expectedPrev, brokenAt: i, reason: 'missing chain hash fields' };
    }
    if (prevHash !== expectedPrev) {
      return { ok: false, checked: i, headHash: expectedPrev, brokenAt: i, reason: 'prevHash mismatch' };
    }
    const computed = entryHash(prevHash, stripHashFields(parsed));
    if (computed !== storedHash) {
      return { ok: false, checked: i, headHash: expectedPrev, brokenAt: i, reason: 'entryHash mismatch' };
    }
    expectedPrev = storedHash;
  }
  return { ok: true, checked: rows.length, headHash: expectedPrev };
}
