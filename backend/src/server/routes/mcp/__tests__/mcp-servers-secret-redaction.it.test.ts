/**
 * SA4E-445 NEW-09 — the SA4E-215 MCP server routes must not read the OTHER
 * credential carriers back in clear.
 *
 * `config.env` is already masked (NEW-01), but a child MCP server also
 * receives its credentials through the URL userinfo and the command-line
 * arguments. Those carriers were returned VERBATIM by the read APIs.
 *
 * The READ model masks every credential VALUE (`--api-key=***`,
 * `https://user:***@host/mcp`) while the WRITE path still persists the real
 * values and the SPAWN path still forwards them to the child process.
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
import { createTransport } from '../../../../modules/orchestration/health/TransportFactory.js';

const PROJECT = 'prj-sa4e-445-secret-redaction';
const STDIO_NAME = 'secret-stdio-server';
const URL_NAME = 'secret-url-server';
const ARG_SECRET = 'ARGSECRET-value';
const URL_SECRET = 'URLSECRET-value';
const ENV_SECRET = 'ENVSECRET-value';
const SECRET_URL = `http://user:${URL_SECRET}@127.0.0.1:9876/mcp`;

/** Create a user in an MCP group without a server scope and return a session token. */
async function sessionForOps(label: string): Promise<string> {
  const group = await createGroup(`grp-sa4e215-secret-${label}-${Date.now()}`, [
    { permissionId: 'MCP_ACCESS', roleData: {} },
    { permissionId: 'MCP_MANAGE', roleData: {} },
  ]);
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', group.accessGroupId);
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('SA4E-445 NEW-09: /api/sa4e-215/mcp/servers masks every credential carrier', () => {
  let app: Hono;
  let token: string;
  let stdioId: string;
  let urlId: string;

  beforeAll(async () => {
    await initAdapters();
    await ensureSa4e215Tables();
    await getDbAdapter().runAsync(
      'INSERT INTO project_registry (project_id, display_name) VALUES (?, ?) ON CONFLICT DO NOTHING',
      [PROJECT, 'SA4E-445 Secret Redaction Test'],
    );
    token = await sessionForOps('ops');
  });

  beforeEach(async () => {
    app = new Hono();
    app.route('/api/sa4e-215', createSa4e215Route());
    await getDbAdapter().runAsync('DELETE FROM mcp_servers WHERE name IN (?, ?)', [STDIO_NAME, URL_NAME]);
    stdioId = await createServer(STDIO_NAME, {
      transportType: 'stdio', command: 'npx',
      args: ['-y', 'server-filesystem', `--api-key=${ARG_SECRET}`],
      env: { MCP_SERVER_TOKEN: ENV_SECRET },
    });
    urlId = await createServer(URL_NAME, { transportType: 'httpStream', url: SECRET_URL });
  });

  /** Create a server row through the real route and return its server id. */
  async function createServer(name: string, body: Record<string, unknown>): Promise<string> {
    const res = await app.request('/api/sa4e-215/mcp/servers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: PROJECT, name, ...body }),
    });
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { data: { serverId: string } };
    return payload.data.serverId;
  }

  const headers = (): Record<string, string> => ({
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  });

  it('masks the credential args in the by-id response', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers/${stdioId}`, { headers: headers() });
    const body = (await res.json()) as { data: { args: string[] } };
    expect(body.data.args).toEqual(['-y', 'server-filesystem', '--api-key=***']);
    expect(JSON.stringify(body)).not.toContain(ARG_SECRET);
  });

  it('masks the credential args in the LIST response', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers?projectId=${PROJECT}`, { headers: headers() });
    const body = (await res.json()) as { data: Array<{ name: string; args: string[] }> };
    const stdio = body.data.find((server) => server.name === STDIO_NAME);
    expect(stdio?.args).toEqual(['-y', 'server-filesystem', '--api-key=***']);
    expect(JSON.stringify(body)).not.toContain(ARG_SECRET);
  });

  it('masks the URL userinfo password in the by-id response', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers/${urlId}`, { headers: headers() });
    const body = (await res.json()) as { data: { url: string } };
    expect(body.data.url).toBe('http://user:***@127.0.0.1:9876/mcp');
    expect(JSON.stringify(body)).not.toContain(URL_SECRET);
  });

  it('never leaks any secret in the LIST response', async () => {
    const res = await app.request(`/api/sa4e-215/mcp/servers?projectId=${PROJECT}`, { headers: headers() });
    const raw = await res.text();
    expect(raw).not.toContain(ARG_SECRET);
    expect(raw).not.toContain(URL_SECRET);
    expect(raw).not.toContain(ENV_SECRET);
  });

  it('keeps the REAL values persisted in the DB columns', async () => {
    const row = await getDbAdapter().getAsync<{ args: string; env: string }>(
      'SELECT args, env FROM mcp_servers WHERE server_id = ?', [stdioId],
    );
    expect(JSON.parse(row!.args)).toContain(`--api-key=${ARG_SECRET}`);
    expect(JSON.parse(row!.env)).toEqual({ MCP_SERVER_TOKEN: ENV_SECRET });
    const urlRow = await getDbAdapter().getAsync<{ url: string }>(
      'SELECT url FROM mcp_servers WHERE server_id = ?', [urlId],
    );
    expect(urlRow!.url).toBe(SECRET_URL);
  });

  it('keeps forwarding the REAL values to the child process (spawn path)', async () => {
    const row = await getDbAdapter().getAsync<{ command: string; args: string; env: string }>(
      'SELECT command, args, env FROM mcp_servers WHERE server_id = ?', [stdioId],
    );
    const transport = createTransport('child', {
      command: row!.command,
      args: JSON.parse(row!.args),
      env: JSON.parse(row!.env),
    }) as unknown as { _serverParams: { args: string[]; env: Record<string, string> } };
    expect(transport._serverParams.args).toContain(`--api-key=${ARG_SECRET}`);
    expect(transport._serverParams.env.MCP_SERVER_TOKEN).toBe(ENV_SECRET);
  });
});
