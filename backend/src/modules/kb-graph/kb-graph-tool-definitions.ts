/** KB graph MCP tool definitions (BR-18 extraction from KBGraphModule). */
import type { ToolDefinition } from '../../types/tool.js';

export function getKbGraphToolDefinitions(): ToolDefinition[] {
  return [
    {
      name: 'kb_graph_query',
      // FIX-461-01 (SEC-461-01): results are ALWAYS scoped to the authenticated
      // project context; `project_id` was REMOVED from the schema so callers
      // cannot discover it as a scope input (handler ignores it — TDD §5.6.1 pt 4).
      // SA4E-461 IC-50 (BR-W2-10, Lot 1 carry-over deviation-4): the ranking
      // behaviour is disclosed here — description ships WITH the code change.
      description: 'Query the knowledge base graph — RANKED search by label, type, or tier within the authenticated project scope '
        + '(best label match first: token-overlap ranking with deterministic tie-break; edges are project-scoped)',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Fuzzy search label or entry_id' },
          type: { type: 'string', description: 'Filter by node type (FUNCTION, CLASS, DOCUMENT, etc.)' },
          tier: { type: 'string', description: 'Filter by tier (CODE, SHARED, etc.)' },
          limit: { type: 'number', description: 'Max results (default 20)' },
        },
      },
      category: 'kb-graph',
    },
    {
      name: 'kb_graph_add_node',
      // FIX-461-04 (SEC-461-09): `project_id` REMOVED from the schema — the node
      // is ALWAYS planted in the authenticated project scope (TDD §5.7.1 pt 2).
      description: 'Add a node to the KB graph within the authenticated project scope — auto-creates position and type/tier edges',
      inputSchema: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'Display label (max 50 chars)' },
          type: { type: 'string', description: 'Node type (CLASS, FUNCTION, DOCUMENT, CONTEXT, etc.)' },
          tier: { type: 'string', description: 'Tier (SHARED, CODE, etc.)' },
          entry_id: { type: 'string', description: 'Unique ID (auto-generated if omitted)' },
        },
        required: ['label'],
      },
      category: 'kb-graph',
    },
    {
      name: 'kb_graph_add_edge',
      // FIX-461-05 (SEC-461-10): endpoint validation disclosed (TDD §5.7.2).
      description: 'Add an edge between KB graph nodes — both endpoints must be existing entry_ids within the authenticated project scope',
      inputSchema: {
        type: 'object',
        properties: {
          source: { type: 'string', description: 'Source node entry_id' },
          target: { type: 'string', description: 'Target node entry_id' },
          relation: { type: 'string', description: 'Relationship label (default: RELATED_TO)' },
          weight: { type: 'number', description: 'Edge strength 0-1 (default 0.5)' },
        },
        required: ['source', 'target'],
      },
      category: 'kb-graph',
    },
    {
      name: 'kb_graph_community',
      // FIX-461-06 (SEC-461-11): scoped to the authenticated project (TDD §5.7.3).
      description: 'Detect communities/clusters in the KB graph within the authenticated project scope using label propagation. Returns groups of densely connected nodes.',
      inputSchema: {
        type: 'object',
        properties: {
          max_iterations: { type: 'number', description: 'Max label propagation passes (default 20)' },
          min_cluster_size: { type: 'number', description: 'Minimum nodes per cluster (default 2)' },
        },
      },
      category: 'kb-graph',
    },
    {
      name: 'kb_graph_pagerank',
      // FIX-461-06: scoped + top_n clamped to [1, 500] — "0 = all" removed (dump-all).
      description: 'Compute PageRank scores for graph nodes within the authenticated project scope. Returns top-N nodes ranked by importance.',
      inputSchema: {
        type: 'object',
        properties: {
          top_n: { type: 'number', description: 'Return top N nodes (default 20, max 500)' },
          damping_factor: { type: 'number', description: 'Probability of following edges (default 0.85)' },
          max_iterations: { type: 'number', description: 'Max iterations (default 20)' },
        },
      },
      category: 'kb-graph',
    },
    // FIX-461-07 (SEC-461-12, Q7 REMOVE): kb_graph_merge / kb_graph_cross_sync /
    // kb_graph_remove_cross definitions REMOVED — admin family no longer on the
    // tool surface. Service methods kept on the GraphService facade for a future
    // RBAC admin-route ticket (TDD §5.7.4 pt 2, §5.7.7).
    {
      name: 'kb_graph_stats',
      // FIX-461-06/07: moved from admin family to scoped query family — behavior
      // change global -> scoped, disclosed here (BR-W2-10 description sync).
      description: 'Get KB graph summary statistics within the authenticated project scope: node/edge count, density, type distribution.',
      inputSchema: { type: 'object', properties: {} },
      category: 'kb-graph',
    },
  ];
}
