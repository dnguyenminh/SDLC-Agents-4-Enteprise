/**
 * ToolSearchService — abstraction for semantic tool search.
 * DIP fix: OrchestrationModule depends on this interface, not on MemoryModule internals.
 * Implementation (MemoryToolSearchService) is wired at startup via registry.
 */

export interface ToolSearchResult {
  name: string;
  description: string;
  schema: Record<string, unknown>;
  score: number;
}

export interface ToolSearchService {
  /**
   * Search available tools by semantic query, returning top-k results sorted
   * by score. SA4E-461 IC-51 (AC2.7): when `threshold` is provided, results
   * scoring BELOW it are filtered out BEFORE the top-k slice — the declared
   * threshold is honoured, never silently ignored.
   */
  search(query: string, topK: number, threshold?: number): Promise<ToolSearchResult[]>;
}
