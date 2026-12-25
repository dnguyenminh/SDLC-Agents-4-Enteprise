/** SA4E-479 — ProdOptIn effective value (TDD D9). */
import { describe, expect, it } from 'vitest';
import { isUiMigrationAllowed } from '../ProdOptIn.js';
import type { OptInResolution } from '../ProdOptIn.js';

const res = (source: string, value: boolean): OptInResolution => ({
  values: { allowUiProdMigrations: value }, meta: { allowUiProdMigrations: { source } },
});

describe('isUiMigrationAllowed', () => {
  it('default source: OFF on production, ON elsewhere', () => {
    expect(isUiMigrationAllowed(true, () => res('default', false))).toBe(false);
    expect(isUiMigrationAllowed(false, () => res('default', false))).toBe(true);
  });

  it('explicit admin or env value wins', () => {
    expect(isUiMigrationAllowed(true, () => res('admin', true))).toBe(true);
    expect(isUiMigrationAllowed(false, () => res('admin', false))).toBe(false);
    expect(isUiMigrationAllowed(true, () => res('env', true))).toBe(true);
  });

  it('fails closed when the setting is unreadable or unresolved', () => {
    expect(() => isUiMigrationAllowed(true, () => { throw new Error('x'); })).toThrowError(/cannot read/);
    expect(() => isUiMigrationAllowed(true, () => ({ values: {}, meta: {} }))).toThrowError(/not resolved/);
  });
});
