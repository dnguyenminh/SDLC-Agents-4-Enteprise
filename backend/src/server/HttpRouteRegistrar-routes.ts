/**
 * Route groups mounted by the Hono app.
 * Extracted from HttpRouteRegistrar.ts — the mount ORDER is preserved exactly
 * (mountCoreRoutes runs before mountApiRoutes, and both run before the MCP
 * endpoint is mounted).
 */

import { Hono } from 'hono';
import type { HttpServerOptions } from './HttpRouteRegistrar.js';
import type { ToolRouter } from '../tool-router/ToolRouter.js';
import { LLMService } from '../modules/memory/llm/LLMService.js';
import type { MemoryEngine } from '../modules/memory/engine/core.js';
import { createHealthRoute } from './routes/health.js';
import { createEmbeddingRoutes } from './routes/embedding-routes.js';
import { createToolsRoute } from './routes/tools.js';
import { createApiRoute } from './routes/api.js';
import { createProjectTypeRoutes } from './routes/project-type-routes.js';
import { createEnrichmentStatusRoutes } from './routes/enrichment-status-routes.js';
import { createAdminRoute } from './routes/admin.js';
import { createEnrichmentRoutes } from './routes/enrichment.js';
import { createEntraAuthRoutes } from './routes/auth/entra.js';
import { createUnifiedAuthRoutes } from './routes/auth/unified.js';
import { createSsoDynamicRoutes } from './routes/auth/sso-dynamic.js';
import { createSsoProviderRoutes } from './routes/auth/sso-provider.js';
import { createKbApiRoutes, createToolsApiRoutes } from './routes/kb-api.js';
import { createKbVectorRoutes } from './routes/kb-vector-routes.js';
import { createKbRefsRoutes } from './routes/kb-refs-routes.js';
import { createGenerationRoutes } from './routes/generate-routes.js';
import { createKbChunkRoutes } from '../modules/memory/server/routes/kb-chunk-routes.js';
import { createKbQuarantineRoutes } from '../modules/memory/server/routes/kb-quarantine-routes.js';
import { createKbAuditRoutes } from '../modules/memory/server/routes/kb-audit-routes.js';
import { createRateLimitConfigRoutes } from './routes/rate-limit-config-routes.js';
import { createPegaApiRoutes } from './routes/pega-api.js';
import { createPegaStreamRoutes } from './routes/pega-stream.js';
import { createIngestRuleRoute } from './routes/pega-ingest-rule.js';
import { createPegaSchemaRoutes } from './routes/pega-schema-routes.js';
import { getDbAdapter } from '../admin/db/core.js';
import { getSharedToolPolicyStore } from './tool-policy/ToolPolicyStore.js';
import { createPegaSyncToKbRoutes } from './routes/pega-sync-to-kb.js';
import { createPegaReferenceRoutes } from './routes/pega-references.js';
import { createKnowledgeApiRoutes } from '../knowledge/routes.js';
import { createEngineRoutes } from './routes/engine-routes.js';
import { createAgentRunTriggerRoutes } from '../engine/api/agent-run-trigger.js';
import { createAgentRunEventRoutes } from '../engine/api/agent-run-events.js';
import { registerMcpConfigRoutes } from './mcp-endpoint.js';

/** Health/tools/api/admin/auth routes. */
export function mountCoreRoutes(app: Hono, options: HttpServerOptions, toolRouter: ToolRouter): void {
  app.route('/', createHealthRoute(options.registry, options.version));
  // NEW-483-01/02: wire shared DB-backed policy store and lazy proxied-server lookup upfront.
  const getOwningServer = (toolName: string): string | undefined => {
    const orch = options.registry.getModule('orchestration') as
      | { getClientManager?: () => { getOwningServer?: (n: string) => string | undefined } }
      | undefined;
    return orch?.getClientManager?.().getOwningServer?.(toolName);
  };
  const getProxiedTools = () => {
    const orch = options.registry.getModule('orchestration') as
      | { getClientManager?: () => { getProxiedTools?: () => Array<{ name: string; description?: string; category?: string; inputSchema?: Record<string, unknown> }> } }
      | undefined;
    return orch?.getClientManager?.().getProxiedTools?.() ?? [];
  };
  app.route('/', createToolsRoute(toolRouter, options.logger, {
    policyStore: getSharedToolPolicyStore(getDbAdapter()),
    getOwningServer,
    getProxiedTools,
  }));
  app.route('/', createApiRoute(options.registry, options.logger));
  app.route('/', createAdminRoute(options.logger, options.registry));
  app.route('/', createEntraAuthRoutes());
  // SA4E-308/309: generic multi-provider SSO route (google, github, ...).
  // Mounted AFTER Entra so the dedicated Entra route wins; this route also
  // explicitly skips 'entra' (RESERVED_PROVIDERS) as defense-in-depth.
  app.route('/', createSsoProviderRoutes());
  app.route('/', createUnifiedAuthRoutes());
  app.route('/auth', createSsoDynamicRoutes());
  registerMcpConfigRoutes(app, options);
}

