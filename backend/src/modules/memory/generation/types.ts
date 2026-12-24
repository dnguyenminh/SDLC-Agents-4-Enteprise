/**
 * Generation module shared types — SA4E-462 (TDD §3.2, §3.7, §5.1, §6.1, §7.1).
 *
 * The generation boundary consumes Wave 2 `ContextSegment`s (TDD §6.1): every
 * segment carries `source {source_file, page_or_heading, chunk_id, entry_id}`.
 * The query is DATA in the prompt (TDD §7.3); the projectId comes ONLY from
 * the authenticated context — never from a request body.
 */
import type { ContextSegment } from '../engine/hybrid/types.js';
import { TokenBudgetManager } from '../../../engine/context/token-budget-manager.js';

/** Wave 2 packaged context segment — the generation input contract. */
export type RetrievedContextSegment = ContextSegment;

export type LoopAction = 'memory' | 'rerank' | 'filter' | 'rewrite';
export type TerminationReason = 'sufficient' | 'max_rounds' | 'token_budget' | 'all_actions_failed';

export type GenerationErrorCode =
  | 'GENERATION_TIMEOUT' | 'LLM_UNAVAILABLE'
  | 'NOT_ENOUGH_CONTEXT' | 'ALL_ROUNDS_FAILED' | 'TOKEN_BUDGET_EXCEEDED'
  | 'PROJECT_CONTEXT_REQUIRED' | 'ISOLATION_VIOLATION'
  | 'RAG_GENERATION_FAILED' | 'GENERATION_DISABLED' | 'INVALID_QUERY'
  | 'QUERY_TOO_LONG' | 'RATE_LIMITED';

/** HTTP status per error code (TDD §3.7 matrix + §6.4 refinement). */
export const ERROR_HTTP_STATUS: Readonly<Record<GenerationErrorCode, number>> = {
  GENERATION_TIMEOUT: 504,
  LLM_UNAVAILABLE: 503,
  NOT_ENOUGH_CONTEXT: 200,
  ALL_ROUNDS_FAILED: 200,
  TOKEN_BUDGET_EXCEEDED: 200,
  PROJECT_CONTEXT_REQUIRED: 400,
  ISOLATION_VIOLATION: 403,
  RAG_GENERATION_FAILED: 500,
  GENERATION_DISABLED: 503,
  INVALID_QUERY: 400,
  QUERY_TOO_LONG: 413,
  RATE_LIMITED: 429,
};

/** Fail-LOUD generation error — carries the contract code (TDD §3.7). */
export class GenerationError extends Error {
  constructor(readonly code: GenerationErrorCode, message: string) {
    super(message);
    this.name = 'GenerationError';
  }
  get httpStatus(): number { return ERROR_HTTP_STATUS[this.code] ?? 500; }
}

/** TDD §3.2 — request. `projectId` is stamped from auth by the transport. */
export interface GenerateRequest {
  query: string;
  projectId: string;
  actor: string;
  sessionId?: string;
  /** In-process extension-agent path (TDD §6.1) — pre-packaged Wave 2 segments. */
  segments?: RetrievedContextSegment[];
  options?: GenerateOptions;
}

export interface GenerateOptions {
  maxTokens?: number;
  temperature?: number;
  loopRounds?: number;
  /** OI-07 async job path (TDD §4.1 generation_jobs). */
  async?: boolean;
  /** FR-07 SSE streaming (TDD §5.1). */
  stream?: boolean;
}

export interface Citation {
  index: number;
  entryId: number;
  chunkId?: number | null;
  sourceFile?: string | null;
  page?: number | null;
  /** Verbatim from the segment (normalized whitespace — TDD §3.6). */
  quote: string;
  /** `file#page/heading, chunk N` — verify against the corpus (TC-406). */
  context: string;
}

export interface RefusalDetail {
  code: 'NOT_ENOUGH_CONTEXT' | 'ALL_ROUNDS_FAILED' | 'TOKEN_BUDGET_EXCEEDED' | 'OUTPUT_BLOCKED';
  message: string;
  evaluatorScore: number;
  suggestion?: string;
}

/** TDD §3.2 loop trace — one entry per loop round. */
export interface LoopRound {
  round: number;
  evaluatorScore: number;
  action: 'ACCEPT' | 'RETRY' | 'REFUSE';
  tokensUsed: number;
}

