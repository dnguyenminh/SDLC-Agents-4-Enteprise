/**
 * GraphLeg — IC-44 + IC-50 (AC2.3/AC2.6/AC2.7, TDD §5.1.4).
 *
 * The graph leg is a STANDING leg of the hybrid (every query, not only the
 * Pega/0-hit fallback — IC-54). Ranking replaces the unranked LIKE +
 * `ORDER BY label ASC` (SA decision — MVP, dual-engine, no new schema):
 *
 *  Step A — candidate fetch: the shipped LIKE-based `searchNodes` with a
 *    MANDATORY project filter (fail-closed; the impl refuses without it) and
 *    an overfetch window (200 candidates).
 *  Step B — in-app token-overlap ranking: `score = |queryTokens ∩
 *    labelTokens| / |queryTokens|`; tie-break: exact label match first, then
 *    label length ascending, then entry id ascending (deterministic — parity
 *    assertions across engines).
 *
 * Nodes map to the fusion key through `entry_id` (graph_nodes.entry_id IS the
 * knowledge_entries id — rowToNode maps `id = entry_id`). Unresolvable nodes
 * are dropped at the fusion stage (TDD §5.1.5). graph_edges carries no
 * project_id, but the leg returns ENTRY ids only — edges never enter the
 * fusion, so no edge filtering is needed here (the kb_graph_query tool keeps
 * its own post-fetch edge scoping).
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../../database/adapters/DatabaseAdapter.js';
import { searchNodes as searchNodesImpl } from '../../../../kb-graph/service/graph-queries.js';
// paths: legs/ sits 5 levels under src — database/engine need 5 '..', kb-graph needs 4 '..'.
import type { LegResult } from '../types.js';

const logger = pino({ name: 'hybrid-graph-leg' });

/** The overfetch window of the candidate fetch (TDD §5.1.4 point 2a). */
export const GRAPH_LEG_CANDIDATE_WINDOW = 200;

export class GraphLeg {
  constructor(private readonly db: DatabaseAdapter) {}

  /**
   * Rank the project's graph nodes against the query.
   * @param projectId REQUIRED — the impl is fail-closed without it (S-12).
   */
  async search(query: string, projectId: string, limit: number): Promise<LegResult> {
    if (!projectId) {
      logger.warn('GraphLeg called without projectId — refusing (fail-closed)');
      return { leg: 'graph', rankedEntryIds: [] };
    }
    const nodes = await searchNodesImpl(
      this.db, query, undefined, undefined, GRAPH_LEG_CANDIDATE_WINDOW, projectId,
    );
    const ranked = rankNodes(query, nodes);
    const entryIds = ranked
      .map((n) => toEntryId(n.id))
      .filter((id): id is number => id !== null);
    return { leg: 'graph', rankedEntryIds: entryIds.slice(0, limit) };
  }
}

/** A graph node with its computed rank score. */
interface RankedNode { id: string; label: string; score: number; }

/**
 * The in-app token-overlap ranking (TDD §5.1.4 point 2b) — deterministic
 * tie-break chain: exact label match > label length asc > id asc.
 */
export function rankNodes(query: string, nodes: ReadonlyArray<{ id: string; label: string }>): RankedNode[] {
  const queryTokens = tokenize(query);
  const exact = query.trim().toLowerCase();
  const scored = nodes.map((node) => {
    const labelTokens = tokenize(node.label);
    const overlap = queryTokens.size === 0 ? 0 : countOverlap(queryTokens, labelTokens);
    const score = queryTokens.size === 0 ? 0 : overlap / queryTokens.size;
    return {
      id: node.id, label: node.label, score,
      exactMatch: node.label.trim().toLowerCase() === exact ? 1 : 0,
      labelLength: node.label.length,
    };
  });
  scored.sort((a, b) =>
    b.score - a.score
    || b.exactMatch - a.exactMatch
    || a.labelLength - b.labelLength
    || a.id.localeCompare(b.id),
  );
  return scored;
}

/** Lowercase unicode-aware token split (unicode61-equivalent for ranking). */
export function tokenize(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[^\s]+/g) ?? []).map(stripPunctuation).filter(Boolean));
}

/** Strip surrounding punctuation so "Flow" matches "flow," tokens. */
function stripPunctuation(token: string): string {
  return token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/** Count the query tokens present in the label tokens. */
function countOverlap(queryTokens: Set<string>, labelTokens: Set<string>): number {
  let count = 0;
  for (const token of queryTokens) if (labelTokens.has(token)) count++;
  return count;
}

/**
 * Parse a graph node id into the fusion key (knowledge_entries.id).
 * graph_nodes.entry_id is textual; non-numeric ids cannot map to an entry —
 * the caller drops them (TDD §5.1.5: "node không map được entry thì loại").
 */
export function toEntryId(nodeId: string): number | null {
  const parsed = Number(nodeId);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}
