/** SA4E-479 — the privileged kbRag key needs RBAC_MANAGE on top of CONFIG_EDIT. */
import { describe, expect, it, vi } from 'vitest';
import { requireKbRagKeyPermission } from '../config-kbrag.js';
import { findKbRagDef } from '../../../../config/kb-rag/kb-rag-schema.js';
import { resolveKbRag } from '../../../../config/kb-rag/kb-rag-resolver.js';

const deny = new Response('no', { status: 403 });

function fakeCtx(grant: boolean) {
  const requirePermission = vi.fn(async (_c: unknown, _u: string, perm: string) => (grant ? { roleData: {}, perm } : deny));
  return { requirePermission } as unknown as Parameters<typeof requireKbRagKeyPermission>[1] & { requirePermission: typeof requirePermission };
}

describe('allowUiProdMigrations setting', () => {
  it('is a boolean kbRag key, default false, with a warning description', () => {
    const def = findKbRagDef('allowUiProdMigrations');
    expect(def).toMatchObject({ type: 'boolean', defaultValue: false, envVar: 'KB_ALLOW_UI_PROD_MIGRATIONS' });
    expect(def?.description).toMatch(/WARNING/);
  });

  it('resolves default, admin and env sources', () => {
    expect(resolveKbRag({}, {}).meta.allowUiProdMigrations.source).toBe('default');
    expect(resolveKbRag({}, { allowUiProdMigrations: 'true' }).values.allowUiProdMigrations).toBe(true);
    expect(resolveKbRag({ KB_ALLOW_UI_PROD_MIGRATIONS: '1' }, {}).meta.allowUiProdMigrations.locked).toBe(true);
  });

  it('PATCH on the key requires RBAC_MANAGE: 403 without, null with', async () => {
    const no = fakeCtx(false);
    expect(await requireKbRagKeyPermission({}, no, 'u1', 'allowUiProdMigrations')).toBe(deny);
    expect(no.requirePermission).toHaveBeenCalledWith({}, 'u1', 'RBAC_MANAGE');
    expect(await requireKbRagKeyPermission({}, fakeCtx(true), 'u1', 'allowUiProdMigrations')).toBeNull();
  });

  it('other kbRag keys need no extra permission', async () => {
    const ctx = fakeCtx(false);
    expect(await requireKbRagKeyPermission({}, ctx, 'u1', 'hybridSearchEnabled')).toBeNull();
    expect(ctx.requirePermission).not.toHaveBeenCalled();
  });
});
