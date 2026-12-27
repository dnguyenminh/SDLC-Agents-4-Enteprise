import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import { createEmbeddingRoutes } from '../embedding-routes.js';

describe('POST /api/embeddings/embed', () => {
  const mockSvc = {
    getBackendKind: () => 'onnx' as const,
    generateEmbeddingDetailed: vi.fn(async (t: string) => ({
      vector: [t.length, 0.5, -0.25],
      modelId: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    })),
  };

  let app: Hono;
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CODE_INTEL_API_KEY = 'test-embed-key';
    app = new Hono();
    app.route('/api/embeddings', createEmbeddingRoutes(pino({ level: 'silent' }), { embeddingService: mockSvc }));
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await app.request('/api/embeddings/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: ['hello'] }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects empty texts array with 400', async () => {
    const res = await app.request('/api/embeddings/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': 'test-embed-key' },
      body: JSON.stringify({ texts: [] }),
    });
    expect(res.status).toBe(400);
  });

  it('returns modelId, backend, dims, and vectors for authenticated batch', async () => {
    const res = await app.request('/api/embeddings/embed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': 'test-embed-key' },
      body: JSON.stringify({ texts: ['Ingest tài liệu vào KB', 'refactor auth'] }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { modelId: string; backend: string; dims: number; vectors: number[][] };
    expect(data.backend).toBe('onnx');
    expect(data.modelId).toBe('Xenova/paraphrase-multilingual-MiniLM-L12-v2');
    expect(data.dims).toBe(3);
    expect(data.vectors).toHaveLength(2);
    expect(mockSvc.generateEmbeddingDetailed).toHaveBeenCalledTimes(2);
  });
});
