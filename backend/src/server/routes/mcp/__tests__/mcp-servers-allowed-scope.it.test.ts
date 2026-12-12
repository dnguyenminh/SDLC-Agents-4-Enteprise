/**
 * SA4E-445 NEW-02(b) — the per-role `allowedServers` scope on the SA4E-215
 * MCP server routes.
 *
 * The platform models a per-role server scope in `group_permissions.role_data.
 * allowedServers`. The admin CRUD enforced it, but the SA4E-215 handlers never
 * read it, so a role restricted to a subset of servers could manage EVERY
 * server through this surface.
 *
 * SCOPE KEY of this group: the DB `server_id`, because that is the identifier
 * the `:id` route param carries.
 *
 * Uses the REAL SA4E-215 router and the REAL admin SQLite DB.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Hono } from 'hono';
import {
  createGroup,
  createSession,
  createUser,
  getDbAdapter,
  initAdapters,
} from '../../../../admin/admin-db.js';
import { ensureSa4e215Tables } from '../../../../database/schema-registry/ensure-sa4e-215.js';
import { createSa4e215Route } from '../../sa4e-215/index.js';

const PROJECT = 'prj-sa4e-445-allowed-scope';

/** Insert a persisted MCP server row with an explicit server_id. */
async function insertServer(serverId: string, name: string): Promise<void> {
  const now = new Date().toISOString();
  await getDbAdapter().runAsync(
    `INSERT INTO mcp_servers
       (server_id, project_id, name, transport_type, command, args, disabled, created_at, updated_at)
     VALUES (?, ?, ?, 'stdio', 'npx', '["-y","server-filesystem"]', 0, ?, ?)`,
    [serverId, PROJECT, name, now, now],
  );
}

/** Re-seed the two scope fixture rows so every test starts from the same state. */
async function seedServers(): Promise<void> {
  await getDbAdapter().runAsync('DELETE FROM mcp_servers WHERE project_id = ?', [PROJECT]);
  await insertServer('srv-1', 'scope-srv-1');
  await insertServer('srv-2', 'scope-srv-2');
}

/** Create a user in a group that carries the given MCP scope and return a session token. */
async function sessionForScope(roleData: Record<string, unknown>, label: string): Promise<string> {
  const group = await createGroup(`grp-sa4e215-scope-${label}-${Date.now()}`, [
    { permissionId: 'MCP_ACCESS', roleData },
    { permissionId: 'MCP_MANAGE', roleData },
  ]);
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', group.accessGroupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('SA4E-445 NEW-02(b): /api/sa4e-215/mcp/servers allowedServers scope', () => {
  let app: Hono;
  let scopedToken: string;
  let wildcardToken: string;
  let unscopedToken: string;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    await getDbAdapter().runAsync(
      'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
      [PROJECT, 'SA4E-445 Allowed Scope Test'],
    );
    await insertServer('srv-1', 'scope-srv-1');
    await insertServer('srv-2', 'scope-srv-2');
    scopedToken = await sessionForScope({ allowedServers: ['srv-1'] }, 'scoped');
    wildcardToken = await sessionForScope({ allowedServers: ['*'] }, 'wildcard');
    unscopedToken = await sessionForScope({}, 'unscoped');
  });

  beforeEach(async () => {
    app = new Hono();
    app.route('/api/sa4e-215', createSa4e215Route());
    await seedServers();
  });

  const headers = (token: string): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  const get = (token: string, id: string) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}`, { headers: headers(token) });

  const list = (token: string) =>
    app.request(`/api/sa4e-215/mcp/servers?projectId=${PROJECT}`, { headers: headers(token) });

  const put = (token: string, id: string, body: unknown) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}`, {
      method: 'PUT',
      headers: headers(token),
      body: JSON.stringify(body),
    });

  const del = (token: string, id: string) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}`, { method: 'DELETE', headers: headers(token) });

  const post = (token: string, body: unknown) =>
    app.request('/api/sa4e-215/mcp/servers', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify(body),
    });

  it('rejects a GET of a server outside the scope with 403', async () => {
    const res = await get(scopedToken, 'srv-2');
    expect(res.status).toBe(403);
  });

  it('still allows a GET of a server inside the scope', async () => {
    const res = await get(scopedToken, 'srv-1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { serverId: string } };
    expect(body.data.serverId).toBe('srv-1');
  });

  it('rejects an UPDATE of a server outside the scope and keeps the row unchanged', async () => {
    const res = await put(scopedToken, 'srv-2', { disabled: true });
    expect(res.status).toBe(403);
    const row = await getDbAdapter().getAsync<{ disabled: number }>(
      'SELECT disabled FROM mcp_servers WHERE server_id = ?', ['srv-2'],
    );
    expect(row?.disabled).toBe(0);
  });

  it('rejects a DELETE of a server outside the scope and keeps the row', async () => {
    const res = await del(scopedToken, 'srv-2');
    expect(res.status).toBe(403);
    const row = await getDbAdapter().getAsync<{ server_id: string }>(
      'SELECT server_id FROM mcp_servers WHERE server_id = ?', ['srv-2'],
    );
    expect(row?.server_id).toBe('srv-2');
  });

  it('filters the LIST to the servers inside the scope', async () => {
    const res = await list(scopedToken);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ serverId: string }> };
    expect(body.data.map((server) => server.serverId)).toEqual(['srv-1']);
  });

  it('rejects a CREATE from a server-scoped role with 403', async () => {
    const res = await post(scopedToken, {
      projectId: PROJECT,
      name: 'scope-created',
      transportType: 'stdio',
      command: 'npx',
      args: ['-y', 'server-filesystem'],
    });
    expect(res.status).toBe(403);
    const row = await getDbAdapter().getAsync<{ server_id: string }>(
      'SELECT server_id FROM mcp_servers WHERE name = ?', ['scope-created'],
    );
    expect(row).toBeFalsy();
  });

  it('does not restrict a role whose scope is the wildcard', async () => {
    expect((await get(wildcardToken, 'srv-2')).status).toBe(200);
  });

  it('does not restrict a role without an allowedServers scope', async () => {
    expect((await get(unscopedToken, 'srv-2')).status).toBe(200);
  });
});
