/**
 * The quarantine HTTP routes — SA4E-460 / C2 (FSD §3.6.8).
 *
 *   GET  /api/v1/kb/quarantine                       — the open holds of the project
 *   POST /api/v1/kb/quarantine/:quarantineId/review  — promote or dismiss
 *   POST /api/v1/kb/quarantine/review                — promote or dismiss (body id)
 *
 * The review requires the `KB_PROMOTE` permission and fails closed without it.
 * A promotion NEVER inserts a chunk directly — it closes the hold so the
 * governed pipeline can re-run from the masking step.
 */
import { Hono, type Context } from 'hono';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { jwtAuth } from '../../../../server/middleware/jwt-auth.js';
import { QuarantineService } from '../../security/QuarantineService.js';
import { resolveAuditActor } from '../../security/governed-audit.js';
import { buildChunkSchemaVerdict } from './kb-chunk-stats.js';
import { boundedNumber, hasKbPromote, resolveProjectScope, type KbChunkEnv } from './kb-route-scope.js';
import {
  mapQuarantineRow, readJsonBody, readResolution, readState, resolveQuarantineId,
  type ReviewBody,
} from './kb-route-payload.js';

/** Create the quarantine routes. */
export function createKbQuarantineRoutes(db: DatabaseAdapter, logger: Logger): Hono<KbChunkEnv> {
  const api = new Hono<KbChunkEnv>();
  api.use('*', jwtAuth);

  api.get('/kb/quarantine', async (c) => {
    const scope = resolveProjectScope(c, c.req.query('project_id'));
    if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
    const state = readState(c.req.query('state'));
    if (state === false) return invalidState(c);
    return listHolds(c, db, logger, scope.projectId, state ?? undefined);
  });

  api.post('/kb/quarantine/:quarantineId/review', (c) => reviewHold(c, db, logger, c.req.param('quarantineId')));
  api.post('/kb/quarantine/review', (c) => reviewHold(c, db, logger, undefined));

  return api;
}

/** The open holds of one project. */
async function listHolds(
  c: Context<KbChunkEnv>, db: DatabaseAdapter, logger: Logger,
  projectId: string, state?: 'quarantined' | 'blocked',
): Promise<Response> {
  try {
    const limit = boundedNumber(c.req.query('limit'), 50, 500);
    const rows = await new QuarantineService(db).listOpen(projectId, limit, state);
    const mapped = rows.map((row) => mapQuarantineRow(row as Record<string, unknown>));
    return c.json({ data: { rows: mapped, count: mapped.length }, error: null });
  } catch (err: any) {
    logger.error({ err }, '[KbQuarantine] list failed');
    return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'The quarantine rows could not be read.' } }, 500);
  }
}

/** The review of one hold — the permission gate, the checks and the transition. */
async function reviewHold(
  c: Context<KbChunkEnv>, db: DatabaseAdapter, logger: Logger, pathId: string | undefined,
): Promise<Response> {
  const scope = resolveProjectScope(c);
  if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
  const body = await readJsonBody(c);
  const quarantineId = resolveQuarantineId(pathId, body);
  if (quarantineId === null) return notFound(c);
  const resolution = readResolution(body.resolution);
  if (!resolution) return invalidResolution(c);
  if (!await hasKbPromote(scope.userId)) return forbidden(c);
  return applyReview(c, db, logger, scope, quarantineId, resolution, body);
}

/** The checks + the transition of one review. */
async function applyReview(
  c: Context<KbChunkEnv>, db: DatabaseAdapter, logger: Logger,
  scope: { projectId: string; userId: string }, quarantineId: number,
  resolution: 'promoted' | 'dismissed', body: ReviewBody,
): Promise<Response> {
  const service = new QuarantineService(db);
  const target = await service.findById(quarantineId);
  if (!target || target.project_id !== scope.projectId) return notFound(c);
  if (target.resolution) return alreadyReviewed(c);
  if (resolution === 'promoted' && (await buildChunkSchemaVerdict(db)).verdict !== 'PASS') {
    return schemaMismatch(c);
  }
  try {
    const actor = resolveAuditActor({ args: body as Record<string, unknown>, sessionUserId: scope.userId });
    await service.review(quarantineId, resolution, actor);
    const reviewed = await service.findById(quarantineId);
    return c.json({ data: reviewed ? mapQuarantineRow(reviewed as unknown as Record<string, unknown>) : null, error: null });
  } catch (err: any) {
    logger.error({ err }, '[KbQuarantine] review failed');
    return c.json({ data: null, error: { code: 'KB_AUDIT_WRITE_FAILED', message: 'The review audit row could not be written.' } }, 500);
  }
}

/** The invalid state filter. */
function invalidState(c: Context<KbChunkEnv>): Response {
  return c.json({ data: null, error: { code: 'KB_QUARANTINE_INVALID_STATE', message: 'The state must be quarantined or blocked.' } }, 400);
}

/** The unsupported resolution. */
function invalidResolution(c: Context<KbChunkEnv>): Response {
  return c.json({ data: null, error: { code: 'KB_QUARANTINE_INVALID_RESOLUTION', message: 'The resolution must be promoted or dismissed.' } }, 400);
}

/** The missing (or cross-project) quarantine record. */
function notFound(c: Context<KbChunkEnv>): Response {
  return c.json({ data: null, error: { code: 'KB_QUARANTINE_NOT_FOUND', message: 'No such quarantine record.' } }, 404);
}

/** The already reviewed record. */
function alreadyReviewed(c: Context<KbChunkEnv>): Response {
  return c.json({ data: null, error: { code: 'KB_QUARANTINE_ALREADY_REVIEWED', message: 'The record already carries a resolution.' } }, 409);
}

/** The missing `KB_PROMOTE` permission. */
function forbidden(c: Context<KbChunkEnv>): Response {
  return c.json({ data: null, error: { code: 'KB_FORBIDDEN', message: 'The KB_PROMOTE permission is required.' } }, 403);
}

/** The chunk schema is not ready for a promotion. */
function schemaMismatch(c: Context<KbChunkEnv>): Response {
  return c.json({ data: null, error: { code: 'KB_CHUNK_SCHEMA_MISMATCH', message: 'The chunk schema is not ready.' } }, 409);
}
