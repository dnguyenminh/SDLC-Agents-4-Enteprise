/**
 * SA4E-445 NEW-10 — an UNSCOPED by-id request may no longer cross the project
 * boundary.
 *
 * The by-id queries used to carry a `project_id` predicate ONLY when the
 * request DECLARED a project scope. Without a declared scope the predicate
 * was absent, so a GET / PUT / DELETE by id reached a row of ANY project.
 *
 * The remediation the security report prescribes (section E-10) is applied:
 * "the residual gap … must be closed by falling back to the default project
 * when no scope is declared." Every by-id query now ALWAYS carries the
 * predicate — the declared scope, or the platform default project.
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

const PROJECT_A = 'prj-sa4e-445-default-a';
const PROJECT_B = 'prj-sa4e-445-default-b';

/** Insert a persisted MCP server row with an explicit server_id. */
async function insertServer(serverId: string, projectId: string, name: string): Promise<void> {
  const now = new Date().toISOString();
  await getDbAdapter().runAsync(
    `INSERT INTO mcp_servers
       (server_id, project_id, name, transport_type, command, args, disabled, created_at, updated_at)
     VALUES (?, ?, ?, 'stdio', 'npx', '["-y","server-filesystem"]', 0, ?, ?)`,
    [serverId, projectId, name, now, now],
  );
}

/** Create a user in an MCP group without a server scope and return a session token. */
async function sessionForOps(label: string): Promise<string> {
  const group = await createGroup(`grp-sa4e215-default-${label}-${Date.now()}`, [
    { permissionId: 'MCP_ACCESS', roleData: {} },
    { permissionId: 'MCP_MANAGE', roleData: {} },
  ]);
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', group.accessGroupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('SA4E-445 NEW-10: the by-id routes fall back to the default project', () => {
  let app: Hono;
  let token: string;
  let defaultProjectId: string;
  let foreignServerId: string;
  let defaultServerId: string;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    for (const project of [PROJECT_A, PROJECT_B]) {
      await getDbAdapter().runAsync(
        'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
        [project, 'SA4E-445 Default Project Test'],
      );
    }
    const defaultRow = await getDbAdapter().getAsync<{ project_id: string }>(
      'SELECT project_id FROM project_registry LIMIT 1',
    );
    defaultProjectId = defaultRow?.project_id || 'default';
    token = await sessionForOps('ops');
  });

  beforeEach(async () => {
    app = new Hono();
    app.route('/api/sa4e-215', createSa4e215Route());
    await getDbAdapter().runAsync('DELETE FROM mcp_servers WHERE server_id IN (?, ?)', [
      'dp-foreign', 'dp-default',
    ]);
    foreignServerId = 'dp-foreign';
    defaultServerId = 'dp-default';
    await insertServer(foreignServerId, PROJECT_B, 'default-foreign-server');
    await insertServer(defaultServerId, defaultProjectId, 'default-own-server');
  });

  const headers = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  const get = (id: string, projectId?: string) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}${projectId ? `?projectId=${projectId}` : ''}`, {
      headers: headers(),
    });

  const put = (id: string, projectId?: string, body: unknown = { disabled: true }) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}${projectId ? `?projectId=${projectId}` : ''}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify(body),
    });

  const del = (id: string, projectId?: string) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}${projectId ? `?projectId=${projectId}` : ''}`, {
      method: 'DELETE',
      headers: headers(),
    });

  it('does NOT return a foreign-project server without a declared scope (404)', async () => {
    const res = await get(foreignServerId);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('default-foreign-server');
  });

  it('does NOT modify a foreign-project server without a declared scope (404)', async () => {
    const res = await put(foreignServerId);
    expect(res.status).toBe(404);
    const row = await getDbAdapter().getAsync<{ disabled: number; project_id: string }>(
      'SELECT disabled, project_id FROM mcp_servers WHERE server_id = ?', [foreignServerId],
    );
    expect(row?.disabled).toBe(0);
    expect(row?.project_id).toBe(PROJECT_B);
  });

  it('does NOT delete a foreign-project server without a declared scope (404)', async () => {
    const res = await del(foreignServerId);
    expect(res.status).toBe(404);
    const row = await getDbAdapter().getAsync<{ server_id: string }>(
      'SELECT server_id FROM mcp_servers WHERE server_id = ?', [foreignServerId],
    );
    expect(row?.server_id).toBe(foreignServerId);
  });

  it('does NOT return a foreign-project server with the other project declared (404)', async () => {
    expect((await get(foreignServerId, PROJECT_A)).status).toBe(404);
    expect((await put(foreignServerId, PROJECT_A)).status).toBe(404);
    expect((await del(foreignServerId, PROJECT_A)).status).toBe(404);
  });

  it('returns the server of the declared matching scope (200)', async () => {
    const res = await get(foreignServerId, PROJECT_B);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { projectId: string } };
    expect(body.data.projectId).toBe(PROJECT_B);
  });

  it('returns the server of the platform default project without a scope (200)', async () => {
    const res = await get(defaultServerId);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { serverId: string } };
    expect(body.data.serverId).toBe(defaultServerId);
  });

  it('pins the LIST without a projectId parameter to the platform default project', async () => {
    const res = await app.request('/api/sa4e-215/mcp/servers', { headers: headers() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ serverId: string; projectId: string }> };
    expect(body.data.map((server) => server.serverId)).toContain(defaultServerId);
    expect(body.data.map((server) => server.serverId)).not.toContain(foreignServerId);
    expect(new Set(body.data.map((server) => server.projectId)).size).toBeLessThanOrEqual(1);
  });
});
