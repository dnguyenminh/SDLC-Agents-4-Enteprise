/**
 * SA4E-445 NEW-01 — the SA4E-215 MCP server routes must not read the per-server
 * `env` map back in clear.
 *
 * `config.env` holds the credentials of a child MCP server. The RES-01
 * deny-list protects the LOADER variables only — the READ paths returned the
 * whole map verbatim, so a read-only `MCP_ACCESS` holder could harvest every
 * MCP credential of the deployment.
 *
 * The READ model masks every value (`{ "MCP_SERVER_TOKEN": "***" }`) while the
 * WRITE path still persists the real values and the SPAWN path still forwards
 * them to the child process (buildChildEnv).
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
import { buildChildEnv } from '../../../../modules/orchestration/health/child-env.js';

const PROJECT = 'prj-sa4e-445-env-redaction';
const SERVER_NAME = 'env-redaction-server';
const SECRET = 'super-secret-mcp-token';

/** Create a user in an MCP group without a server scope and return a session token. */
async function sessionForOps(label: string): Promise<string> {
  const group = await createGroup(`grp-sa4e215-env-${label}-${Date.now()}`, [
    { permissionId: 'MCP_ACCESS', roleData: {} },
    { permissionId: 'MCP_MANAGE', roleData: {} },
  ]);
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', group.accessGroupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('SA4E-445 NEW-01: /api/sa4e-215/mcp/servers masks the env map', () => {
  let app: Hono;
  let token: string;
  let serverId: string;
  let createBody: { data: { env: Record<string, string> } };

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    await getDbAdapter().runAsync(
      'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
      [PROJECT, 'SA4E-445 Env Redaction Test'],
    );
    token = await sessionForOps('ops');
  });

  beforeEach(async () => {
    app = new Hono();
    app.route('/api/sa4e-215', createSa4e215Route());
    await getDbAdapter().runAsync(
      'DELETE FROM mcp_servers WHERE project_id = ? AND name = ?', [PROJECT, SERVER_NAME],
    );
    const created = await app.request('/api/sa4e-215/mcp/servers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: PROJECT,
        name: SERVER_NAME,
        transportType: 'stdio',
        command: 'npx',
        args: ['-y', 'server-filesystem'],
        env: { MCP_SERVER_TOKEN: SECRET },
      }),
    });
    createBody = (await created.json()) as { data: { env: Record<string, string> } };
    serverId = createBody.data.serverId;
  });

  const headers = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  it('masks the env in the CREATE response', () => {
    expect(createBody.data.env).toEqual({ MCP_SERVER_TOKEN: '***' });
    expect(JSON.stringify(createBody)).not.toContain(SECRET);
  });

  it('masks the env in the LIST response', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers?projectId=${PROJECT}`, { headers: headers() });
    const body = (await res.json()) as { data: Array<{ env: Record<string, string> }> };
    expect(body.data).toHaveLength(1);
    expect(body.data[0].env).toEqual({ MCP_SERVER_TOKEN: '***' });
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it('masks the env in the by-id response', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers/${serverId}`, { headers: headers() });
    const body = (await res.json()) as { data: { env: Record<string, string> } };
    expect(body.data.env).toEqual({ MCP_SERVER_TOKEN: '***' });
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it('masks the env in the UPDATE response', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers/${serverId}`, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({ env: { MCP_SERVER_TOKEN: SECRET } }),
    });
    const body = (await res.json()) as { data: { env: Record<string, string> } };
    expect(body.data.env).toEqual({ MCP_SERVER_TOKEN: '***' });
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it('keeps the REAL value persisted in the DB column', async () => {
    const row = await getDbAdapter().getAsync<{ env: string }>(
      'SELECT env FROM mcp_servers WHERE server_id = ?', [serverId],
    );
    expect(JSON.parse(row!.env)).toEqual({ MCP_SERVER_TOKEN: SECRET });
  });

  it('keeps forwarding the REAL value to the child process (buildChildEnv)', async () => {
    const row = await getDbAdapter().getAsync<{ env: string }>(
      'SELECT env FROM mcp_servers WHERE server_id = ?', [serverId],
    );
    const childEnv = buildChildEnv(JSON.parse(row!.env));
    expect(childEnv.MCP_SERVER_TOKEN).toBe(SECRET);
  });
});
