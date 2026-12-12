/**
 * mcp-server-scope — the shared `roleData.allowedServers` scope helpers.
 * SA4E-445 NEW-02(b).
 *
 * The platform already models a per-role server scope in `group_permissions.
 * role_data.allowedServers`. The admin CRUD enforced it, but the SA4E-215
 * handlers and the file-based `/api/mcp-servers/*` group never read it — a role
 * that the operator restricted to a subset of servers could still manage
 * EVERY server through those two surfaces.
 *
 * The helper lives here so BOTH surfaces share ONE implementation. The admin
 * CRUD re-exports `rejectDisallowedServer` from this module, so its existing
 * call sites and its behaviour are unchanged.
 *
 * Scope semantics (identical to the original admin helper):
 * - `allowedServers` absent       -> unrestricted
 * - `allowedServers` contains '*' -> unrestricted
 * - otherwise the target server id must be in the list -> otherwise 403
 *
 * SCOPE KEY. The scope is compared against the identifier the route addresses
 * the server by:
 * - the file-based `/api/mcp-servers/:name` group compares the server NAME
 *   (the `mcpServers` key of orchestration.json). The admin LIST route also
 *   filters on the server NAME (`row.name`), so the name is the platform-wide
 *   scope key for a configuration server.
 * - the SA4E-215 `/api/sa4e-215/mcp/servers/:id` group compares the DB
 *   `server_id`, because that is the identifier its `:id` param carries.
 */

import type { Context } from 'hono';

/** The Hono context key under which the granted role_data is stored. */
export const MCP_ROLE_DATA_KEY = 'mcpRoleData';

/** The role_data key that carries the server scope. */
export const ALLOWED_SERVERS_KEY = 'allowedServers';

/** The wildcard that lifts the server scope. */
export const ALLOWED_SERVERS_WILDCARD = '*';

/**
 * Read the allowedServers scope out of a role_data blob.
 * @returns the scope list, or null when the role is unrestricted
 */
export function readAllowedServers(roleData: unknown): string[] | null {
  const allowed = (roleData as { allowedServers?: unknown } | null | undefined)?.allowedServers;
  if (!Array.isArray(allowed)) return null;
  const list = allowed.filter((entry): entry is string => typeof entry === 'string');
  if (list.includes(ALLOWED_SERVERS_WILDCARD)) return null;
  return list;
}

/** True when the target server is inside the role's scope. */
export function isServerAllowed(roleData: unknown, serverId: string): boolean {
  const allowed = readAllowedServers(roleData);
  if (allowed === null) return true;
  return allowed.includes(serverId);
}

/** 403 Response for a server that is outside the role's scope (null when allowed). */
export function rejectDisallowedServer(c: Context | any, roleData: any, serverId: string): Response | null {
  if (isServerAllowed(roleData, serverId)) return null;
  return c.json({ error: 'Forbidden: server not in allowedServers' }, 403);
}

/**
 * True when the role is scoped to a subset of servers.
 * An EMPTY list is a scope too: it grants access to no server at all.
 */
export function isScopedRole(roleData: unknown): boolean {
  return readAllowedServers(roleData) !== null;
}

/**
 * 403 Response for a CREATE attempt by a server-scoped role (null when allowed).
 *
 * A scoped role may not create a new server: the new server would be outside
 * the role's own scope, so it could neither be managed nor listed afterwards.
 * An empty scope is refused as well — such a role may manage NO server.
 */
export function rejectScopedCreate(c: Context | any, roleData: any): Response | null {
  if (!isScopedRole(roleData)) return null;
  return c.json({ error: 'Forbidden: a server-scoped role may not create MCP servers' }, 403);
}

/** Keep only the servers that are inside the role's scope. */
export function filterAllowedServers<T>(items: T[], roleData: unknown, serverId: (item: T) => string): T[] {
  const allowed = readAllowedServers(roleData);
  if (allowed === null) return items;
  return items.filter((item) => allowed.includes(serverId(item)));
}

/**
 * Read the role_data that the permission guard stored on the request context.
 *
 * The guard is the FAIL-CLOSED point: a failed permission / role_data lookup
 * yields HTTP 403 there, so a handler that reaches this point always has a
 * resolved role_data. A missing entry means "no scope" (unrestricted), which
 * is the same semantics the admin helper has always had.
 */
export function getMcpRoleData(c: Context | any): Record<string, unknown> {
  const roleData = typeof c?.get === 'function' ? c.get(MCP_ROLE_DATA_KEY) : undefined;
  return (roleData ?? {}) as Record<string, unknown>;
}
