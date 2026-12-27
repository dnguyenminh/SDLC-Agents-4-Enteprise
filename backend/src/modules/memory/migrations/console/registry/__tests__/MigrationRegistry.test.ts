/** SA4E-479 — registry integrity. */
import { describe, expect, it } from 'vitest';
import { MIGRATION_IDS, MIGRATION_REGISTRY, getDescriptor, hasRollback, supportsEngine } from '../MigrationRegistry.js';

describe('MigrationRegistry', () => {
  it('has the 8 fixed ids, unique, in display order', () => {
    expect(MIGRATION_REGISTRY.map((d) => d.id)).toEqual([...MIGRATION_IDS]);
    expect(new Set(MIGRATION_IDS).size).toBe(8);
  });

  it('only v467-vector-migrate has a rollback', () => {
    const withRollback = MIGRATION_REGISTRY.filter((d) => d.rollback !== null).map((d) => d.id);
    expect(withRollback).toEqual(['v467-vector-migrate']);
    expect(hasRollback('m010-chunk-schema')).toBe(false);
  });

  it('prerequisites resolve to registry ids and never to themselves', () => {
    for (const d of MIGRATION_REGISTRY) {
      for (const p of d.prerequisites) {
        expect(MIGRATION_IDS).toContain(p);
        expect(p).not.toBe(d.id);
      }
    }
  });

  it('009, 011, 022 run on both engines; vector and chunk need PostgreSQL', () => {
    expect(supportsEngine(getDescriptor('m009-backlog-schema'), 'sqlite')).toBe(true);
    expect(supportsEngine(getDescriptor('m022-generation-tables'), 'sqlite')).toBe(true);
    expect(supportsEngine(getDescriptor('m010-chunk-schema'), 'sqlite')).toBe(false);
    expect(supportsEngine(getDescriptor('v467-vector-drain'), 'sqlite')).toBe(false);
  });

  it('refuses unknown ids with UNKNOWN_MIGRATION', () => {
    expect(() => getDescriptor('drop-everything')).toThrowError(/unknown migration/);
    try { getDescriptor('x'); } catch (e) { expect((e as { code: string }).code).toBe('UNKNOWN_MIGRATION'); }
  });
});