/** SA4E-467 vector store v2, SA4E-460 chunk-store/quarantine/audit and SA4E-462 generation surfaces. */
function mountKbStoreRoutes(app: Hono, options: HttpServerOptions): void {
  // SA4E-467: the operational endpoints of the KB vector store v2 (pgvector/HNSW).
  app.route('/api/v1', createKbVectorRoutes(getDbAdapter(), options.logger));
  // SA4E-481: branch/worktree ref isolation finalize, active, reconcile API.
  app.route('/api/kb/refs', createKbRefsRoutes({ db: getDbAdapter(), logger: options.logger }));
  // SA4E-460 (H6): the chunk-store, the quarantine and the audit surfaces.
  // They expose NO vector read path — the counters never score a vector.
  app.route('/api/v1', createKbChunkRoutes(getDbAdapter(), options.logger));
  app.route('/api/v1', createKbQuarantineRoutes(getDbAdapter(), options.logger));
  app.route('/api/v1', createKbAuditRoutes(getDbAdapter(), options.logger));
  // SA4E-462: the generation surface (sync/SSE/async + metrics + job status).
  app.route('/api/v1', createGenerationRoutes({
    db: getDbAdapter(), logger: options.logger, llm: new LLMService(),
    // Lazy: the memory module may still be booting when the routes mount.
    engine: () => {
      const mem = options.registry.getModule('memory') as { status?: string; getEngine?: () => MemoryEngine } | undefined;
      return mem?.status === 'ready' && mem.getEngine ? mem.getEngine() : null;
    },
  }));
}
/** SA4E-217 rate-limit config, SA4E-387 enrichment and the KB / Pega API groups. */
function mountCoreApiRoutes(app: Hono, options: HttpServerOptions): void {
  // SA4E-217: Rate limit config API
  app.route('/api/v1', createRateLimitConfigRoutes(options.logger));
  app.route('/api/v1', createEnrichmentRoutes(options.logger, options.registry));

  app.route('/api/v1', createKbApiRoutes(options.registry, options.logger, options.engineDeps));
  mountKbStoreRoutes(app, options);
  app.route('/api/v1', createPegaApiRoutes(options.registry, options.logger));

  // SA4E-92: NDJSON streaming ingest — constant memory regardless of batch size
  app.route('/api/v1', createPegaStreamRoutes(options.registry, options.logger));
}

/** SA4E-85 Phase 0: Backend-Driven Knowledge REST API (threads/messages/checkpoint/events/artifacts/agents) */
function mountKnowledgeApiRoutes(app: Hono, options: HttpServerOptions): void {
  const knowledgeModule = options.registry.getModule('knowledge');
  if (knowledgeModule && 'getService' in knowledgeModule) {
    const svc = (knowledgeModule as { getService: () => import('../knowledge/KnowledgeService.js').KnowledgeService }).getService();
    app.route('/api/v1', createKnowledgeApiRoutes(svc, options.logger));
  }
}

/** SA4E-158/237/156/95 route groups and the SA4E-85 knowledge API. */
function mountPegaDataApiRoutes(app: Hono, options: HttpServerOptions): void {
  // SA4E-158: Sync indexed Pega rules to KB (Phase 2)
  app.route('/api/v1', createPegaSyncToKbRoutes(options.registry, options.logger));

  // SA4E-237 (GD5): query Pega reference-resolution results
  app.route('/api/v1', createPegaReferenceRoutes(options.registry, options.logger));

  // SA4E-156: Per-rule ingestion with relative extraction (BFS-compatible)
  app.route('/api/v1/pega/ingest-rule', createIngestRuleRoute(options.registry, options.logger));

  // SA4E-95/SA4E-214: Schema generation + persistence (analyze/store/find/update).
  // Inject dbAdapter so SchemaStorageService can persist enriched schemas to the DB (single source of truth).
  app.route('/api/v1', createPegaSchemaRoutes(options.logger, getDbAdapter()));

  mountKnowledgeApiRoutes(app, options);
}

/** Tools, project type configs, enrichment status and the Engine v6 API. */
function mountAuxiliaryApiRoutes(app: Hono, options: HttpServerOptions): void {
  app.route('/api/tools', createToolsApiRoutes(options.registry, options.logger));
  app.route('/api/embeddings', createEmbeddingRoutes(options.logger));

  // SA4E-108: Project type configs endpoint (extension fetches KB type definitions)
  app.route('/api/v1', createProjectTypeRoutes(options.registry, options.logger));

  // SA4E-157: Enrichment status polling endpoint. The /status route is JWT-only;
  // the sensitive /failures, /retry and /reconcile routes self-gate with an admin
  // permission check (requireEnrichmentAdmin, SA4E-338 S1) inside the router.
  app.route('/api/v1', createEnrichmentStatusRoutes(options.registry, options.logger));

  // SA4E-411 (DEFECT-02): Engine v6 pinned-snapshot API (SA4E-426) + durable SSE replay (SA4E-425).
  app.route('/api/engine', createEngineRoutes(options.logger, options.engineDeps));

  // SA4E-411 (12-Factor P0-3): external trigger/resume + event ingress (absolute /api/agent-runs).
  // Wired to the REAL persistence adapter — an unwired route used to answer
  // 202 with a randomUUID that existed nowhere (review defect P0-B).
  app.route('/api/agent-runs', createAgentRunTriggerRoutes({ logger: options.logger, db: getDbAdapter() }));
  app.route('/api/agent-runs', createAgentRunEventRoutes({ logger: options.logger, db: getDbAdapter() }));
}

/** Versioned business API route groups (mounted at /api/v1 or /api/tools). */
export function mountApiRoutes(app: Hono, options: HttpServerOptions): void {
  mountCoreApiRoutes(app, options);
  mountPegaDataApiRoutes(app, options);
  mountAuxiliaryApiRoutes(app, options);
}
