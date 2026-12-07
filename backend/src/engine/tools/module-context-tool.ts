/**
 * SA4E-445 v2.11 — `get_module_context`: 3-tier pipeline orchestrator.
 *
 * ONE call returns Tier 1 (locate) + Tier 2 (skeleton + graph + KB cards),
 * bounded to a token budget. The model decides when to drill into Tier 3
 * (read_code_block) — no prefetch.
 *
 *   Tier 1 — LOCATE:      code_search(query) → top symbols in `module`
 *   Tier 2 — CONTEXT:     code_traverse(symbol, depth=2) + mem_search(module=...)
 *   Tier 3 — DRILL-DOWN:  read_code_block (NOT included here — caller's choice)
 *
 * Output shape:
 *   { module, symbol, intent, located: [...], graph: [...], cards: [...],
 *     tokensUsed, budgetExhausted }
 *
 * The three tiers live in `module-context-tiers.ts` (BR-18 file-size split).
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { QueryLayer } from '../query/query-layer.js';
import { expandGraph, locateSymbols, pullKbCards } from './module-context-tiers.js';
import { validateToolOutput, ModuleContextResultSchema } from './tool-output-schemas.js';
import pino from 'pino';

// Re-export the output contract so callers/tests can import it from the tool.
export { ModuleContextResultSchema };

const logger = pino({ name: 'module-context-tool' });

/** Hard cap on the tool's output (tokens) — protects the 16K window. */
const DEFAULT_TOKEN_BUDGET = 3000;
const MAX_TOKEN_BUDGET = 4000;

export interface ModuleContextResult {
  module: string;
  symbol?: string;
  intent?: string;
  /** Tier 1 — top symbols in the module (name + file). */
  located: Array<{ name: string; kind: string; file: string; line?: number }>;
  /** Tier 2 — graph neighbors of the resolved symbol (callers/callees, depth 2). */
  graph: Array<{ node: string; edge: string; direction: 'out' | 'in' }>;
  /** Tier 2 — module-scoped KB rule cards (severity-ordered). */
  cards: Array<{ id: number; summary: string; type: string; severity?: string }>;
  /** True when the token budget was reached before all tiers completed. */
  budgetExhausted: boolean;
  tokensUsed: number;
}

/** Input schema (MCP). */
export const MODULE_CONTEXT_TOOL_DEFINITION = {
  name: 'get_module_context',
  description:
    'SA4E-445 v2.11 — 3-tier module context: locate top symbols in a module, ' +
    'expand the call graph (depth 2) and pull module-scoped KB rule cards. ' +
    'ONE call, bounded to a token budget. Use this instead of ls + read_code_block ' +
    'when reviewing or modifying a module. Drill into specific lines with read_code_block after.',
  inputSchema: {
    type: 'object',
    properties: {
      module: { type: 'string', description: "Module path, e.g. 'backend/src/admin'. Prefix match." },
      symbol: { type: 'string', description: 'Optional symbol to center the graph on (e.g. "UserService.list").' },
      intent: { type: 'string', enum: ['explain', 'modify', 'debug', 'test'], description: 'Optional intent (adjusts graph direction).' },
      token_budget: { type: 'number', description: `Max tokens for the response (default ${DEFAULT_TOKEN_BUDGET}, max ${MAX_TOKEN_BUDGET}).` },
    },
    required: ['module'],
  },
} as const;

/**
 * Handle `get_module_context`.
 * @param args  - { module, symbol?, intent?, token_budget? }
 * @param adapter - DB adapter (code + KB)
 * @param queryLayer - code symbol search
 * @param workspace - workspace root (for traverse)
 * @param projectId - tenant
 */
export async function handleGetModuleContext(
  args: Record<string, unknown>,
  adapter: DatabaseAdapter,
  queryLayer: QueryLayer,
  workspace: string,
  projectId?: string,
): Promise<string> {
  const module_ = (args.module as string) ?? '';
  if (!module_) return JSON.stringify({ error: 'module is required' });
  const intent = (args.intent as string) || 'explain';
  const tokenBudget = Math.min(
    Math.max(Number(args.token_budget) || DEFAULT_TOKEN_BUDGET, 500),
    MAX_TOKEN_BUDGET,
  );

  const result: ModuleContextResult = {
    module: module_,
    symbol: (args.symbol as string) || undefined,
    intent,
    located: [],
    graph: [],
    cards: [],
    budgetExhausted: false,
    tokensUsed: 0,
  };

  // ── TIER 1 — LOCATE ──────────────────────────────────────────────
  result.located = await locateSymbols(queryLayer, module_, projectId);

  // ── TIER 2a — GRAPH (call graph around the centered symbol) ──────
  if (result.symbol) {
    result.graph = await expandGraph(adapter, workspace, result.symbol, intent, projectId);
  }

  // ── TIER 2b — KB CARDS (module-scoped rule cards) ────────────────
  result.cards = await pullKbCards(adapter, module_, projectId);

  // ── BUDGET CHECK ──────────────────────────────────────────────────
  result.tokensUsed = estimateTokens(result);
  if (result.tokensUsed > tokenBudget) {
    result.budgetExhausted = true;
    // Trim to fit: drop graph first (highest token density), then cards.
    trimToFit(result, tokenBudget);
  }

  return serializeResult(result);
}

/** Validate the result envelope, then serialise — or return SCHEMA_INVALID. */
function serializeResult(result: ModuleContextResult): string {
  const check = validateToolOutput('get_module_context', result);
  if (!check.ok) {
    logger.error({ err: check.error }, '[get_module_context] output schema invalid');
    return JSON.stringify({ error: { code: 'SCHEMA_INVALID', message: check.error } });
  }
  return JSON.stringify(result, null, 2);
}

/** Rough token estimate (~4 chars/token). */
function estimateTokens(result: ModuleContextResult): number {
  const serialized = JSON.stringify(result);
  return Math.ceil(serialized.length / 4);
}

/** Trim to fit the budget: drop graph nodes first, then cards. */
function trimToFit(result: ModuleContextResult, budget: number): void {
  while (estimateTokens(result) > budget && result.graph.length > 0) {
    result.graph.pop();
  }
  while (estimateTokens(result) > budget && result.cards.length > 0) {
    result.cards.pop();
  }
  // Last resort: truncate located list.
  while (estimateTokens(result) > budget && result.located.length > 0) {
    result.located.pop();
  }
}
