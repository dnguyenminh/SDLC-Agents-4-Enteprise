/**
 * SA4E-215 — Route integration tests (decisions + mcp-servers endpoints).
 * No live server required — routes are exercised through Hono's app.request().
 * Split from sa4e-215.routes.test.ts to keep each file under the CI
 * line-count gate (<=200 lines). No logic changed — tests only relocated.
 *
 * SA4E-445 RES-02/RES-03: a stdio MCP server must now carry a valid config
 * (allowlisted `command`), and the MCP routes require MCP_ACCESS / MCP_MANAGE
 * — the setup helper promotes the shared test user to `grp-mcp-ops`.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createSession, createUser } from '../../../../admin/admin-db.js';
import { setupSa4e215, PROJECT, PROJECT_2, type Sa4e215Ctx } from './sa4e-215.helpers.js';

let app: Sa4e215Ctx['app'];
let json: Sa4e215Ctx['json'];
let authHeaders: Sa4e215Ctx['authHeaders'];

beforeAll(async () => {
  const ctx = await setupSa4e215();
  app = ctx.app;
  json = ctx.json;
  authHeaders = ctx.authHeaders;
});

describe('DECISIONS', () => {
  it('rejects without token -> ERR_002 (401)', async () => {
    const res = await json('POST', '/decisions', { ruleSetId: 'default', result: 'approved' });
    expect(res.status).toBe(401);
    expect((await res.json() as any).error.code).toBe('ERR_002');
  });

  it('create requires ruleSetId+result -> ERR_001 (400)', async () => {
    const res = await json('POST', '/decisions', { result: 'approved' }, await authHeaders());
    expect(res.status).toBe(400);
    expect((await res.json() as any).error.code).toBe('ERR_001');
  });

  it('create success returns decisionId and echoes input (same input -> same output)', async () => {
    const payload = { ruleSetId: 'default', result: 'approved', inputParams: { risk: 30 }, confidence: 0.7, projectId: PROJECT };
    const res = await json('POST', '/decisions', payload, await authHeaders());
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.data.decisionId).toMatch(/^dec-/);
    expect(body.data.result).toBe('approved');
    expect(body.data.ruleSetId).toBe('default');
    expect(body.data.confidence).toBe(0.7);
    // re-run identical payload -> same mapped output shape, success true
    const res2 = await json('POST', '/decisions', payload, await authHeaders());
    const body2 = (await res2.json()) as any;
    expect(body2.success).toBe(true);
    expect(body2.data.result).toBe('approved');
  });

  it('list filters by projectId', async () => {
    await json('POST', '/decisions', { ruleSetId: 'default', result: 'rejected', projectId: PROJECT }, await authHeaders());
    const res = await json('GET', `/decisions?projectId=${PROJECT}`, undefined, await authHeaders());
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.every((d: any) => d.projectId === PROJECT)).toBe(true);
  });

  it('read one returns the record', async () => {
    const created = await json('POST', '/decisions', { ruleSetId: 'default', result: 'approved', projectId: PROJECT }, await authHeaders());
    const id = (await created.json() as any).data.decisionId;
    const res = await json('GET', `/decisions/${id}`, undefined, await authHeaders());
    expect(res.status).toBe(200);
    expect((await res.json() as any).data.decisionId).toBe(id);
  });

  it('read unknown -> ERR_006 (404)', async () => {
    const res = await json('GET', '/decisions/dec-nonexistent', undefined, await authHeaders());
    expect(res.status).toBe(404);
    expect((await res.json() as any).error.code).toBe('ERR_006');
  });
});

describe('MCP SERVERS', () => {
  it('rejects without token -> ERR_002 (401)', async () => {
    const res = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'x', transportType: 'stdio', command: 'npx' });
    expect(res.status).toBe(401);
    expect((await res.json() as any).error.code).toBe('ERR_002');
  });

  it('create requires projectId/name/transportType -> ERR_001 (400)', async () => {
    const res = await json('POST', '/mcp/servers', { name: 'x', command: 'npx' }, await authHeaders());
    expect(res.status).toBe(400);
    expect((await res.json() as any).error.code).toBe('ERR_001');
  });

  it('create ignores projectId because MCP servers are global (200)', async () => {
    const res = await json('POST', '/mcp/servers', { projectId: 'prj-does-not-exist', name: 'global-x', transportType: 'stdio', command: 'npx' }, await authHeaders());
    expect(res.status).toBe(200);
    expect((await res.json() as any).data.serverId).toMatch(/^mcp-/);
  });

  it('create success returns serverId', async () => {
    const res = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'github', transportType: 'stdio', command: 'npx', args: [], env: {} }, await authHeaders());
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.data.serverId).toMatch(/^mcp-/);
    expect(body.data.transportType).toBe('stdio');
  });

  it('list returns global MCP servers', async () => {
    const res = await json('GET', `/mcp/servers?projectId=${PROJECT}`, undefined, await authHeaders());
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
  });

  it('duplicate name per project -> ERR_001 (400)', async () => {
    await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'dup', transportType: 'stdio', command: 'npx' }, await authHeaders());
    const res = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'dup', transportType: 'stdio', command: 'npx' }, await authHeaders());
    expect(res.status).toBe(400);
    expect((await res.json() as any).error.code).toBe('ERR_001');
  });

  it('same name rejected across projects because MCP servers are global -> ERR_001 (400)', async () => {
    const a = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'shared', transportType: 'stdio', command: 'npx' }, await authHeaders());
    expect(a.status).toBe(200);
    const b = await json('POST', '/mcp/servers', { projectId: PROJECT_2, name: 'shared', transportType: 'stdio', command: 'npx' }, await authHeaders());
    expect(b.status).toBe(400);
    expect((await b.json() as any).error.code).toBe('ERR_001');
  });

  it('update sets disabled', async () => {
    const created = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'toupdate', transportType: 'stdio', command: 'npx' }, await authHeaders());
    const id = (await created.json() as any).data.serverId;
    const res = await json('PUT', `/mcp/servers/${id}`, { disabled: true }, await authHeaders());
    expect(res.status).toBe(200);
    expect((await res.json() as any).data.disabled).toBe(true);
  });

  it('delete is hard delete, then read -> ERR_006 (404)', async () => {
    const created = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'todelete', transportType: 'stdio', command: 'npx' }, await authHeaders());
    const id = (await created.json() as any).data.serverId;
    const del = await json('DELETE', `/mcp/servers/${id}`, undefined, await authHeaders());
    expect(del.status).toBe(200);
    const res = await json('GET', `/mcp/servers/${id}`, undefined, await authHeaders());
    expect(res.status).toBe(404);
    expect((await res.json() as any).error.code).toBe('ERR_006');
  });
});

/** Create a session for a user in a group that holds NO MCP permission. */
async function createViewerSession(label: string): Promise<string> {
  const stamp = `${label}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const user = await createUser(stamp, `${stamp}@test.local`, 'Uat!123456', 'grp-viewer');
  const session = await createSession(user.userId, 'TestDevice', '127.0.0.1');
  return session.token;
}

describe('MCP SERVERS — RES-03 RBAC regression', () => {
  it('a session without MCP permissions -> 403 on GET and on POST', async () => {
    const token = await createViewerSession('viewer');
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const list = await app.request('/mcp/servers', { headers });
    expect(list.status).toBe(403);
    const create = await app.request('/mcp/servers', {
      method: 'POST',
      headers,
      body: JSON.stringify({ projectId: PROJECT, name: 'viewer-denied', transportType: 'stdio', command: 'npx' }),
    });
    expect(create.status).toBe(403);
  });
});

describe('MCP SERVERS — RES-02 config shape regression', () => {
  it('a create whose args have the wrong shape -> ERR_001 (400), never 500', async () => {
    const res = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'bad-args', transportType: 'stdio', command: 'npx', args: {} }, await authHeaders());
    expect(res.status).toBe(400);
    expect((await res.json() as any).error.code).toBe('ERR_001');
  });

  it('a create whose env value is not a string -> ERR_001 (400), never 500', async () => {
    const res = await json('POST', '/mcp/servers', { projectId: PROJECT, name: 'bad-env', transportType: 'stdio', command: 'npx', env: { TOKEN: 123 } }, await authHeaders());
    expect(res.status).toBe(400);
    expect((await res.json() as any).error.code).toBe('ERR_001');
  });
});
