/**
 * Shared helpers of the /api/v1/generate routes (SA4E-462, TDD §5.1, §6.4,
 * §7.1, §7.3). Auth is the EXISTING verifyAccessJwt contract (admin/db/jwt.js
 * — mandatory sub/sid, HS256); the projectId comes ONLY from the
 * X-Project-Id header (fail-closed 400 — TDD §3.7); client-scope keys are
 * stripped before stamping (Wave 2 hygiene, BR-W4-12).
 */
import type { Context } from 'hono';
import { z } from 'zod';
import { verifyAccessJwt } from '../../admin/db/jwt.js';
import { stripReservedKeys } from './tools-scope.js';
import { GenerationError } from '../../modules/memory/generation/types.js';
import type { RetrievedContextSegment } from '../../modules/memory/generation/types.js';
import { QUERY_MAX_LENGTH } from '../../modules/memory/security/models/AntiHack.js';

export type GenerateEnv = { Variables: { projectContext: any } };

/** One Wave 2 context segment (the §6.1 in-process extension-agent path). */
const segmentSchema = z.object({
  content: z.string().max(32_000),
  disclosure_level: z.enum(['full', 'signature', 'reference']).optional(),
  source: z.object({
    source_file: z.string().max(1024).nullable().optional(),
    page_or_heading: z.string().max(512).nullable().optional(),
    chunk_id: z.number().int().nullable().optional(),
    entry_id: z.number().int(),
  }),
});

/** §7.3 input validation — query 1..2000, options clamped, doc_id UUID. */
export const generateRequestSchema = z.object({
  query: z.string().min(1).max(QUERY_MAX_LENGTH),
  session_id: z.string().max(128).optional(),
  doc_id: z.string().uuid().optional(),
  context: z.array(segmentSchema).max(50).optional(),
  options: z.object({
    maxTokens: z.number().int().min(64).max(16_000).optional(),
    temperature: z.number().min(0).max(2).optional(),
    loopRounds: z.number().int().min(0).max(5).optional(),
    stream: z.boolean().optional(),
    async: z.boolean().optional(),
  }).optional(),
});

/** The §6.1 request segment shape → Wave 2 ContextSegment. */
export function toContextSegments(raw: unknown): RetrievedContextSegment[] {
  const parsed = z.array(segmentSchema).default([]).safeParse(raw ?? []);
  if (!parsed.success) return [];
  return parsed.data.map((seg) => ({
    content: seg.content,
    disclosure_level: seg.disclosure_level ?? 'full',
    source: {
      source_file: seg.source?.source_file ?? null,
      page_or_heading: seg.source?.page_or_heading ?? null,
      chunk_id: seg.source?.chunk_id ?? null,
      entry_id: seg.source?.entry_id,
    },
  }));
}

/** §7.1 — 401 for a missing/invalid bearer credential (TC-201/E2E-API-03). */
export function requireAccessJwt(c: Context<GenerateEnv>): Response | null {
  const header = c.req.header('authorization') || '';
  if (!header.startsWith('Bearer ')) return unauthorized(c);
  const result = verifyAccessJwt(header.slice('Bearer '.length).trim());
  if (!result.ok) return unauthorized(c);
  return null;
}

function unauthorized(c: Context<GenerateEnv>): Response {
  return c.json({ error: 'AUTH_FAILED', code: 'AUTH_FAILED', message: 'Bearer access token required' }, 401);
}

/** The §3.7 error matrix mapping — one place, one shape. */
export function errorResponse(c: Context<GenerateEnv>, err: unknown): Response {
  if (err instanceof GenerationError) {
    return c.json({ error: err.code, code: err.code, message: err.message }, err.httpStatus as 400);
  }
  return c.json({ error: 'RAG_GENERATION_FAILED', code: 'RAG_GENERATION_FAILED', message: 'generation failed' }, 500);
}

/** Fail-closed project identity from the X-Project-Id header (§3.7, 400). */
export function requireProjectId(c: Context<GenerateEnv>): string {
  const projectId = (c.req.header('X-Project-Id') || '').trim();
  if (!projectId) throw new GenerationError('PROJECT_CONTEXT_REQUIRED', 'Thiếu project context');
  return projectId;
}

/** Parse + validate the body — malformed JSON / empty query → INVALID_QUERY. */
export async function parseGenerateBody(c: Context<GenerateEnv>): Promise<z.infer<typeof generateRequestSchema>> {
  const body = await c.req.json().catch(() => null);
  if (body && typeof body === 'object') stripReservedKeys(body as Record<string, unknown>);
  // AC4.9: an oversize query is 413, distinct from a malformed one (400).
  const rawQuery = (body as { query?: unknown } | null)?.query;
  if (typeof rawQuery === 'string' && rawQuery.length > QUERY_MAX_LENGTH) {
    throw new GenerationError('QUERY_TOO_LONG', `query is  chars, the maximum is `);
  }
  const parsed = generateRequestSchema.safeParse(body);
  if (!parsed.success || !parsed.data.query.trim()) {
    throw new GenerationError('INVALID_QUERY', 'query is empty, over 2000 chars, or malformed');
  }
  return parsed.data;
}

/** One SSE frame. */
export function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** Split the answer into SSE-sized deltas (FR-07 framing). */
export function chunkAnswer(answer: string, size = 64): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < answer.length; i += size) chunks.push(answer.slice(i, i + size));
  return chunks;
}
