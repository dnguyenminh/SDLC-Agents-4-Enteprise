/**
 * EnoughContextLoop — bounded refinement controller (SA4E-462, TDD §3.5, §6.3).
 * Per round the enabled actions run in priority order until one changes the
 * context, then the context is re-evaluated. Dual limits: max rounds (config —
 * TC-304) + token budget checked BEFORE every action (TC-215). Failures are
 * fail-soft: log + continue (TC-214).
 */
import type { ScopeContext } from '../models.js';
import type { EnoughContextEvaluator } from './EnoughContextEvaluator.js';
import type { ContextAssembler } from './ContextAssembler.js';
import type { LLMClient } from './LLMClient.js';
import type {
  LoopAction, LoopLogEntry, LoopRound, RetrievedContextSegment,
  SufficiencyEvaluation, TerminationReason,
} from './types.js';
import { estimateTokens, LLM_BUDGETS } from './types.js';
import { buildQueryRewritePrompt } from './PromptBuilder.js';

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

export interface LoopConfig {
  maxRounds: number;
  tokenBudget: number;
  enabledActions: readonly LoopAction[];
  /** Optional conversation session — drives the memory loop action (TC-312). */
  sessionId?: string;
}

export interface LoopOutcome {
  terminated: TerminationReason;
  exhausted: boolean;
  context: RetrievedContextSegment[];
  rounds: LoopRound[];
  log: LoopLogEntry[];
  attemptedActions: LoopAction[];
  tokensUsed: number;
  finalEvaluation: SufficiencyEvaluation;
}

/** Mutable per-run state (kept internal to the loop). */
interface LoopState {
  query: string;
  scopeCtx: ScopeContext;
  config: LoopConfig;
  context: RetrievedContextSegment[];
  tokensUsed: number;
  log: LoopLogEntry[];
  evaluations: SufficiencyEvaluation[];
  attempted: LoopAction[];
  anyActionSucceeded: boolean;
  evaluation?: SufficiencyEvaluation;
}

export class EnoughContextLoop {
  constructor(private readonly deps: LoopActionDeps) {}

  async run(
    query: string, initialContext: RetrievedContextSegment[],
    scopeCtx: ScopeContext, config: LoopConfig,
  ): Promise<LoopOutcome> {
    const state: LoopState = {
      query, scopeCtx, config, context: initialContext, tokensUsed: 0,
      log: [], evaluations: [], attempted: [], anyActionSucceeded: false,
    };
    const evaluation = await this.evaluateRound(state, 1);
    if (evaluation.sufficient) return finish(state, 'sufficient', evaluation, false);

    let terminated: TerminationReason = 'max_rounds';
    for (let round = 1; round <= config.maxRounds; round++) {
      const acted = await this.executeRoundActions(state, round);
      if (acted === 'budget_exhausted') { terminated = 'token_budget'; break; }
      const next = await this.evaluateRound(state, round + 1);
      if (next.sufficient) { terminated = 'sufficient'; break; }
      if (round === config.maxRounds) {
        terminated = state.anyActionSucceeded ? 'max_rounds' : 'all_actions_failed';
      }
    }
    return finish(state, terminated, state.evaluation!, terminated !== 'sufficient');
  }

  /** Re-evaluate the current context — the gate is NEVER bypassed (TC-303). */
  private async evaluateRound(state: LoopState, round: number): Promise<SufficiencyEvaluation> {
    const evaluation = await this.deps.evaluator.evaluate(state.query, state.context, state.config.tokenBudget);
    state.tokensUsed += evaluation.tokens_used;
    state.evaluation = evaluation;
    state.evaluations.push(evaluation);
    state.log.push({
      round, action: 'evaluate', reason: evaluation.reason,
      tokens_used: evaluation.tokens_used, sufficient: evaluation.sufficient,
    });
    return evaluation;
  }

  /**
   * Run enabled actions (priority order) until one changes the context.
   * Budget is checked BEFORE each action (TC-215); failures continue softly.
   */
  private async executeRoundActions(state: LoopState, round: number): Promise<'acted' | 'budget_exhausted'> {
    let executed = 0;
    for (const action of state.config.enabledActions) {
      const cost = this.actionCost(action, state);
      if (state.tokensUsed + cost > state.config.tokenBudget) {
        state.log.push({ round, action, reason: 'token_budget', tokens_used: cost, sufficient: false });
        continue;
      }
      if (await this.runOneAction(state, round, action)) { executed++; break; }
    }
    if (executed > 0) return 'acted';
    return state.log.some((e) => e.round === round && e.reason === 'token_budget')
      ? 'budget_exhausted' : 'acted';
  }

