/**
 * SA4E-425 — HTTP SSE handler for GET /api/engine/runs/:runId/events.
 * Default: instant replay (> Last-Event-ID). Follow (?follow=1 or X-SSE-Follow: 1):
 * persistent ReadableStream with subscribe-before-replay dedup + keepalive heartbeat.
 */
import type { Context } from 'hono';
import type { Logger } from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import {
  formatSseFrame, LAST_EVENT_ID_HEADER, parseLastEventId,
  SseEventTransport, SseGapError, SseRunNotFoundError,
} from '../../engine/agent/sse-stream.js';
import { subscribeRunEvents, type SseLiveEvent } from '../../engine/agent/sse-live-hub.js';

export const DEFAULT_SSE_HEARTBEAT_MS = 15_000;
const SSE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
};
const isFollowRequest = (c: Context): boolean =>
  c.req.query('follow') === '1' || c.req.header('x-sse-follow') === '1';

function lastSeqFromFrames(frames: string[], fallback: number): number {
  const last = frames.at(-1);
  if (!last) return fallback;
  const parsed = Number.parseInt(last.split('\n', 1)[0].replace('id: ', ''), 10);
  return Number.isFinite(parsed) && parsed > fallback ? parsed : fallback;
}

function mapSseError(c: Context, err: unknown, logger: Logger): Response {
  if (err instanceof SseRunNotFoundError) return c.json({ data: null, error: { code: 'SSE_RUN_NOT_FOUND', message: err.message } }, 404);
  if (err instanceof SseGapError) {
    const status = err.reason === 'CURSOR_PRUNED' ? 410 : 409;
    return c.json({ data: null, error: { code: 'SSE_GAP', reason: err.reason, gaps: err.gaps, message: err.message } }, status);
  }
  logger.error({ err }, '[engine-sse] SSE stream failed');
  return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: String(err) } }, 500);
}

interface LiveStreamInit {
  replayFrames: string[]; buffered: SseLiveEvent[]; initialSeq: number;
  signal: AbortSignal | undefined; heartbeatMs: number;
  unsubscribe: () => void; bindLive: (fn: (ev: SseLiveEvent) => void) => void;
}
interface StreamState {
  closed: boolean; lastSeq: number;
  timer?: ReturnType<typeof setInterval>; ctrl?: ReadableStreamDefaultController<Uint8Array>;
}

function makeStreamHelpers(state: StreamState, init: LiveStreamInit) {
  const encoder = new TextEncoder();
  const cleanup = (): void => {
    if (state.closed) return;
    state.closed = true;
    if (state.timer) clearInterval(state.timer);
    init.unsubscribe();
    init.signal?.removeEventListener('abort', cleanup);
    try { state.ctrl?.close(); } catch { /* already closed */ }
  };
  const enqueue = (chunk: string): void => {
    if (!state.closed && state.ctrl) { try { state.ctrl.enqueue(encoder.encode(chunk)); } catch { cleanup(); } }
  };
  const pushLive = (ev: SseLiveEvent): void => {
    if (state.closed || ev.run_seq <= state.lastSeq) return;
    state.lastSeq = ev.run_seq;
    enqueue(formatSseFrame(ev));
  };
  return { cleanup, enqueue, pushLive };
}

function buildLiveStream(init: LiveStreamInit): ReadableStream<Uint8Array> {
  const state: StreamState = { closed: false, lastSeq: init.initialSeq };
  const { cleanup, enqueue, pushLive } = makeStreamHelpers(state, init);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      state.ctrl = controller;
      for (const frame of init.replayFrames) enqueue(frame);
      init.buffered.sort((a, b) => a.run_seq - b.run_seq);
      for (const ev of init.buffered) pushLive(ev);
      init.bindLive(pushLive);
      state.timer = setInterval(() => enqueue(': keepalive\n\n'), init.heartbeatMs);
      (state.timer as { unref?: () => void }).unref?.();
      if (init.signal?.aborted) cleanup();
      else init.signal?.addEventListener('abort', cleanup, { once: true });
    },
    cancel: cleanup,
  });
}

async function handleFollowSse(
  c: Context, db: QueryDatabaseAdapter, runId: string, projectId: string, cursor: number, logger: Logger, heartbeatMs: number,
): Promise<Response> {
  const buffered: SseLiveEvent[] = [];
  let liveSink: (ev: SseLiveEvent) => void = (ev) => buffered.push(ev);
  const unsubscribe = subscribeRunEvents(runId, (ev) => liveSink(ev));
  try {
    const replayFrames = await new SseEventTransport(db).replay(runId, projectId, cursor);
    const stream = buildLiveStream({
      replayFrames, buffered, initialSeq: lastSeqFromFrames(replayFrames, cursor),
      signal: c.req.raw.signal, heartbeatMs, unsubscribe, bindLive: (fn) => { liveSink = fn; },
    });
    return new Response(stream, { status: 200, headers: SSE_HEADERS });
  } catch (err) { unsubscribe(); return mapSseError(c, err, logger); }
}

/** Handle GET /api/engine/runs/:runId/events (instant replay or persistent follow SSE). */
export async function handleEngineSse(
  c: Context, db: QueryDatabaseAdapter, logger: Logger, heartbeatMs = DEFAULT_SSE_HEARTBEAT_MS,
): Promise<Response> {
  const projectId = ((c.get('projectContext') as { projectId?: string } | undefined)?.projectId || '').trim();
  if (!projectId) return c.json({ data: null, error: { code: 'PROJECT_ID_REQUIRED', message: 'Authenticated project context required' } }, 400);
  const runId = (c.req.param('runId') ?? '').trim();
  if (!runId) return mapSseError(c, new SseRunNotFoundError(''), logger);
  const cursor = parseLastEventId(c.req.header(LAST_EVENT_ID_HEADER));
  if (isFollowRequest(c)) return handleFollowSse(c, db, runId, projectId, cursor, logger, heartbeatMs);
  try {
    const frames = await new SseEventTransport(db).replay(runId, projectId, cursor);
    return new Response(frames.join(''), { status: 200, headers: SSE_HEADERS });
  } catch (err) { return mapSseError(c, err, logger); }
}
