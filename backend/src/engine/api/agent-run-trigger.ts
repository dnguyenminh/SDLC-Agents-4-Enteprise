/**
 * SA4E-411 (12-Factor P0-3) — External agent-run trigger endpoint.
 *
 * POST /api/agent-runs accepts { ticketKey, message, channel?, sessionId? } from
 * external systems (CI, PR bots, human operators) to START a durable agent run.
 * Idempotent by (ticketKey, sessionId): repeated calls with the same key return
 * the SAME runId instead of spawning duplicate runs.
 *
 * SA4E-411 review fix: the route previously defaulted `createRun` to
 * `randomUUID()` — it answered 202 with a runId that existed NOWHERE. The
 * default now REQUIRES a wired db + an existing engine session (created via
 * `POST /api/engine/sessions`) and persists a real `agent_run` row through
 * AgentPersistenceService. A mis-wired deployment fails LOUDLY (503) instead
 * of lying to the caller.
 *
 * Mounted under /api/agent-runs with jwtAuthStrict + engineProjectBinding
 * (HttpRouteRegistrar-middleware) — the projectId always comes from the
 * authenticated context, never from the body.
 */

import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import pino, { type Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { AgentPersistenceService } from '../agent/agent-persistence.js';
import { AgentStateError } from '../agent/agent-state-guard.js';
import { extractProjectId, assertSessionOwned, mapAgentError, projectRequiredResponse } from '../../server/routes/engine-agent-helpers.js';

export interface AgentRunTriggerInput {
  ticketKey: string;
  message: string;
  channel?: string;
  sessionId?: string;
}

/** Minimal key→runId store so idempotency survives across requests. */
export interface IdempotencyStore {
  get(key: string): string | undefined;
  set(key: string, runId: string): void;
}

export interface AgentRunTriggerDeps {
  logger?: Logger;
  store?: IdempotencyStore;
  /** Wired by HttpRouteRegistrar — the ONLY path to a real persisted run. */
  db?: QueryDatabaseAdapter | (() => QueryDatabaseAdapter);
  /** Override for tests (default: AgentPersistenceService.createRun). */
  createRun?: (input: AgentRunTriggerInput, projectId: string) => Promise<string>;
}

interface TriggerContext {
  logger: Logger;
  store: IdempotencyStore;
  resolveDb?: () => QueryDatabaseAdapter;
  createRun?: (input: AgentRunTriggerInput, projectId: string) => Promise<string>;
}

class MapIdempotencyStore implements IdempotencyStore {
  private readonly map = new Map<string, string>();
  get(key: string): string | undefined { return this.map.get(key); }
  set(key: string, runId: string): void { this.map.set(key, runId); }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readString(body: Record<string, unknown>, key: string): string | undefined {
  const val = body[key];
  if (typeof val !== 'string') return undefined;
  return val.trim() || undefined;
}

/** Parse + validate the trigger body; returns null when required fields are missing. */
function parseInput(body: Record<string, unknown>): AgentRunTriggerInput | null {
  const ticketKey = readString(body, 'ticketKey');
  const message = readString(body, 'message');
  if (!ticketKey || !message) return null;
  return { ticketKey, message, channel: readString(body, 'channel'), sessionId: readString(body, 'sessionId') };
}

function idempotencyKey(input: AgentRunTriggerInput): string {
  return `${input.ticketKey}::${input.sessionId ?? ''}`;
}

/** Persist a REAL run row. A run must hang off an existing engine session. */
async function persistRun(
  db: QueryDatabaseAdapter, input: AgentRunTriggerInput, projectId: string, logger: Logger,
): Promise<string> {
  if (!input.sessionId) {
    throw new AgentStateError(
      'INVALID_ARGS',
      'sessionId is required — create an engine session first (POST /api/engine/sessions)',
    );
  }
  await assertSessionOwned(db, input.sessionId, projectId);
  const runId = await new AgentPersistenceService(db).createRun(input.sessionId, projectId);
  logger.info({ runId, sessionId: input.sessionId, ticketKey: input.ticketKey }, '[agent-run-trigger] run persisted');
  return runId;
}

async function handleTrigger(c: Context, ctx: TriggerContext): Promise<Response> {
  const body = await c.req.json<unknown>().catch(() => null);
  if (!isPlainObject(body)) {
    return c.json({ error: { code: 'INVALID_BODY', message: 'JSON object body required' } }, 400);
  }
  const input = parseInput(body);
  if (!input) {
    return c.json({ error: { code: 'INVALID_ARGS', message: 'ticketKey and message are required' } }, 400);
  }
  // Tenant scope: from the authenticated context only (never the body).
  const projectId = extractProjectId(c);
  if (!projectId) return projectRequiredResponse(c);
  if (!ctx.resolveDb && !ctx.createRun) {
    return c.json({ error: { code: 'NOT_WIRED', message: 'agent-run persistence is not wired on this deployment' } }, 503);
  }
  const key = idempotencyKey(input);
  const existing = ctx.store.get(key);
  if (existing) return c.json({ runId: existing, status: 'accepted' }, 200);
  try {
    const runId = ctx.createRun
      ? await ctx.createRun(input, projectId)
      : await persistRun(ctx.resolveDb!(), input, projectId, ctx.logger);
    ctx.store.set(key, runId);
    ctx.logger.info({ runId, ticketKey: input.ticketKey, channel: input.channel }, '[agent-run-trigger] accepted external run');
    return c.json({ runId, status: 'accepted' }, 202);
  } catch (err) {
    return mapAgentError(c, err, ctx.logger);
  }
}

/** Create the Hono sub-router for POST /api/agent-runs (external trigger/resume). */
export function createAgentRunTriggerRoutes(deps: AgentRunTriggerDeps = {}): Hono {
  const app = new Hono();
  const ctx: TriggerContext = {
    logger: deps.logger ?? pino({ name: 'agent-run-trigger' }),
    store: deps.store ?? new MapIdempotencyStore(),
    resolveDb: typeof deps.db === 'function' ? deps.db : (deps.db ? () => deps.db as QueryDatabaseAdapter : undefined),
    createRun: deps.createRun,
  };
  app.post('/', (c) => handleTrigger(c, ctx));
  return app;
}

/** Test/exported helper kept for backwards compatibility with the stub API. */
export const DEFAULT_RUN_ID = () => randomUUID();
