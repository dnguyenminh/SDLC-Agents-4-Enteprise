/**
 * SA4E-445 v2.6 — `worker_findings_recall` peer tool.
 *
 * Lets a coordinator pull ONLY the worker findings it needs from the KB
 * (LLM-selected, char-bounded) instead of receiving every raw dump in its
 * prompt. Bound to the calling tab: it can only read its own session's index.
 *
 * SA4E-445 fix #9 (c): the calls of one session are capped host-side
 * (recall-budget.ts) — after the arguments are validated, BEFORE the KB is
 * read, so an exhausted session never pays for another round trip.
 */
import type { PeerBus } from './bus.js';
import type { PeerToolDefinition } from './tools.js';
import type { BriefLlm } from './subagent-prompt.js';
import { recallWorkerFindings } from './worker-findings-recall.js';
import { WORKER_FINDINGS_RECALL_TOOL } from '../session-host/worker-findings-types.js';
import { RecallArgsSchema, RecallParams, recallCharsTierFor } from './worker-findings-tool-params.js';
import { getSessionHostGatewayContext } from './session-gateway.js';
import { consumeRecallCall, type RecallBudgetState } from './recall-budget.js';

/** Hint shown to the coordinator once its recall budget is spent. */
const RECALL_BUDGET_HINT =
  'STOP CALLING ANY TOOLS (do NOT call peer_send, execute_dynamic_tool, or worker_findings_recall). ' +
  'Write the final synthesized report NOW using the findings already recalled above.';

/** MCP-style text result (same shape as the other peer tools). */
function textResult(result: unknown): unknown {
  return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], details: result };
}

/** Error envelope returned when the session already spent its whole budget. */
function budgetExhausted(budget: RecallBudgetState): unknown {
  return {
    error: {
      code: 'RECALL_BUDGET_EXHAUSTED',
      message: `Recall budget exhausted: ${budget.used} of ${budget.limit} calls used for this session.`,
    },
    details: { used: budget.used, limit: budget.limit, hint: RECALL_BUDGET_HINT },
  };
}

/** Run one recall: validate the arguments, account the budget, then read the KB. */
async function executeRecall(callerTabId: string, bus: PeerBus, params: unknown, llm?: BriefLlm): Promise<unknown> {
  const parsed = RecallArgsSchema.safeParse(params ?? {});
  if (!parsed.success) {
    return textResult({ error: { code: 'PEER_010', message: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}` } });
  }
  const budget = consumeRecallCall(callerTabId);
  if (!budget.allowed) return textResult(budgetExhausted(budget));
  const entry = bus.deps.registry.getEntry(callerTabId);
  const workspaceRoot = entry?.workspaceRoot ?? '';
  // SA4E-454 dot 8: clamp maxChars to the CALLER's context-window tier
  // (registry first, captured gateway context fallback) — ≤16K keeps the old
  // 2000/6000, 128K cloud allows up to 32000. Missing maxChars → tier default.
  const tier = recallCharsTierFor(entry?.nCtxDetected ?? getSessionHostGatewayContext()?.nCtxDetected);
  const maxChars = Math.min(parsed.data.maxChars ?? tier.defaultChars, tier.maxChars);
  try {
    return textResult(await recallWorkerFindings({ sessionId: callerTabId, workspaceRoot, ...parsed.data, maxChars }, llm));
  } catch (err) {
    return textResult({ error: { code: 'KB_UNAVAILABLE', message: `Recall failed: ${(err as Error).message}` } });
  }
}

/**
 * Build the recall tool for one calling tab.
 * @param callerTabId - Coordinator tab (its session index is the only one readable)
 * @param bus - Peer bus (resolves the caller's workspace root)
 * @param llm - Selector model; undefined → plain excerpts (flagged in the result)
 */
export function buildWorkerFindingsRecallTool(callerTabId: string, bus: PeerBus, llm?: BriefLlm): PeerToolDefinition {
  return {
    name: WORKER_FINDINGS_RECALL_TOOL,
    label: 'Recall worker findings',
    description:
      'Recall worker findings stored in the KB for THIS session. Ask a focused question; an LLM returns only the ' +
      'relevant parts (file:line, symptom, root cause, verdicts) within maxChars. Use the ids from the findings index.',
    parameters: RecallParams,
    promptSnippet: 'Recall only the worker findings you need (by question) from the KB',
    promptGuidelines: [
      'Worker findings are NOT in your prompt — only an index of KB ids. Call worker_findings_recall to read them.',
      'Ask narrow questions (one scope or one bug class at a time) to keep your context small.',
    ],
    execute: async (_id: string, params: unknown) => executeRecall(callerTabId, bus, params, llm),
  };
}
