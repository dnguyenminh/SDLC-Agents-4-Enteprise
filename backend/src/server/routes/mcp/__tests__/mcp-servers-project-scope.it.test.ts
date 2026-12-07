/**
 * SA4E-445 NEW-02(a) — the project dimension of the SA4E-215 MCP server routes.
 *
 * INVESTIGATION RESULT: this codebase has NO user -> project mapping (the
 * `users` / `sessions` tables carry no project column, `group_permissions.
 * role_data` is a free-form blob and `project_registry` is a registry of known
 * workspaces, not a tenancy map). The project dimension is therefore SCOPE
 * CONSISTENCY, not a tenancy boundary — see ./mcp-project-scope.ts.
 *
 * The rules under test:
 * - a caller that DECLARES a project scope is confined to it: a by-id query
 *   carries `AND project_id = ?` and a row of another project is NOT matched
 *   (404 — the same status the admin CRUD uses);
 * - the LIST never returns every project: without a `projectId` filter it
 *   falls back to the platform default project.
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

const PROJECT_A = 'prj-sa4e-445-project-a';
const PROJECT_B = 'prj-sa4e-445-project-b';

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
  const group = await createGroup(`grp-sa4e215-project-${label}-${Date.now()}`, [
    { permissionId: 'MCP_ACCESS', roleData: {} },
    { permissionId: 'MCP_MANAGE', roleData: {} },
  ]);
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', group.accessGroupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('SA4E-445 NEW-02(a): /api/sa4e-215/mcp/servers project scope', () => {
  let app: Hono;
  let token: string;
  let defaultProjectId: string;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    for (const project of [PROJECT_A, PROJECT_B]) {
      await getDbAdapter().runAsync(
        'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
        [project, 'SA4E-445 Project Scope Test'],
      );
    }
    const defaultRow = await getDbAdapter().getAsync<{ project_id: string }>(
      'SELECT project_id FROM project_registry LIMIT 1',
    );
    defaultProjectId = defaultRow?.project_id || 'default';
    await insertServer('psrv-a', PROJECT_A, 'project-srv-a');
    await insertServer('psrv-b', PROJECT_B, 'project-srv-b');
    await insertServer('psrv-default', defaultProjectId, 'project-srv-default');
    token = await sessionForOps('ops');
  });

  beforeEach(() => {
    app = new Hono();
    app.route('/api/sa4e-215', createSa4e215Route());
  });

  const headers = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  const get = (id: string, projectId?: string) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}${projectId ? `?projectId=${projectId}` : ''}`, {
      headers: headers(),
    });

  const put = (id: string, projectId: string, body: unknown) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}?projectId=${projectId}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify(body),
    });

  const del = (id: string, projectId: string) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}?projectId=${projectId}`, {
      method: 'DELETE',
      headers: headers(),
    });

  it('returns the server when the declared project scope matches', async () => {
    const res = await get('psrv-a', PROJECT_A);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { projectId: string } };
    expect(body.data.projectId).toBe(PROJECT_A);
  });

  it('does not return a server of another project (404)', async () => {
    const res = await get('psrv-a', PROJECT_B);
    expect(res.status).toBe(404);
  });

  it('does not modify a server of another project (404) and keeps the row unchanged', async () => {
    const res = await put('psrv-a', PROJECT_B, { disabled: true });
    expect(res.status).toBe(404);
    const row = await getDbAdapter().getAsync<{ disabled: number; project_id: string }>(
      'SELECT disabled, project_id FROM mcp_servers WHERE server_id = ?', ['psrv-a'],
    );
    expect(row?.disabled).toBe(0);
    expect(row?.project_id).toBe(PROJECT_A);
  });

  it('does not delete a server of another project (404) and keeps the row', async () => {
    const res = await del('psrv-a', PROJECT_B);
    expect(res.status).toBe(404);
    const row = await getDbAdapter().getAsync<{ server_id: string }>(
      'SELECT server_id FROM mcp_servers WHERE server_id = ?', ['psrv-a'],
    );
    expect(row?.server_id).toBe('psrv-a');
  });

  it('pins the LIST without a projectId parameter to the platform default project', async () => {
    const res = await app.request('/api/sa4e-215/mcp/servers', { headers: headers() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ serverId: string; projectId: string }> };
    expect(body.data.map((server) => server.serverId)).toContain('psrv-default');
    expect(body.data.map((server) => server.serverId)).not.toContain('psrv-b');
  });

  it('never returns servers of more than one project in a single LIST', async () => {
    const res = await app.request('/api/sa4e-215/mcp/servers', { headers: headers() });
    const body = (await res.json()) as { data: Array<{ projectId: string }> };
    expect(new Set(body.data.map((server) => server.projectId)).size).toBeLessThanOrEqual(1);
  });

  it('returns only the requested project when the scope is declared', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers?projectId=${PROJECT_B}`, {
      headers: headers(),
    });
    const body = (await res.json()) as { data: Array<{ serverId: string }> };
    expect(body.data.map((server) => server.serverId)).toContain('psrv-b');
    expect(body.data.map((server) => server.serverId)).not.toContain('psrv-a');
  });
});