/** One loop/evaluation log entry (STC TC-002/TC-003 shape). */
export interface LoopLogEntry {
  round: number;
  action: LoopAction | 'evaluate';
  reason: string;
  tokens_used: number;
  sufficient: boolean;
}

/** The sufficiency verdict (TDD §6.2 JSON + §3.4 heuristic score). */
export interface SufficiencyEvaluation {
  sufficient: boolean;
  reason: string;
  missing_info: string;
  score: number;
  tokens_used: number;
  evaluation_failed?: boolean;
}

export interface InvalidCitation { marker: string; entryId?: number; reason: string; }

/** TDD §5.1 — the unified response (TDD shape + STC refusal fields). */
export interface GenerateResponse {
  success: boolean;
  answer?: string;
  refusal?: boolean;
  refusal_detail?: RefusalDetail;
  reason?: string;
  attempted_actions?: LoopAction[];
  rounds_executed?: number;
  citations?: Citation[];
  loop_log?: LoopLogEntry[];
  loopTrace?: LoopRound[];
  answer_id?: string;
  cache_hit?: boolean;
  /** Non-fatal citation/validation warnings surfaced with the answer (TC-209). */
  warnings?: string[];
  latencyMs: number;
}

/** TDD §7.1 — feature flags of the generation pipeline. */
export interface GenerationConfig {
  enabled: boolean;
  loopMaxRounds: number;
  loopTokenBudget: number;
  evaluatorThreshold: number;
  cacheTtlSeconds: number;
  llmTimeoutMs: number;
  llmMaxRetries: number;
  streamingEnabled: boolean;
}

/** TDD §6.4 — per-call LLM budgets (sufficiency 30s, generation 60s, rewrite 20s). */
export const LLM_BUDGETS = {
  sufficiency: { timeoutMs: 30_000, maxRetries: 1 },
  generation: { timeoutMs: 60_000, maxRetries: 1 },
  rewrite: { timeoutMs: 20_000, maxRetries: 0 },
} as const;

function num(env: string | undefined, fallback: number): number {
  const parsed = Number(env);
  return Number.isFinite(parsed) && env !== undefined && env !== '' ? parsed : fallback;
}

function bool(env: string | undefined, fallback: boolean): boolean {
  if (env === undefined || env === '') return fallback;
  return ['true', '1', 'yes'].includes(env.toLowerCase());
}

export const DEFAULT_GENERATION_CONFIG: Readonly<GenerationConfig> = {
  enabled: bool(process.env.GENERATION_ENABLED, true),
  loopMaxRounds: num(process.env.GENERATION_LOOP_MAX_ROUNDS, 3),
  loopTokenBudget: num(process.env.GENERATION_LOOP_TOKEN_BUDGET, 2000),
  evaluatorThreshold: num(process.env.GENERATION_EVALUATOR_THRESHOLD, 0.65),
  cacheTtlSeconds: num(process.env.GENERATION_CACHE_TTL, 300),
  llmTimeoutMs: num(process.env.GENERATION_LLM_TIMEOUT_MS, 30_000),
  llmMaxRetries: num(process.env.GENERATION_LLM_MAX_RETRIES, 2),
  streamingEnabled: bool(process.env.GENERATION_STREAMING_ENABLED, true),
};

/**
 * AC3.8: the ONE token estimator (TokenBudgetManager, ~3 chars/token) — the
 * generation path no longer keeps its own char/4 copy, which under-estimated.
 * @param text - the text to measure (null-safe)
 * @returns the estimated token count
 */
export function estimateTokens(text: string): number {
  return TokenBudgetManager.estimateTokens(text ?? '');
}

/**
 * Clamp request options to the server config (TDD §7.3: max_rounds ≤ 5,
 * budget ≤ 16000; TC-403: negative rounds → 0, never an infinite loop).
 */
export function clampLoopOptions(rounds: number | undefined, budget: number | undefined): {
  maxRounds: number; tokenBudget: number;
} {
  const requestedRounds = rounds ?? DEFAULT_GENERATION_CONFIG.loopMaxRounds;
  const maxRounds = Math.max(0, Math.min(requestedRounds, 5));
  const requestedBudget = budget ?? DEFAULT_GENERATION_CONFIG.loopTokenBudget;
  const tokenBudget = Math.max(0, Math.min(requestedBudget, 16_000));
  return { maxRounds, tokenBudget };
}
