/**
 * mcp-project-scope — the project dimension of the SA4E-215 MCP-server routes.
 * SA4E-445 NEW-02(a) + NEW-10 (the unscoped by-id gap).
 *
 * INVESTIGATION RESULT — this codebase has NO user -> project mapping:
 * - `users` (admin/db/schema-ddl.ts) has no project column;
 * - `sessions` (admin/db/schema-ddl.ts) has no project column;
 * - `group_permissions.role_data` is a free-form JSON blob and no seeded
 *   group carries a project scope;
 * - `project_registry` maps a project_id to a workspace path (plus a creator
 *   stamp) — it is a registry of KNOWN WORKSPACES, not a user tenancy map;
 * - the SA4E-41 tenant scope (engine/query/code-intel-isolation.ts) derives
 *   the project from the REQUEST (X-Project-Id header / JWT `pid` claim), not
 *   from the authenticated DB user.
 *
 * CONSEQUENCE: the project dimension can only be SCOPE-CONSISTENCY, it is NOT
 * a tenancy boundary, and inventing a tenancy model here would be wrong. The
 * rules implemented by this module:
 * - EVERY query of this route group carries a `project_id` predicate. The
 *   scope is the DECLARED project scope when the request declares one
 *   (`?projectId=` / `X-Project-Id`), and the platform DEFAULT project
 *   otherwise (NEW-10 — the remediation the security report prescribes:
 *   "the residual gap … must be closed by falling back to the default project
 *   when no scope is declared"). A row of another project is therefore NEVER
 *   matched: GET / PUT / DELETE answer 404 and the row is neither modified
 *   nor deleted;
 * - the LIST endpoint follows the very same rule, so it never returns the
 *   servers of more than one project.
 *
 * The HARD boundary on these routes is the per-role `allowedServers` scope
 * (see ./mcp-server-scope.ts), which the platform DOES model. The two
 * dimensions COMPOSE: a request must pass the role scope AND the project
 * scope.
 */

import type { Context } from 'hono';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/** The header that carries the platform tenant identity. */
export const PROJECT_ID_HEADER = 'X-Project-Id';

/**
 * The project scope DECLARED by the request (query parameter, then header).
 * @returns the declared scope, or an empty string when none was declared
 */
export function resolveRequestProjectScope(c: Context | any): string {
  const query = typeof c?.req?.query === 'function' ? c.req.query('projectId') : undefined;
  if (typeof query === 'string' && query.trim()) return query.trim();
  const header = typeof c?.req?.header === 'function' ? c.req.header(PROJECT_ID_HEADER) : undefined;
  if (typeof header === 'string' && header.trim()) return header.trim();
  return '';
}

/** The platform default project (the first registered project). */
export async function resolveDefaultProjectId(adapter: DatabaseAdapter): Promise<string> {
  const row = await adapter.getAsync<{ project_id: string }>(
    'SELECT project_id FROM project_registry LIMIT 1',
  );
  return row?.project_id || 'default';
}

/**
 * The project scope a query of this route group is confined to (NEW-10).
 * The DECLARED scope wins; without a declared scope the platform default
 * project is used, so every query ALWAYS carries a `project_id` predicate.
 * @param c the request context
 * @param adapter the database adapter (used to resolve the default project)
 */
export async function resolveScopedProjectId(c: Context | any, adapter: DatabaseAdapter): Promise<string> {
  const declared = resolveRequestProjectScope(c);
  if (declared) return declared;
  return resolveDefaultProjectId(adapter);
}

/**
 * The SQL fragment + parameters that confine a query to a project scope.
 * An EMPTY scope is FAIL-CLOSED (`1=0` matches no row) — it must never widen
 * a query to every project.
 * @param scope the resolved project scope
 */
export function projectScopeClause(scope: string): { clause: string; params: unknown[] } {
  if (!scope) return { clause: ' AND 1=0', params: [] };
  return { clause: ' AND project_id = ?', params: [scope] };
}
