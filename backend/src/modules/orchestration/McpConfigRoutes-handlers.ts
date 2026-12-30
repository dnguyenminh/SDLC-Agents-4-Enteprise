/**
 * McpConfigRoutes-handlers — named route handlers for the MCP server config
 * REST API, extracted from McpConfigRoutes (SA4E-445 line-count gate,
 * <= 200 lines/file and <= 20 lines/function).
 *
 * Behaviour is unchanged: the same status codes, the same ConfigError → HTTP
 * mapping and the same response bodies are produced — only the location moved.
 */

import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Logger } from 'pino';
import { ConfigError } from './McpConfigService.js';
import type { McpConfigService, ServerConfig } from './McpConfigService.js';
import type { McpClientManager } from './McpClientManager.js';
import { redactMcpServerConfig, redactMcpUrl } from './McpEnvRedaction.js';
import { preserveRedactedMcpSecrets } from './McpSecretPreserve.js';
import { filterScopedServers, rejectOutOfScope, rejectScopedCreateRequest } from './McpConfigRoutes-scope.js';

/** Dependencies shared by every route handler. */
export interface McpConfigRouteDeps {
  /** CRUD access to the persisted child server configs. */
  configService: McpConfigService;
  /** Live child server connections (connect / disconnect / status / tool count). */
  clientManager: McpClientManager;
  /** Optional logger for non-fatal connect failures. */
  logger?: Logger;
}

/** GET /api/mcp-servers — list every configured child server with its live status. */
export function listServers(c: Context, deps: McpConfigRouteDeps): Response {
  const { configService, clientManager } = deps;
  const servers = configService.listServers();
  // NEW-01: the list read model never carried the env map — the keys are not
  // part of this projection at all, so there is nothing to mask here.
  // NEW-02(b): a server-scoped role only sees the servers inside its scope.
  const scoped = filterScopedServers(servers, c);
  const withStatus = scoped.map((srv) => ({
    name: srv.name,
    // NEW-09: the URL userinfo password is masked on the LIST projection too.
    url: redactMcpUrl(srv.url),
    command: srv.command,
    type: srv.type || srv.transportType,
    disabled: srv.disabled ?? false,
    status: clientManager.isServerConnected(srv.name!) ? 'connected' : 'disconnected',
    tools: clientManager.getServerToolCount(srv.name!),
  }));
  return c.json({ servers: withStatus });
}

/** GET /api/mcp-servers/:name — one configured child server with its live status. */
export function getServer(c: Context, deps: McpConfigRouteDeps): Response {
  const { configService, clientManager } = deps;
  const name = c.req.param('name') as string;
  // NEW-02(b): the scope is checked BEFORE the lookup so an out-of-scope name
  // never discloses whether the server exists.
  const denial = rejectOutOfScope(c, name);
  if (denial) return denial;
  const server = configService.getServer(name);
  if (!server) return c.json({ error: `Server "${name}" not found` }, 404);
  // NEW-01: the env map holds the child server's credentials — the read model
  // masks every value (the keys are preserved). The REAL values stay in the
  // persisted config and are still forwarded to the child process.
  // NEW-09: the URL userinfo password, the credential-bearing args and the
  // credential-bearing headers are masked as well.
  return c.json({
    ...redactMcpServerConfig(server),
    status: clientManager.isServerConnected(name) ? 'connected' : 'disconnected',
    tools: clientManager.getServerToolCount(name),
  });
}

/** POST /api/mcp-servers — create a config and try to connect the child server. */
export async function createServer(c: Context, deps: McpConfigRouteDeps): Promise<Response> {
  const { configService, clientManager, logger } = deps;
  // NEW-02(b): a server-scoped role may not create a server — it could not
  // manage nor list the new server afterwards.
  const scoped = rejectScopedCreateRequest(c);
  if (scoped) return scoped;
  const body = await c.req.json();
  const { name, ...config } = body;
  if (!name) return c.json({ error: 'name is required' }, 400);

  try {
    await configService.addServerAsync(name, config);
  } catch (e) {
    if (e instanceof ConfigError) return configErrorWithDetails(c, e);
    throw e;
  }

  const { status, tools } = await connectAfterAdd(clientManager, logger, name, config);
  return c.json({ name, status, tools, transport: config.type }, 201);
}

