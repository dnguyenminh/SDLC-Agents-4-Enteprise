/**
 * SA4E-411 (12-Factor P0-3) — External event ingress for agent runs.
 *
 * POST /api/agent-runs/:id/events accepts events pushed by external systems
 * (CI failures, PR comments, human answers). The endpoint ALWAYS acknowledges
 * with { accepted: true } and logs — processing is best-effort and never
 * blocks or fails the caller.
 *
 * SA4E-411 review fix: the route previously had NO onEvent handler, so events
 * were acknowledged and DROPPED. It now appends a durable `agent_event` row
 * (ownership-checked against the caller's project) so the SSE replay hub and
 * `loadRunState` can see it. A persistence failure is logged and still
 * acknowledged 202 — the caller must not block on our storage.
 */

import { Hono, type Context } from 'hono';
import pino, { type Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentPersistenceService } from '../agent/agent-persistence.js';
import { AgentStateError } from '../agent/agent-state-guard.js';
import { assertRunOwned, extractProjectId, mapAgentError, projectRequiredResponse } from '../../server/routes/engine-agent-helpers.js';

export interface AgentRunEventDeps {
  logger?: Logger;
  /** Wired by HttpRouteRegistrar — the ONLY path to a durable event. */
  db?: QueryDatabaseAdapter | (() => QueryDatabaseAdapter);
  /** Override for tests. */
  onEvent?: (runId: string, event: Record<string, unknown>, projectId: string) => Promise<void> | void;
}

interface EventContext {
  logger: Logger;
  resolveDb?: () => QueryDatabaseAdapter;
  onEvent?: AgentRunEventDeps['onEvent'];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function eventType(event: Record<string, unknown>): string {
  const type = event.type ?? event.kind ?? event.event;
  return typeof type === 'string' && type.trim() ? type.trim() : 'unknown';
}

async function handleEvent(c: Context, runId: string, ctx: EventContext): Promise<Response> {
  const raw = await c.req.json<unknown>().catch(() => null);
  const event = isPlainObject(raw) ? raw : { raw };
  const projectId = extractProjectId(c);
  if (!projectId) return projectRequiredResponse(c);
  try {
    if (ctx.onEvent) {
      await ctx.onEvent(runId, event, projectId);
    } else if (ctx.resolveDb) {
      // Ownership first: an event for another tenant's run is a 404, not a write.
      await assertRunOwned(ctx.resolveDb(), runId, projectId);
      await new AgentPersistenceService(ctx.resolveDb()).events.append(
        runId, projectId, `EXTERNAL_${eventType(event).toUpperCase()}`, event,
      );
    }
    // No db wired → nothing durable to do; still acknowledge (best-effort contract).
  } catch (err) {
    if (err instanceof AgentStateError) return mapAgentError(c, err, ctx.logger);
    ctx.logger.warn({ err, runId }, '[agent-run-events] best-effort handler failed');
  }
  ctx.logger.info({ runId, type: eventType(event) }, '[agent-run-events] accepted external event');
  return c.json({ accepted: true }, 202);
}

/** Create the Hono sub-router for POST /api/agent-runs/:id/events (external events). */
export function createAgentRunEventRoutes(deps: AgentRunEventDeps = {}): Hono {
  const app = new Hono();
  const ctx: EventContext = {
    logger: deps.logger ?? pino({ name: 'agent-run-events' }),
    resolveDb: typeof deps.db === 'function' ? deps.db : (deps.db ? () => deps.db as QueryDatabaseAdapter : undefined),
    onEvent: deps.onEvent,
  };
  app.post('/:id/events', (c) => handleEvent(c, c.req.param('id') ?? '', ctx));
  return app;
}
