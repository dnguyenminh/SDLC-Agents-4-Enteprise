/** SA4E-479 — GateEnvBuilder per family, and parity with the unchanged CLI guards. */
import { describe, expect, it } from 'vitest';
import * as chunk from '../../../chunk/cli-contract.js';
import * as vector from '../../../../vector/cli-contract.js';
import * as backlog from '../../../../task-queue/backlog-cli-contract.js';
import { buildGateEnv } from '../GateEnvBuilder.js';
import { getGateFamily } from '../GateFamily.js';

const P = { database: 'sa4e_db_uat', isProduction: false, backupVerified: true, appliedBy: 'admin' };

describe('GateEnvBuilder', () => {
  it('chunk: sets KB_CHUNK_* gates and ledger fields, no ALLOW_PROD on non-prod', () => {
    const env = buildGateEnv(getGateFamily('chunk'), P);
    expect(env).toMatchObject({ KB_CHUNK_ALLOW_WRITE: '1', KB_CHUNK_BACKUP_VERIFIED: '1',
      KB_CHUNK_TARGET_DB: 'sa4e_db_uat', KB_CHUNK_APPLIED_BY: 'admin' });
    expect(env.KB_CHUNK_ALLOW_PROD).toBeUndefined();
  });

  it('vector and backlog use their own prefixes; prod adds ALLOW_PROD', () => {
    const v = buildGateEnv(getGateFamily('vector'), { ...P, database: 'sa4e_db', isProduction: true });
    const b = buildGateEnv(getGateFamily('backlog'), { ...P, database: 'sa4e_db', isProduction: true });
    expect(v).toMatchObject({ KB_VECTOR_ALLOW_PROD: '1', KB_VECTOR_ALLOW_WRITE: '1' });
    expect(b).toMatchObject({ KB_BACKLOG_ALLOW_PROD: '1', KB_BACKLOG_ALLOW_WRITE: '1' });
    expect(v.KB_CHUNK_ALLOW_WRITE).toBeUndefined();
  });

  it('never reads or mutates process.env', () => {
    const before = JSON.stringify(process.env);
    buildGateEnv(getGateFamily('chunk'), P);
    expect(JSON.stringify(process.env)).toBe(before);
  });
});

describe('GateFamily parity with the CLI contracts', () => {
  const cases = [
    ['chunk', chunk.checkTargetDatabase, chunk.checkWriteGuards],
    ['vector', vector.checkTargetDatabase, vector.checkWriteGuards],
    ['backlog', backlog.checkBacklogTargetDatabase, backlog.checkBacklogWriteGuards],
  ] as const;

  it.each(cases)('%s: same result as the CLI function for the same env', (id, target, write) => {
    const family = getGateFamily(id);
    for (const db of ['sa4e_db', 'sa4e_db_uat', 'sa4e_db_test', 'other']) {
      for (const prod of [true, false]) {
        const env = buildGateEnv(family, { ...P, database: db, isProduction: prod });
        expect(family.checkTarget(env, db)).toEqual(target(env, db));
      }
    }
    const unverified = buildGateEnv(family, { ...P, backupVerified: false });
    expect(family.checkWrite(unverified)).toEqual(write(unverified));
    expect(family.checkWrite(unverified).ok).toBe(false);
  });
});
