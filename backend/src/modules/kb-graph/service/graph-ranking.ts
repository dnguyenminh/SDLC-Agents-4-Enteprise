/**
 * SA4E-461 Wave 2 — graph node ranking (IC-50, TDD §5.1.4 point 2b).
 *
 * The MVP dual-engine ranking that replaces the unranked LIKE +
 * `ORDER BY label ASC` behaviour: token-overlap score with a deterministic
 * tie-break chain. Shared by the hybrid GraphLeg (memory module) AND the
 * `kb_graph_query` tool handler — ONE source of truth, no drift between the
 * tool surface and the retrieval leg (BR-W2-10 description sync depends on
 * the tool returning what the description promises: ranked results).
 *
 * Why in-app ranking (SA decision): `graph_nodes` has no FTS virtual table;
 * adding one + triggers is a schema change outside the Wave 2 budget. This
 * ranking is engine-agnostic (identical results on SQLite and PostgreSQL)
 * and testable with golden rankings. An FTS/ranking table is a documented
 * future upgrade — NOT Wave 2 (O1).
 */

/** A graph node with its computed rank score. */
export interface RankedNode {
  id: string;
  label: string;
  score: number;
}

/** A rankable node input — the handler + the leg both feed GraphNode shape. */
export interface RankableNode {
  id: string;
  label: string;
}

/**
 * Rank nodes against the query — token-overlap score
 * `|queryTokens ∩ labelTokens| / |queryTokens|`, tie-break chain:
 * exact label match first, then label length ascending, then id ascending
 * (deterministic — parity assertions cannot flake between engines).
 *
 * An empty query scores everything 0 — the tie-break chain still orders the
 * results deterministically (label length, then id).
 */
export function rankNodes(query: string, nodes: ReadonlyArray<RankableNode>): RankedNode[] {
  const queryTokens = tokenize(query);
  const exact = query.trim().toLowerCase();
  const scored = nodes.map((node) => {
    const labelTokens = tokenize(node.label);
    const overlap = queryTokens.size === 0 ? 0 : countOverlap(queryTokens, labelTokens);
    const score = queryTokens.size === 0 ? 0 : overlap / queryTokens.size;
    return {
      id: node.id,
      label: node.label,
      score,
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
