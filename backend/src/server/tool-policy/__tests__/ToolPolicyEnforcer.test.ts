/**
 * Unit tests for ToolPolicyEnforcer (SA4E-483).
 * Covers hidden blocking for ALL callers, toolAccess['*'] vs serverId precedence (SEC-483-08),
 * resolveServerId (OI-04), and fail-closed on DB/RBAC errors.
 */
import { describe, it, expect, vi } from 'vitest';
import { ToolPolicyStore } from '../ToolPolicyStore.js';
import {
  enforceToolAccessAndPolicy,
  isAllowedByToolAccess,
  resolveServerId,
  type PermissionLookup,
} from '../ToolPolicyEnforcer.js';

describe('ToolPolicyEnforcer', () => {
  it('resolves canonical serverId using owning server then internal categories (OI-04)', () => {
    expect(resolveServerId('jira_get_issue', 'atlassian', (n) => (n === 'jira_get_issue' ? 'atlassian' : undefined))).toBe('atlassian');
    expect(resolveServerId('mem_search', 'memory')).toBe('code-intel');
    expect(resolveServerId('code_search', 'code')).toBe('code-intel');
    expect(resolveServerId('custom_tool', 'custom-srv')).toBe('custom-srv');
    expect(resolveServerId('unknown_tool', undefined)).toBe('code-intel');
  });

  it('denies hidden tools for both session and API key callers', async () => {
    const store = new ToolPolicyStore(null);
    await store.upsertPolicy('code-intel', 'mem_get', { visibility: 'hidden' }, 'admin');
    const perms: PermissionLookup = async () => [{ permissionId: 'MCP_ACCESS', roleData: {} }];

    const sessionRes = await enforceToolAccessAndPolicy('code-intel', 'mem_get', { userId: 'u1', apiKey: false }, store, perms);
    expect(sessionRes.allowed).toBe(false);

    const apiKeyRes = await enforceToolAccessAndPolicy('code-intel', 'mem_get', { userId: 'api-key-user', apiKey: true }, store, perms);
    expect(apiKeyRes.allowed).toBe(false);
  });

  it('enforces toolAccess[serverId] vs wildcard precedence explicitly (SEC-483-08)', () => {
    // Empty/absent allows all
    expect(isAllowedByToolAccess(undefined, 'code-intel', 'mem_search')).toBe(true);
    expect(isAllowedByToolAccess({}, 'code-intel', 'mem_search')).toBe(true);

    // Wildcard deny
    expect(isAllowedByToolAccess({ '*': { enabled: false } }, 'code-intel', 'mem_search')).toBe(false);

    // Specific server rule overrides wildcard
    const map = {
      '*': { enabled: false },
      'code-intel': { enabled: true, tools: { mem_search: true, mem_delete: false } },
    };
    expect(isAllowedByToolAccess(map, 'code-intel', 'mem_search')).toBe(true);
    expect(isAllowedByToolAccess(map, 'code-intel', 'mem_delete')).toBe(false);
    expect(isAllowedByToolAccess(map, 'other-server', 'foo')).toBe(false);

    // Non-empty toolAccess without matching server or '*' denies
    expect(isAllowedByToolAccess({ atlassian: { enabled: true } }, 'code-intel', 'mem_search')).toBe(false);
  });

  it('fails closed when policy store or permission lookup throws', async () => {
    const brokenStore = new ToolPolicyStore(null);
    vi.spyOn(brokenStore, 'getEffectivePolicy').mockRejectedValueOnce(new Error('DB down'));
    const okPerms: PermissionLookup = async () => [{ permissionId: 'MCP_ACCESS', roleData: {} }];

    const r1 = await enforceToolAccessAndPolicy('code-intel', 'mem_search', { userId: 'u1', apiKey: false }, brokenStore, okPerms);
    expect(r1.allowed).toBe(false);

    const okStore = new ToolPolicyStore(null);
    const brokenPerms: PermissionLookup = async () => { throw new Error('RBAC down'); };
    const r2 = await enforceToolAccessAndPolicy('code-intel', 'mem_search', { userId: 'u1', apiKey: false }, okStore, brokenPerms);
    expect(r2.allowed).toBe(false);
  });

  it('denies session caller without MCP_ACCESS permission', async () => {
    const store = new ToolPolicyStore(null);
    const noAccess: PermissionLookup = async () => [];
    const res = await enforceToolAccessAndPolicy('code-intel', 'mem_search', { userId: 'u1', apiKey: false }, store, noAccess);
    expect(res.allowed).toBe(false);
  });
});
