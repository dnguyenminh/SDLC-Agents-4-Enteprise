/**
 * Health endpoint — GET /health
 * Returns backend status, version, uptime, and module health.
 * Implements: UC-1, UC-3, UC-4, BR-13, BR-27, BR-30
 */

import { Hono } from 'hono';
import type { ModuleRegistry } from '../../modules/ModuleRegistry.js';
import { generationHealth } from '../../modules/memory/generation/health.js';

const startTime = Date.now();

export function createHealthRoute(registry: ModuleRegistry, version: string): Hono {
  const app = new Hono();
  app.get('/health', async (c) => {
    const allReady = registry.isAllReady();
    return c.json(await buildHealthResponse(registry, version, allReady), allReady ? 200 : 503);
  });
  return app;
}
/** The /health payload. SA4E-462 (§8.2): modules.generation = ready|degraded; it never fails the request itself. */
async function buildHealthResponse(registry: ModuleRegistry, version: string, allReady: boolean) {
  const modules = registry.getHealth() as Record<string, unknown>;
  const generation = await generationHealth();
  return {
    status: allReady ? 'healthy' : 'starting',
    version,
    uptime: Math.floor((Date.now() - startTime) / 1000),
    tools_loaded: registry.getAllToolDefinitions().length,
    modules: { ...modules, generation: generation.status },
  };
}
