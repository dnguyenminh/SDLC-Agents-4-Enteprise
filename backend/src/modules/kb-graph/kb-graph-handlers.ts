/** KB graph MCP tool handler factories (BR-18 extraction from KBGraphModule). */
import type { ToolHandler } from '../../types/tool.js';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { GraphService } from './service/index.js';
import { edgesWithinProject } from './service/graph-scope-queries.js';
import { SCOPE_SECURITY_CODES, SCOPE_SECURITY_EVENTS } from '../../shared/scope-security-codes.js';

function jsonResult(payload: unknown, isError = false) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(payload) }], isError };
}

/**
 * FIX-461-01 (SEC-461-01): the trusted stamp `__projectId` is the ONLY source of
 * project scope — stamped server-side AFTER strip (REST tools.ts stampProjectScope
 * from X-Project-Id via verifyProjectBinding; MCP mcpServer.ts from the
 * authenticated projectContext). A caller-supplied `project_id` is NEVER scope:
 * mismatch => ISOLATION_VIOLATION (probing signal, warn + audit attempt);
 * absent trusted context => PROJECT_CONTEXT_REQUIRED (fail-closed, IC-52).
 */
function checkGraphScope(
  args: Record<string, unknown>, logger: Logger,
): { projectId: string } | { error: { code: string; message: string } } {
  const projectId = (args.__projectId as string) || undefined;
  const requested = args.project_id as string | undefined;
  if (requested !== undefined && requested !== projectId) {
    logger.warn(
      { tool: 'kb_graph_query', project_trusted: projectId, actor: args.__userId },
      SCOPE_SECURITY_EVENTS.GRAPH_SCOPE_MISMATCH,
    );
    return { error: { code: SCOPE_SECURITY_CODES.ISOLATION_VIOLATION, message: 'project_id argument is ignored; scope comes from authenticated context' } };
  }
  if (!projectId) {
    return { error: { code: SCOPE_SECURITY_CODES.PROJECT_CONTEXT_REQUIRED, message: 'Authenticated project context required' } };
  }
  return { projectId };
}

export function registerQueryHandlers(
  handlers: Map<string, ToolHandler>, svc: GraphService, logger: Logger, db: DatabaseAdapter,
): void {
  handlers.set('kb_graph_query', async (args) => {
    const query = args.query as string | undefined;
    const type = args.type as string | undefined;
    const tier = args.tier as string | undefined;
    const limit = (args.limit as number) || 20;
    const scope = checkGraphScope(args, logger);
    if ('error' in scope) return jsonResult({ error: scope.error, nodes: [], edges: [] }, true);

    try {
      const nodes = await svc.searchNodes(query, type, tier, limit, scope.projectId);
      const nodeIds = nodes.map(n => n.id);
      const edges = await svc.getEdgesForNodeIds(nodeIds);
      // graph_edges has no project_id — keep only edges with BOTH endpoints
      // in the caller's project (post-fetch, batched; TDD §5.6.1 point 6).
      const scopedEdges = await edgesWithinProject(db, edges, scope.projectId);
      return jsonResult({
        nodes, edges: scopedEdges, query: query ?? null,
        stats: { nodeCount: nodes.length, edgeCount: scopedEdges.length },
      });
    } catch (err: any) {
      logger.error({ err: err.message, query }, 'kb_graph_query failed');
      return jsonResult({ error: err.message, nodes: [], edges: [] }, true);
    }
  });

  handlers.set('kb_graph_add_node', async (args) => {
    const label = args.label as string || args.title as string || '';
    const type = (args.type as string) || 'CONTEXT';
    const tier = (args.tier as string) || 'SHARED';
    const entryId = (args.entry_id as string) || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const projectId = (args.project_id as string) || '';

    try {
      const node = await svc.addNode(entryId, label, type, tier, projectId);
      return jsonResult({ status: 'added', node });
    } catch (err: any) {
      return jsonResult({ error: err.message }, true);
    }
  });

  handlers.set('kb_graph_add_edge', async (args) => {
    const source = args.source as string || args.from as string || '';
    const target = args.target as string || args.to as string || '';
    if (!source || !target) {
      return jsonResult({ error: 'source and target are required' }, true);
    }
    const weight = (args.weight as number) ?? 0.5;
    const relType = (args.relation as string) || (args.rel_type as string) || 'RELATED_TO';

    try {
      await svc.addEdge(source, target, weight, relType);
      return jsonResult({ status: 'added', source, target, relType });
    } catch (err: any) {
      return jsonResult({ error: err.message }, true);
    }
  });

  handlers.set('kb_graph_community', async (args) => {
    const maxIterations = (args.max_iterations as number) || 20;
    const minClusterSize = (args.min_cluster_size as number) || 2;

    try {
      const communities = await svc.detectCommunities(maxIterations, minClusterSize);
      return jsonResult({
        communities,
        totalClusters: communities.length,
        totalNodes: communities.reduce((s, c) => s + c.nodeCount, 0),
      });
    } catch (err: any) {
      logger.error({ err: err.message }, 'kb_graph_community failed');
      return jsonResult({ error: err.message, communities: [] }, true);
    }
  });

  handlers.set('kb_graph_pagerank', async (args) => {
    const topN = (args.top_n as number) || 20;
    const dampingFactor = (args.damping_factor as number) ?? 0.85;
    const maxIterations = (args.max_iterations as number) || 20;

    try {
      const ranked = await svc.computePageRank(dampingFactor, maxIterations, 0.001, topN);
      return jsonResult({ ranked, topN: ranked.length });
    } catch (err: any) {
      logger.error({ err: err.message }, 'kb_graph_pagerank failed');
      return jsonResult({ error: err.message, ranked: [] }, true);
    }
  });
}

export function registerAdminHandlers(handlers: Map<string, ToolHandler>, svc: GraphService): void {
  handlers.set('kb_graph_merge', async (args) => {
    const projectIds = args.project_ids as string[] || [];
    try {
      const result = await svc.mergeGraph(projectIds);
      return jsonResult(result);
    } catch (err: any) {
      return jsonResult({ error: err.message }, true);
    }
  });

  handlers.set('kb_graph_cross_sync', async (args) => {
    const source = args.source_project_id as string || '';
    const target = args.target_project_id as string || '';
    if (!source || !target) {
      return jsonResult({ error: 'source_project_id and target_project_id are required' }, true);
    }
    try {
      const result = await svc.crossSync(source, target);
      return jsonResult(result);
    } catch (err: any) {
      return jsonResult({ error: err.message }, true);
    }
  });

  handlers.set('kb_graph_remove_cross', async (args) => {
    const a = args.project_a as string || '';
    const b = args.project_b as string || '';
    if (!a || !b) {
      return jsonResult({ error: 'project_a and project_b are required' }, true);
    }
    try {
      const result = await svc.removeCrossEdges(a, b);
      return jsonResult(result);
    } catch (err: any) {
      return jsonResult({ error: err.message }, true);
    }
  });

  handlers.set('kb_graph_stats', async () => {
    try {
      const stats = await svc.getGraphStats();
      return jsonResult(stats);
    } catch (err: any) {
      return jsonResult({ error: err.message }, true);
    }
  });
}
