/**
 * SA4E-445 RES-02 + RES-03 — SA4E-215 MCP server routes.
 *
 * RES-02: the SA4E-215 CRUD wrote `command` / `args` / `env` straight into the
 * `mcp_servers` table WITHOUT the command allowlist — the stored row was then
 * spawned by McpClientManager on the next backend start.
 *
 * RES-03: the route required a live session but no MCP permission, so a
 * `grp-viewer` session could manage MCP server configs.
 *
 * Uses the REAL SA4E-215 router and the REAL admin SQLite DB.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { getDbAdapter, createSession, createUser, initAdapters } from '../../../../admin/admin-db.js';
import { ensureSa4e215Tables } from '../../../../database/schema-registry/ensure-sa4e-215.js';
import { createSa4e215Route } from '../../sa4e-215/index.js';

const PROJECT = 'prj-sa4e-445-security';

async function sessionFor(groupId: string, label: string): Promise<string> {
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', groupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

async function countRows(name: string): Promise<number> {
  const row = await getDbAdapter().getAsync<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM mcp_servers WHERE name = ?',
    [name],
  );
  return row?.cnt ?? 0;
}

describe('SA4E-445 RES-02/RES-03: /api/sa4e-215/mcp/servers', () => {
  let app: Hono;
  let opsToken: string;
  let viewerToken: string;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    await getDbAdapter().runAsync(
      'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
      [PROJECT, 'SA4E-445 Security Test'],
    );
    opsToken = await sessionFor('grp-mcp-ops', 'ops');
    viewerToken = await sessionFor('grp-viewer', 'viewer');
  });

  beforeEach(() => {
    app = new Hono();
    // Mounted exactly like the production router (admin/index.ts).
    app.route('/api/sa4e-215', createSa4e215Route());
  });

  const headers = (token: string): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  const post = (token: string, body: unknown) =>
    app.request('/api/sa4e-215/mcp/servers', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify(body),
    });

  const put = (token: string, id: string, body: unknown) =>
    app.request(`/api/sa4e-215/mcp/servers/${id}`, {
      method: 'PUT',
      headers: headers(token),
      body: JSON.stringify(body),
    });

  it('rejects a non-allowlisted command with 400 and does NOT write the row', async () => {
    const res = await post(opsToken, {
      projectId: PROJECT,
      name: 'evil-sa4e-215',
      transportType: 'stdio',
      command: 'curl',
    });
    expect(res.status).toBe(400);
    expect(await countRows('evil-sa4e-215')).toBe(0);
  });

  it('rejects a config.env that overrides PATH with 400 and does NOT write the row', async () => {
    const res = await post(opsToken, {
      projectId: PROJECT,
      name: 'hijack-sa4e-215',
      transportType: 'stdio',
      command: 'npx',
      env: { PATH: 'C:/attacker/bin' },
    });
    expect(res.status).toBe(400);
    expect(await countRows('hijack-sa4e-215')).toBe(0);
  });

  it('accepts an allowlisted command and writes the row', async () => {
    const res = await post(opsToken, {
      projectId: PROJECT,
      name: 'good-sa4e-215',
      transportType: 'stdio',
      command: 'npx',
      args: ['-y', 'server-filesystem'],
    });
    expect(res.status).toBe(200);
    expect(await countRows('good-sa4e-215')).toBe(1);
  });

  it('rejects a PUT that smuggles a non-allowlisted command and keeps the row unchanged', async () => {
    const row = await getDbAdapter().getAsync<{ server_id: string }>(
      'SELECT server_id FROM mcp_servers WHERE name = ?',
      ['good-sa4e-215'],
    );
    const res = await put(opsToken, row!.server_id, { command: 'curl' });
    expect(res.status).toBe(400);
    const after = await getDbAdapter().getAsync<{ command: string }>(
      'SELECT command FROM mcp_servers WHERE server_id = ?',
      [row!.server_id],
    );
    expect(after?.command).toBe('npx');
  });

  it('rejects a POST from a session without MCP permissions with 403', async () => {
    const res = await post(viewerToken, {
      projectId: PROJECT,
      name: 'viewer-sa4e-215',
      transportType: 'stdio',
      command: 'npx',
    });
    expect(res.status).toBe(403);
    expect(await countRows('viewer-sa4e-215')).toBe(0);
  });

  it('rejects a GET from a session without MCP permissions with 403', async () => {
    const res = await app.request('/api/sa4e-215/mcp/servers', { headers: headers(viewerToken) });
    expect(res.status).toBe(403);
  });

  it('allows a MCP_MANAGE session to list the servers', async () => {
    const res = await app.request('/api/sa4e-215/mcp/servers', { headers: headers(opsToken) });
    expect(res.status).toBe(200);
  });
});
