/**
 * KSA-157: MCP Tool Registration for code_traverse.
 * SA4E-45: Refactored to use DatabaseAdapter abstraction.
 */

import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { SymbolResolver } from '../graph/symbol-resolver.js';
import { GraphTraverser, GraphNode, TraverseConfig } from '../graph/traverser.js';
import { RELATIONSHIP_KINDS } from '../graph/relationship-kinds.js';

export const TRAVERSE_TOOL_DEFINITIONS = [
  {
    name: 'code_traverse',
    description: 'Generic graph traversal with custom edge/node type filters. Traverse the code relationship graph from any symbol with fine-grained control.',
    inputSchema: {
      type: 'object',
      properties: {
        start: { type: 'string', description: 'Start symbol (e.g. "MyClass", "MyClass.method", "file.ts:func")' },
        edge_types: {
          type: 'array',
          items: { type: 'string' },
          // SA4E-454: derived from the canonical relationship-kind contract.
          description: `Filter by edge types: ${RELATIONSHIP_KINDS.join(', ')} (default: all)`,
        },
        node_types: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by node types: function, class, interface, method, variable (default: all)',
        },
        direction: { type: 'string', enum: ['outgoing', 'incoming', 'both'], description: 'Traversal direction (default: outgoing)' },
        max_depth: { type: 'number', description: 'Maximum traversal depth 1-10 (default: 3)' },
        max_results: { type: 'number', description: 'Maximum results (default: 50)' },
        include_source: { type: 'boolean', description: 'Include source code snippets (default: false)' },
        source_lines: { type: 'number', description: 'Lines of source to include (default: 5)' },
      },
      required: ['start'],
    },
  },
];

/** Normalized + clamped tool arguments. */
interface TraverseArgs {
  start: string;
  edgeTypes: string[];
  nodeTypes: string[];
  direction: 'outgoing' | 'incoming' | 'both';
  maxDepth: number;
  maxResults: number;
  includeSource: boolean;
  sourceLines: number;
}

/** Outcome of resolving the start symbol. */
type StartResolution = { node: GraphNode } | { error: string };

/** Parse and clamp the raw tool arguments. */
function parseTraverseArgs(args: Record<string, unknown>): TraverseArgs {
  return {
    start: args.start as string,
    edgeTypes: (args.edge_types as string[]) ?? [],
    nodeTypes: (args.node_types as string[]) ?? [],
    direction: (args.direction as 'outgoing' | 'incoming' | 'both') ?? 'outgoing',
    maxDepth: Math.min(Math.max((args.max_depth as number) ?? 3, 1), 10),
    maxResults: Math.min((args.max_results as number) ?? 50, 200),
    includeSource: (args.include_source as boolean) ?? false,
    sourceLines: (args.source_lines as number) ?? 5,
  };
}

/** Resolve the start symbol; returns an error message when it cannot be resolved. */
async function resolveStartNode(
  traverser: GraphTraverser, resolver: SymbolResolver, start: string,
): Promise<StartResolution> {
  const node = await traverser.resolveNode(start);
  if (node) return { node };
  const suggestions = await resolver.suggest(start);
  if (suggestions.length > 0) {
    return { error: `Symbol "${start}" not found. Did you mean: ${suggestions.join(', ')}?` };
  }
  return { error: `Symbol "${start}" not found in index.` };
}

/** Message returned when the traversal matched nothing. */
function emptyResultMessage(start: string, opts: TraverseArgs): string {
  const edgeTypes = opts.edgeTypes.length > 0 ? opts.edgeTypes.join(',') : 'all';
  const nodeTypes = opts.nodeTypes.length > 0 ? opts.nodeTypes.join(',') : 'all';
  return `No connected nodes found from "${start}" with the given filters `
    + `(direction: ${opts.direction}, edge_types: ${edgeTypes}, node_types: ${nodeTypes})`;
}

export async function handleCodeTraverse(args: Record<string, unknown>, adapter: DatabaseAdapter, workspace: string, projectId?: string): Promise<string> {
  const opts = parseTraverseArgs(args);
  if (!opts.start) return JSON.stringify({ error: 'Parameter "start" is required' });
  const resolver = new SymbolResolver(adapter, projectId);
  const traverser = new GraphTraverser(adapter, resolver, workspace, projectId);
  const start = await resolveStartNode(traverser, resolver, opts.start);
  if ('error' in start) return start.error;
  const config: TraverseConfig = {
    edgeTypes: opts.edgeTypes, nodeTypes: opts.nodeTypes, direction: opts.direction,
    maxDepth: opts.maxDepth, maxResults: opts.maxResults,
  };
  const startTime = Date.now();
  const results = await traverser.traverse(start.node, config);
  const executionTimeMs = Date.now() - startTime;
  if (results.length === 0) return emptyResultMessage(opts.start, opts);
  const response = traverser.formatResponse(start.node, results, opts.includeSource, opts.sourceLines, executionTimeMs);
  return JSON.stringify(response, null, 2);
}
