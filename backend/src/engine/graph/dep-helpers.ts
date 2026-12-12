/**
 * KSA-155: Dependency Graph helpers - extracted from DependencyGraphService.
 * Pure functions for result merging and file-not-found responses.
 * SA4E-45: Refactored to use DatabaseAdapter abstraction.
 *
 * The BFS traversal + edge queries live in ./dep-bfs.js (size gate) and are
 * re-exported here so the public import path stays unchanged.
 */

import type { DependencyNode } from './dep-bfs.js';

export type { DependencyNode } from './dep-bfs.js';
export {
  bfsTraversal,
  extractModule,
  extractSymbolName,
  getIncomingDeps,
  getOutgoingDeps,
} from './dep-bfs.js';

export interface DependencyResult {
  root: string;
  direction: string;
  results: DependencyNode[];
  cycles: string[][];
  metadata: {
    totalNodes: number;
    maxDepthReached: number;
    truncated: boolean;
    queryTimeMs: number;
    externalCount: number;
  };
}

export function mergeResults(outgoing: DependencyNode[], incoming: DependencyNode[]): DependencyNode[] {
  const seen = new Set<string>();
  const merged: DependencyNode[] = [];
  for (const node of [...outgoing, ...incoming]) {
    if (!seen.has(node.file)) {
      seen.add(node.file);
      merged.push(node);
    }
  }
  return merged;
}

export function fileNotFoundResponse(file: string): DependencyResult {
  return {
    root: file,
    direction: 'outgoing',
    results: [],
    cycles: [],
    metadata: { totalNodes: 0, maxDepthReached: 0, truncated: false, queryTimeMs: 0, externalCount: 0 },
  };
}
