/** SA4E-479 — TargetResolver fail-closed behaviour (faked names only, never the real prod DB). */
import { describe, expect, it } from 'vitest';
import type { DatabaseAdapter } from '../../../../../../database/adapters/DatabaseAdapter.js';
import { classifyPostgres, resolveTarget } from '../TargetResolver.js';

function fakePg(name: string | undefined, ext?: string, boom = false): DatabaseAdapter {
  return {
    getEngine: () => 'postgresql',
    getAsync: async (sql: string) => {
      if (boom) throw new Error('connection lost');
      return sql.includes('current_database') ? (name ? { name } : undefined) : (ext ? { v: ext } : undefined);
    },
  } as unknown as DatabaseAdapter;
}

describe('TargetResolver', () => {
  it('classifies sa4e_db as production and UAT/test as not', () => {
    expect(classifyPostgres('sa4e_db', '0.7.0').isProduction).toBe(true);
    expect(classifyPostgres('sa4e_db_uat', null).isProduction).toBe(false);
    expect(classifyPostgres('sa4e_db_test', null).isProduction).toBe(false);
  });

  it('accepts any non-empty PostgreSQL database name and classifies production via name or NODE_ENV', () => {
    expect(classifyPostgres('sdlc', '0.7.0', { NODE_ENV: 'production' })).toEqual({
      database: 'sdlc', engine: 'postgresql', pgvector: '0.7.0', isProduction: true,
    });
    expect(classifyPostgres('sdlc', null, {})).toEqual({
      database: 'sdlc', engine: 'postgresql', pgvector: null, isProduction: false,
    });
    expect(() => classifyPostgres('   ', null)).toThrowError(/cannot identify/);
  });

  it('reads name and pgvector on PostgreSQL (faked)', async () => {
    const t = await resolveTarget(fakePg('sa4e_db_uat', '0.8.0'));
    expect(t).toEqual({ database: 'sa4e_db_uat', engine: 'postgresql', pgvector: '0.8.0', isProduction: false });
  });

  it('fails closed when the name is empty or the query throws', async () => {
    await expect(resolveTarget(fakePg(undefined))).rejects.toMatchObject({ code: 'TARGET_UNKNOWN' });
    await expect(resolveTarget(fakePg('sa4e_db', undefined, true))).rejects.toMatchObject({ code: 'TARGET_UNKNOWN' });
  });

  it('SQLite: production only with NODE_ENV=production', async () => {
    const sqlite = { getEngine: () => 'sqlite' } as unknown as DatabaseAdapter;
    expect((await resolveTarget(sqlite, { NODE_ENV: 'production' })).isProduction).toBe(true);
    expect((await resolveTarget(sqlite, {})).isProduction).toBe(false);
  });

  it('refuses unsupported engines', async () => {
    const mysql = { getEngine: () => 'mysql' } as unknown as DatabaseAdapter;
    await expect(resolveTarget(mysql)).rejects.toMatchObject({ code: 'TARGET_UNKNOWN' });
  });
});
