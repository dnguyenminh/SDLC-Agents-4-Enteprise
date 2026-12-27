/** SA4E-462 — dependency seams of the EnoughContextLoop actions (split out for the 200-line gate). */
import type { ScopeContext } from '../models.js';
import type { EnoughContextEvaluator } from './EnoughContextEvaluator.js';
import type { ContextAssembler } from './ContextAssembler.js';
import type { LLMClient } from './LLMClient.js';
import type { RetrievedContextSegment } from './types.js';

export interface LoopActionDeps {
  evaluator: EnoughContextEvaluator;
  assembler: ContextAssembler;
  llm: LLMClient | null;
  /** Action 1 — KnowledgeService thread history (TC-312). */
  memoryFn?: (
    query: string, sessionId: string | undefined, scopeCtx: ScopeContext,
    current?: readonly RetrievedContextSegment[],
  ) => Promise<RetrievedContextSegment[]>;
  /** Action 2 — Wave-3 reranker seam (SA4E-469), heuristic fallback inside. */
  rerankFn?: (segments: RetrievedContextSegment[], query: string) => Promise<RetrievedContextSegment[]>;
  /** Action 3 — tighten metadata filters (never weakens isolation, TC-103). */
  filterFn?: (segments: RetrievedContextSegment[], query: string) => Promise<RetrievedContextSegment[]>;
}

