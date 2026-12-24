/**
 * The actor-attributed audit HTTP route — SA4E-460 / C2 (FSD §3.6.10).
 *
 *   GET /api/v1/kb/audit — the project-scoped actor audit
 *
 * The route is PROJECT-SCOPED by construction: the project predicate is
 * ALWAYS the authenticated project and a conflicting `project_id` parameter is
 * refused — no cross-project row can leak through the audit surface.
 *
 * The `details` column is written by the `GovernedAuditWriter`, which keeps
 * counts, flags and reason codes only — a raw content never reaches it.
 */
import { Hono, type Context } from 'hono';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { jwtAuth } from '../../../../server/middleware/jwt-auth.js';
import { boundedNumber, resolveProjectScope, type KbChunkEnv } from './kb-route-scope.js';

/** One audit row as the route serves it. */
interface AuditRow {
  operation: string;
  entry_id: number | null;
  project_id: string | null;
  actor: string | null;
  actor_source: string | null;
  session_id: string | null;
  details: string | null;
  created_at: string | null;
}

/** The filters of the audit query. */
interface AuditFilters {
  operation?: string;
  actor?: string;
  entryId?: number;
  since?: string;
}

/** Create the audit route. */
export function createKbAuditRoutes(db: DatabaseAdapter, logger: Logger): Hono<KbChunkEnv> {
  const api = new Hono<KbChunkEnv>();
  api.use('*', jwtAuth);

  api.get('/kb/audit', async (c) => {
    const scope = resolveProjectScope(c, c.req.query('project_id'));
    if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
    try {
      const limit = boundedNumber(c.req.query('limit'), 100, 1000);
      const rows = await readAuditRows(db, scope.projectId, readFilters(c), limit);
      return c.json({ data: { rows, count: rows.length }, error: null });
    } catch (err: any) {
      logger.error({ err }, '[KbAudit] read failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'The audit rows could not be read.' } }, 500);
    }
  });

  return api;
}

/** The filters of the request — every value is BOUND, never concatenated. */
function readFilters(c: Context<KbChunkEnv>): AuditFilters {
  const entryId = Number(c.req.query('entry_id'));
  return {
    operation: c.req.query('operation') || undefined,
    actor: c.req.query('actor') || undefined,
    entryId: Number.isFinite(entryId) && entryId > 0 ? Math.floor(entryId) : undefined,
    since: c.req.query('since') || undefined,
  };
}

/** The project-scoped audit rows. */
async function readAuditRows(
  db: DatabaseAdapter, projectId: string, filters: AuditFilters, limit: number,
): Promise<AuditRow[]> {
  if (!await hasAttributionColumns(db)) {
    throw new Error('the memory_audit table carries no project attribution — the scope cannot be built');
  }
  const { sql, params } = buildAuditQuery(filters, projectId, limit);
  return db.allAsync<AuditRow>(sql, params);
}

/** The parameterized audit query — the project predicate is always present. */
function buildAuditQuery(
  filters: AuditFilters, projectId: string, limit: number,
): { sql: string; params: unknown[] } {
  const clauses = ['project_id = ?'];
  const params: unknown[] = [projectId];
  if (filters.operation) { clauses.push('operation = ?'); params.push(filters.operation); }
  if (filters.actor) { clauses.push('actor = ?'); params.push(filters.actor); }
  if (filters.entryId !== undefined) { clauses.push('entry_id = ?'); params.push(filters.entryId); }
  if (filters.since) { clauses.push('created_at >= ?'); params.push(filters.since); }
  params.push(limit);
  const sql = `SELECT operation, entry_id, project_id, actor, actor_source, session_id, details, created_at
    FROM memory_audit WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`;
  return { sql, params };
}

/** Does the live `memory_audit` carry the B-22 attribution columns? */
async function hasAttributionColumns(db: DatabaseAdapter): Promise<boolean> {
  const sql = db.getEngine() === 'postgresql'
    ? `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'memory_audit'
          AND column_name IN ('project_id', 'actor', 'actor_source')`
    : `SELECT name AS column_name FROM pragma_table_info('memory_audit')
        WHERE name IN ('project_id', 'actor', 'actor_source')`;
  const rows = await db.allAsync<{ column_name: string }>(sql); // a probe failure is a real error — it propagates
  return rows.length >= 3;
}
