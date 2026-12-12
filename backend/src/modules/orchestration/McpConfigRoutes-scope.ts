/**
 * McpConfigRoutes-scope — the `allowedServers` scope enforcement for the
 * file-based `/api/mcp-servers/*` group (SA4E-445 NEW-02(b)).
 *
 * The platform models a per-role server scope in `group_permissions.role_data.
 * allowedServers`. The admin CRUD enforced it; this group did not, so a role
 * restricted to a subset of servers could manage EVERY server here.
 *
 * SCOPE KEY: this group addresses a server by its configuration NAME (the
 * `mcpServers` key of orchestration.json) — the route is
 * `/api/mcp-servers/:name`. The admin LIST route also filters on the server
 * NAME (`row.name`), so the name is the platform-wide scope key for a
 * configuration server. The SA4E-215 group compares the DB `server_id`
 * instead, because that is the identifier its `:id` param carries.
 *
 * Semantics are identical to the shared admin helper:
 * absent => unrestricted; '*' => unrestricted; otherwise the target name must
 * be in the list => otherwise 403. A CREATE is refused for a scoped role
 * (the new server would be outside the role's own scope).
 */

import type { Context } from 'hono';
import {
  filterAllowedServers,
  getMcpRoleData,
  rejectDisallowedServer,
  rejectScopedCreate,
} from '../../server/routes/mcp/mcp-server-scope.js';

/** 403 when the target server name is outside the role's scope. */
export function rejectOutOfScope(c: Context, name: string): Response | null {
  return rejectDisallowedServer(c, getMcpRoleData(c), name);
}

/** 403 when a server-scoped role tries to CREATE a server. */
export function rejectScopedCreateRequest(c: Context): Response | null {
  return rejectScopedCreate(c, getMcpRoleData(c));
}

/** Keep only the servers inside the role's scope (the scope key is the NAME). */
export function filterScopedServers<T extends { name?: string }>(items: T[], c: Context): T[] {
  return filterAllowedServers(items, getMcpRoleData(c), (item) => item.name ?? '');
}
