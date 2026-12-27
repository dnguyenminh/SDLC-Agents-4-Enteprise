/**
 * Handlers of the /api/v1/generate routes (SA4E-462, TDD §5.1, §6.4, §8.1).
 * Split out of generate-routes.ts to keep each file small; the route module
 * only wires paths to these handlers.
 */
import type { Context } from 'hono';
import { verifyAccessJwt, type AccessClaims } from '../../admin/db/jwt.js';
import type { GenerationService } from '../../modules/memory/generation/GenerationService.js';
import type { GenerateRequest } from '../../modules/memory/generation/types.js';
import {
  chunkAnswer, errorResponse, parseGenerateBody, requireAccessJwt,
  requireProjectId, sseFrame, toContextSegments, type GenerateEnv,
} from './generate-route-helpers.js';
/** The admin-role claim — checked by GET /generate/metrics (TDD §5.1). */
interface RoleClaims extends AccessClaims { role?: string }
type Ctx = Context<GenerateEnv>;
/** The verified access claims (sub/sid mandatory — verifyAccessJwt §7.1). */
export function accessClaims(c: Ctx): RoleClaims | null {
  const header = c.req.header('authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const result = verifyAccessJwt(header.slice('Bearer '.length).trim());
  return result.ok ? (result.claims as RoleClaims) : null;
}
/** Build the §3.2 request from the validated body + trusted identity. */
async function buildRequest(c: Ctx): Promise<{ request: GenerateRequest; async: boolean; stream: boolean }> {
  const projectId = requireProjectId(c);
  const body = await parseGenerateBody(c);
  const request: GenerateRequest = {
    query: body.query, projectId, actor: accessClaims(c)?.sub ?? 'anonymous',
    sessionId: body.session_id,
    segments: body.context ? toContextSegments(body.context) : undefined,
    options: body.options,
  };
  return { request, async: body.options?.async === true, stream: body.options?.stream === true };
}
/** POST /generate — sync answer | SSE stream | 202 async job. */
export async function handleGeneratePost(c: Ctx, svc: GenerationService): Promise<Response> {
  const auth = requireAccessJwt(c);
  if (auth) return auth;
  try {
    const { request, async, stream } = await buildRequest(c);
    if (async) return c.json(await svc.generateAsync(request, request.actor), 202);
    if (stream) return streamResponse(svc, request);
    return c.json(await svc.generate(request));
  } catch (err) {
    return errorResponse(c, err);
  }
}
/** GET /generate/metrics — admin only (§8.1). */
export function handleMetrics(c: Ctx, svc: GenerationService): Response {
  const auth = requireAccessJwt(c);
  if (auth) return auth;
  if (accessClaims(c)?.role !== 'admin') {
    return c.json({ error: 'ADMIN_REQUIRED', code: 'ADMIN_REQUIRED', message: 'admin role required' }, 403);
  }
  return c.json(svc.getMetrics());
}
/** GET /generate/:id — owner-bound job status (§6.4 404/410). */
export async function handleJobStatus(c: Ctx, svc: GenerationService): Promise<Response> {
  const auth = requireAccessJwt(c);
  if (auth) return auth;
  try {
    const { status, body } = await svc.getJob(c.req.param('id') ?? '', accessClaims(c)?.sub ?? 'anonymous');
    return c.json(body, status as 200 | 404 | 410);
  } catch (err) {
    return errorResponse(c, err);
  }
}
/** FR-07 — SSE: meta → delta* → done (citations + loop_log on done). */
export function streamResponse(svc: GenerationService, request: GenerateRequest): Response {
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(sseFrame(event, data)));
      try {
        await emitAnswer(svc, request, send);
      } catch (err) {
        send('error', { code: (err as { code?: string }).code ?? 'RAG_GENERATION_FAILED' });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  });
}
/** Generate once and emit the meta/delta/done frames. */
async function emitAnswer(
  svc: GenerationService, request: GenerateRequest, send: (event: string, data: unknown) => void,
): Promise<void> {
  const response = await svc.generate(request);
  send('meta', { answer_id: response.answer_id, refusal: response.refusal ?? false });
  const text = response.answer ?? response.refusal_detail?.message ?? '';
  for (const chunk of chunkAnswer(text)) send('delta', { text: chunk });
  send('done', {
    success: response.success, citations: response.citations ?? [],
    loop_log: response.loop_log ?? [], latencyMs: response.latencyMs,
  });
}
