/**
 * Authenticated lightweight HTTP facade over the process-wide multilingual
 * EmbeddingService (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384 dims)
 * so thin clients (e.g. VS Code extension semantic domain router) never ship ONNX.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import type { Logger } from 'pino';
import { EmbeddingService } from '../../engine/parsers/embedding/EmbeddingService.js';
import { isApiKeyAuthEnabled, safeCompare } from '../middleware/api-key-auth.js';
import { verifyJwtToken } from '../middleware/jwt-auth.js';
import { validateSession } from '../../admin/db/sessions.js';

const MAX_TEXTS = 32;
const MAX_TEXT_CHARS = 4000;

const EmbedRequestSchema = z.object({
  texts: z.array(z.string().min(1).max(MAX_TEXT_CHARS)).min(1).max(MAX_TEXTS),
});

async function isAuthorized(c: Context): Promise<boolean> {
  const auth = c.req.header('Authorization') || '';
  const apiKeyHeader = c.req.header('X-API-Key') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (isApiKeyAuthEnabled()) {
    const envKey = process.env.CODE_INTEL_API_KEY || '';
    const provided = token || apiKeyHeader;
    return Boolean(provided && envKey && safeCompare(provided, envKey));
  }
  if (!token) return false;
  if (await validateSession(token)) return true;
  const { valid } = await verifyJwtToken(token);
  return valid;
}

export interface EmbeddingRouteOptions {
  embeddingService?: Pick<EmbeddingService, 'generateEmbeddingDetailed' | 'getBackendKind'>;
}

/** Mounted at `/api/embeddings` → exposes `POST /api/embeddings/embed`. */
export function createEmbeddingRoutes(logger: Logger, opts?: EmbeddingRouteOptions): Hono {
  const app = new Hono();
  const service = opts?.embeddingService ?? EmbeddingService.getInstance();

  app.post('/embed', async (c) => {
    if (!(await isAuthorized(c))) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, 401);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: { code: 'INVALID_REQUEST', message: 'Invalid JSON body' } }, 400);
    }
    const parsed = EmbedRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: { code: 'INVALID_REQUEST', message: parsed.error.issues.map((i) => i.message).join('; ') } }, 400);
    }
    try {
      const vectors: number[][] = [];
      let modelId = '';
      for (const text of parsed.data.texts) {
        const res = await service.generateEmbeddingDetailed(text);
        vectors.push(res.vector);
        modelId = res.modelId;
      }
      return c.json({ modelId, backend: service.getBackendKind(), dims: vectors[0]?.length ?? 0, vectors }, 200);
    } catch (err) {
      logger.error({ err }, '[embeddings/embed] Failed to generate embeddings');
      return c.json({ error: { code: 'EMBEDDING_ERROR', message: (err as Error).message } }, 500);
    }
  });

  return app;
}
