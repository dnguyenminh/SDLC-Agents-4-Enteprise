/** KB graph MCP tool handler factories (BR-18 extraction from KBGraphModule). */
import type { ToolHandler } from '../../types/tool.js';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { GraphService } from './service/index.js';
import { edgesWithinProject } from './service/graph-scope-queries.js';
import { rankNodes } from './service/graph-ranking.js';
import { EntryIdConflictError } from './service/nodes.js';
import { SCOPE_SECURITY_CODES } from '../../shared/scope-security-codes.js';
import type { GovernedAuditWriter } from '../memory/security/GovernedAuditWriter.js';
import {
  checkGraphScope, refuseScoped, auditedWrite, clampTopN, jsonResult,
  entryIdClashesInProject, endpointsResolveInProject,
} from './kb-graph-guard.js';

export function registerQueryHandlers(
  handlers: Map<string, ToolHandler>, svc: GraphService, logger: Logger, db: DatabaseAdapter,
  audit?: GovernedAuditWriter,
): void {
  handlers.set('kb_graph_query', async (args) => {
    const query = args.query as string | undefined;
    const type = args.type as string | undefined;
    const tier = args.tier as string | undefined;
    const limit = (args.limit as number) || 20;
    const scope = checkGraphScope(args, logger, 'kb_graph_query');
    if ('error' in scope) {
      // §5.7.6 pt 4 retrofit (deviation-3): governed audit row beside the Lot 1
      // GRAPH_SCOPE_MISMATCH warn — warn stays (visibility), row is detection.
      return refuseScoped(logger, audit, args, 'kb_graph_query', scope.error.code, (args.__projectId as string) || '', false, { nodes: [], edges: [] });
    }

    try {
      const matched = await svc.searchNodes(query, type, tier, limit, scope.projectId);
      // SA4E-461 IC-50 (AC2.7/BR-W2-10): RANKED results — token-overlap
      // ranking with a deterministic tie-break (graph-ranking.ts — the SAME
      // source of truth the hybrid GraphLeg rides, no tool/leg drift).
      const nodeById = new Map(matched.map(n => [n.id, n]));
      const nodes = rankNodes(query ?? '', matched).map(r => nodeById.get(r.id)!).filter(Boolean);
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
    // FIX-461-04 (SEC-461-09): trusted stamp is the ONLY project source — no
    // caller-chosen project_id, no planting with project_id=''.
    const scope = checkGraphScope(args, logger, 'kb_graph_add_node');
    if ('error' in scope) {
      return refuseScoped(logger, audit, args, 'kb_graph_add_node', scope.error.code, (args.__projectId as string) || '', true);
    }
    const label = args.label as string || args.title as string || '';
    const type = (args.type as string) || 'CONTEXT';
    const tier = (args.tier as string) || 'SHARED';
    const entryId = (args.entry_id as string) || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // FIX-461-04 layer 1: caller-supplied entry_id pre-resolved INSIDE the
    // caller's project (auto-generated custom-* ids skip — cannot clash).
    // A hit refuses WITHOUT returning the existing node (oracle removed).
    if (await entryIdClashesInProject(db, args.entry_id as string | undefined, scope.projectId)) {
      return refuseScoped(logger, audit, args, 'kb_graph_add_node', SCOPE_SECURITY_CODES.ENTRY_ID_CONFLICT, scope.projectId, true);
    }

    try {
      const node = await auditedWrite(audit, args, 'kb_graph_add_node', scope.projectId,
        () => svc.addNode(entryId, label, type, tier, scope.projectId));
      return jsonResult({ status: 'added', node });
    } catch (err: any) {
      if (err instanceof EntryIdConflictError) {
        // Layer 2: the global PK swallowed the INSERT (foreign project owns the
        // id) — same code + message as layer 1: indistinguishable, no oracle.
        return refuseScoped(logger, audit, args, 'kb_graph_add_node', SCOPE_SECURITY_CODES.ENTRY_ID_CONFLICT, scope.projectId, true);
      }
      return jsonResult({ error: err.message }, true);
    }
  });

  handlers.set('kb_graph_add_edge', async (args) => {
    const scope = checkGraphScope(args, logger, 'kb_graph_add_edge');
    if ('error' in scope) {
      return refuseScoped(logger, audit, args, 'kb_graph_add_edge', scope.error.code, (args.__projectId as string) || '', true);
    }
    const source = args.source as string || args.from as string || '';
    const target = args.target as string || args.to as string || '';
    if (!source || !target) {
      return jsonResult({ error: 'source and target are required' }, true);
    }
    const weight = (args.weight as number) ?? 0.5;
    const relType = (args.relation as string) || (args.rel_type as string) || 'RELATED_TO';

    // FIX-461-05 (SEC-461-10): BOTH endpoints must resolve inside the CALLER's
    // project BEFORE the INSERT — blocks cross-project edges, within-victim
    // fabrication and dangling edges. ONE generic code (splitting foreign vs
    // dangling = existence oracle, §5.7.2 pt 3); self-loops refuse via this
    // same path (resolve returns a single row).
    if (!await endpointsResolveInProject(db, source, target, scope.projectId)) {
      return refuseScoped(logger, audit, args, 'kb_graph_add_edge', SCOPE_SECURITY_CODES.ENDPOINT_NOT_FOUND, scope.projectId, true);
    }

    try {
      await auditedWrite(audit, args, 'kb_graph_add_edge', scope.projectId,
        () => svc.addEdge(source, target, weight, relType));
      return jsonResult({ status: 'added', source, target, relType });
    } catch (err: any) {
      return jsonResult({ error: err.message }, true);
    }
  });

  handlers.set('kb_graph_community', async (args) => {
    // FIX-461-06 (SEC-461-11): label propagation runs on the CALLER project's
    // subgraph only — no full-corpus cluster membership disclosure.
    const scope = checkGraphScope(args, logger, 'kb_graph_community');
    if ('error' in scope) {
      return refuseScoped(logger, audit, args, 'kb_graph_community', scope.error.code, (args.__projectId as string) || '', false);
    }
    const maxIterations = (args.max_iterations as number) || 20;
    const minClusterSize = (args.min_cluster_size as number) || 2;

    try {
      const communities = await svc.detectCommunities(scope.projectId, maxIterations, minClusterSize);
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
    const scope = checkGraphScope(args, logger, 'kb_graph_pagerank');
    if ('error' in scope) {
      return refuseScoped(logger, audit, args, 'kb_graph_pagerank', scope.error.code, (args.__projectId as string) || '', false);
    }
    const topN = clampTopN(args.top_n);
    const dampingFactor = (args.damping_factor as number) ?? 0.85;
    const maxIterations = (args.max_iterations as number) || 20;

    try {
      const ranked = await svc.computePageRank(scope.projectId, dampingFactor, maxIterations, 0.001, topN);
      return jsonResult({ ranked, topN: ranked.length });
    } catch (err: any) {
      logger.error({ err: err.message }, 'kb_graph_pagerank failed');
      return jsonResult({ error: err.message, ranked: [] }, true);
    }
  });

  // FIX-461-06/07: kb_graph_stats moved from the REMOVED admin family into the
  // scoped query family — global -> scoped behavior change (disclosed, BR-W2-10).
  handlers.set('kb_graph_stats', async (args) => {
    const scope = checkGraphScope(args, logger, 'kb_graph_stats');
    if ('error' in scope) {
      return refuseScoped(logger, audit, args, 'kb_graph_stats', scope.error.code, (args.__projectId as string) || '', false);
    }
    try {
      const stats = await svc.getGraphStats(scope.projectId);
      return jsonResult(stats);
    } catch (err: any) {
      logger.error({ err: err.message }, 'kb_graph_stats failed');
      return jsonResult({ error: err.message }, true);
    }
  });
}

// SA4E-461 FIX-461-07 (SEC-461-12, Q7 REMOVE): registerAdminHandlers was DELETED —
// kb_graph_merge / kb_graph_cross_sync / kb_graph_remove_cross are no longer on the
// tool surface (fail-closed by construction on all 3 call paths). The service
// methods remain on the GraphService facade for a future RBAC admin-route ticket.