/** PUT /api/mcp-servers/:name — update a config and reconnect the child server. */
export async function updateServer(c: Context, deps: McpConfigRouteDeps): Promise<Response> {
  const { configService, clientManager, logger } = deps;
  const name = c.req.param('name') as string;
  const denial = rejectOutOfScope(c, name);
  if (denial) return denial;
  const rawConfig = await c.req.json();
  const existing = configService.getServer(name);
  const config = existing ? preserveRedactedMcpSecrets(rawConfig, existing) : rawConfig;

  try {
    await configService.updateServerAsync(name, config);
  } catch (e) {
    if (e instanceof ConfigError) return configErrorWithDetails(c, e);
    throw e;
  }

  const { status, tools } = await reconnectAfterUpdate(configService, clientManager, logger, name);
  return c.json({ name, status, tools });
}

/** DELETE /api/mcp-servers/:name — remove a config and disconnect the child server. */
export async function deleteServer(c: Context, deps: McpConfigRouteDeps): Promise<Response> {
  const { configService, clientManager, logger } = deps;
  const name = c.req.param('name') as string;
  const denial = rejectOutOfScope(c, name);
  if (denial) return denial;
  const toolsBefore = clientManager.getServerToolCount(name);

  try {
    configService.removeServer(name);
  } catch (e) {
    if (e instanceof ConfigError) return configErrorWithoutDetails(c, e);
    throw e;
  }

  try { await clientManager.disconnectServer(name); } catch (err) { logger?.debug({ err }, '[McpConfigRoutes] Disconnect during removal failed (non-fatal)'); }
  return c.json({ removed: name, tools_removed: toolsBefore });
}

/** POST /api/mcp-servers/:name/reconnect — disconnect and re-connect the child server. */
export async function reconnectServer(c: Context, deps: McpConfigRouteDeps): Promise<Response> {
  const { configService, clientManager } = deps;
  const name = c.req.param('name') as string;
  const denial = rejectOutOfScope(c, name);
  if (denial) return denial;
  const server = configService.getServer(name);
  if (!server) return c.json({ error: `Server "${name}" not found` }, 404);

  try {
    await clientManager.disconnectServer(name);
    await clientManager.connectServer(name, server);
    return c.json({ name, status: 'connected', tools: clientManager.getServerToolCount(name) });
  } catch (err: any) {
    return c.json({ name, status: 'failed', error: err.message });
  }
}

/** Map a ConfigError to its HTTP response, including the validation details. */
function configErrorWithDetails(c: Context, error: ConfigError): Response {
  return c.json({ error: error.message, details: error.validationErrors }, error.statusCode as ContentfulStatusCode);
}

/** Map a ConfigError to its HTTP response (message only, no validation details). */
function configErrorWithoutDetails(c: Context, error: ConfigError): Response {
  return c.json({ error: error.message }, error.statusCode as ContentfulStatusCode);
}

/** Connect the child server after a successful create; a failed spawn is non-fatal. */
async function connectAfterAdd(
  clientManager: McpClientManager,
  logger: Logger | undefined,
  name: string,
  config: ServerConfig,
): Promise<{ status: string; tools: number }> {
  if (config.disabled) return { status: 'disconnected', tools: 0 };
  try {
    await clientManager.connectServer(name, config);
    return { status: 'connected', tools: clientManager.getServerToolCount(name) };
  } catch (err) {
    logger?.warn({ name, err }, 'Connect failed after add');
    return { status: 'disconnected', tools: 0 };
  }
}

/** Disconnect and re-connect the child server after a successful update. */
async function reconnectAfterUpdate(
  configService: McpConfigService,
  clientManager: McpClientManager,
  logger: Logger | undefined,
  name: string,
): Promise<{ status: string; tools: number }> {
  try {
    await clientManager.disconnectServer(name);
    const full = configService.getServer(name);
    if (!full || full.disabled) return { status: 'disconnected', tools: 0 };
    await clientManager.connectServer(name, full);
    return { status: 'connected', tools: clientManager.getServerToolCount(name) };
  } catch (err) {
    logger?.warn({ name, err }, 'Reconnect failed after update');
    return { status: 'disconnected', tools: 0 };
  }
}
