/**
 * Generation HTTP routes — SA4E-462 (TDD §5.1, §3.7, §6.4, §8.1–§8.2).
 *
 *   POST /api/v1/generate          — sync answer | SSE stream | async job
 *   GET  /api/v1/generate/health   — §8.2 module health
 *   GET  /api/v1/generate/metrics  — §8.1 metrics (JWT + admin role)
 *   GET  /api/v1/generate/:id      — async job status (§6.4 404/410 semantics)
 *
 * Fixed paths (/health, /metrics) are registered BEFORE /:id so they are
 * never captured as a job id. Auth: mandatory Access JWT (TDD §7.1).
 * Project identity: X-Project-Id header ONLY, fail-closed 400.
 * No raw query/answer is ever logged — hash + length only (§8.3).
 */
import { Hono } from 'hono';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import {
  GenerationService, type GenerationServiceDeps,
} from '../../modules/memory/generation/GenerationService.js';
import {
  setGenerationHealthProvider, generationHealth,
} from '../../modules/memory/generation/health.js';
import type { GenerateEnv } from './generate-route-helpers.js';
import { handleGeneratePost, handleJobStatus, handleMetrics } from './generate-route-handlers.js';
export interface GenerationRouteDeps extends GenerationServiceDeps {}
let singleton: { service: GenerationService; db: DatabaseAdapter } | null = null;
/** The per-process GenerationService singleton (one DB adapter). */
export function getGenerationService(deps: GenerationRouteDeps): GenerationService {
  if (!singleton || singleton.db !== deps.db) {
    singleton = { service: new GenerationService(deps), db: deps.db };
    const bound = singleton.service;
    setGenerationHealthProvider(() => bound.getHealth());
  }
  return singleton.service;
}
/** Mount the generation routes (health + metrics BEFORE /:id). */
export function createGenerationRoutes(deps: GenerationRouteDeps): Hono<GenerateEnv> {
  const api = new Hono<GenerateEnv>();
  const svc = getGenerationService(deps);
  api.post('/generate', (c) => handleGeneratePost(c, svc));
  api.get('/generate/health', async (c) => c.json(await generationHealth()));
  api.get('/generate/metrics', (c) => handleMetrics(c, svc));
  api.get('/generate/:id', (c) => handleJobStatus(c, svc));
  return api;
}