  /** One §6.3 action attempt — errors are fail-soft (log + continue, TC-214). */
  private async runOneAction(state: LoopState, round: number, action: LoopAction): Promise<boolean> {
    try {
      const next = action === 'memory' ? await this.actionMemory(state)
        : action === 'rerank' ? await this.actionRerank(state)
        : action === 'filter' ? await this.actionFilter(state)
        : await this.actionRewrite(state);
      if (next.length === 0) {
        state.log.push({ round, action, reason: 'skipped_empty', tokens_used: 0, sufficient: false });
        return false;
      }
      state.context = next;
      state.attempted.push(action);
      state.anyActionSucceeded = true;
      state.log.push({ round, action, reason: 'applied', tokens_used: 0, sufficient: false });
      return true;
    } catch (err) {
      const reason = err instanceof Error ? err.message.slice(0, 64) : 'action_error';
      state.log.push({ round, action, reason, tokens_used: 0, sufficient: false });
      return false;
    }
  }

  /** Action 1 — prepend recent conversation turns (TC-312). */
  private async actionMemory(state: LoopState): Promise<RetrievedContextSegment[]> {
    if (!this.deps.memoryFn) return [];
    const history = await this.deps.memoryFn(
      state.query, state.config.sessionId, state.scopeCtx, state.context,
    );
    if (history.length === 0) return [];
    return this.deps.assembler.assemble(state.query, state.scopeCtx, [...history, ...state.context]);
  }

  /** Action 2 — rerank via the Wave-3 seam or the score fallback. */
  private async actionRerank(state: LoopState): Promise<RetrievedContextSegment[]> {
    if (this.deps.rerankFn) return this.deps.rerankFn([...state.context], state.query);
    return [...state.context].sort((a, b) => (b.content?.length ?? 0) - (a.content?.length ?? 0));
  }

  /** Action 3 — tighten metadata filters (never weakens isolation, TC-103). */
  private async actionFilter(state: LoopState): Promise<RetrievedContextSegment[]> {
    if (!this.deps.filterFn) return [];
    return this.deps.filterFn([...state.context], state.query);
  }

  /** Action 4 — LLM rewrite → re-retrieval → merge/dedupe (TC-104). */
  private async actionRewrite(state: LoopState): Promise<RetrievedContextSegment[]> {
    if (!this.deps.llm) return [];
    const rewritePrompt = buildQueryRewritePrompt(state.query, state.evaluation?.missing_info ?? '');
    const reply = await this.deps.llm.complete([{ role: 'user', content: rewritePrompt }], LLM_BUDGETS.rewrite);
    state.tokensUsed += estimateTokens(rewritePrompt) + estimateTokens(reply.content);
    const rewritten = reply.content.trim().slice(0, 500) || state.query;
    const retrieved = await this.deps.assembler.assemble(rewritten, state.scopeCtx);
    return this.deps.assembler.assemble(state.query, state.scopeCtx, [...retrieved, ...state.context]);
  }

  /** The estimated token cost of one action (checked BEFORE executing). */
  private actionCost(action: LoopAction, state: LoopState): number {
    if (action === 'memory') return estimateTokens(JSON.stringify(state.context));
    if (action === 'rewrite') return estimateTokens(buildQueryRewritePrompt(state.query, ''));
    return 0;
  }
}

/** Freeze the loop outcome with the §3.2 round trace (one entry per round). */
function finish(
  state: LoopState, terminated: TerminationReason,
  evaluation: SufficiencyEvaluation, exhausted: boolean,
): LoopOutcome {
  const rounds: LoopRound[] = state.evaluations.map((ev, i) => ({
    round: i + 1, evaluatorScore: ev.score, tokensUsed: ev.tokens_used,
    action: ev.sufficient ? 'ACCEPT' : (i < state.evaluations.length - 1 ? 'RETRY' : 'REFUSE'),
  }));
  return {
    terminated, exhausted, context: state.context, rounds, log: state.log,
    attemptedActions: [...new Set(state.attempted)],
    tokensUsed: state.tokensUsed, finalEvaluation: evaluation,
  };
}
