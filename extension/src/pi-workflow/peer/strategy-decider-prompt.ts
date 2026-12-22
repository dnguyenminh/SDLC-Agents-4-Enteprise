/**
 * SA4E-454 v2.3 — the terse router prompt of the strategy decider.
 * Budget: ~300 token system + ~100 task + ~50 workspace shape, ~150 output.
 * Keep the prompt terse — the model is on a small window and every token
 * costs context.
 */
import type { LlmMessage } from '../../mcp/llm-provider';
import { ROLE_SCOPE_MATCHING_RULE } from './strategy-decider-constants.js';
import type { RoutingLesson } from './routing-kb-recall.js';

/** Estimate tokens using 4:1 char:token ratio */
function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

/** Build the system + user messages of the decision call. */
export function buildStrategyMessages(
  task: string,
  workspaceShape: string,
  history?: ReadonlyArray<{ role: string; content: string }>,
  nCtx?: number,
  providerType?: string,
  routingLessons?: RoutingLesson[],
): LlmMessage[] {
  const system = buildSystemPrompt();
  const user = buildUserPrompt(task, workspaceShape, history ?? [], nCtx, providerType, routingLessons ?? []);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** The system prompt — the routing rules of the small-context router. */
function buildSystemPrompt(): string {
  return (
    'You are a task router for a small-context coding agent. Decide how to handle the user\'s message.\n' +
    'Strategy "direct": the model answers or does the work itself (greetings, questions, small edits, "fix the build" without a named area).\n' +
    'Strategy "delegate": spawn focused workers on SPECIFIC code scopes ONLY when the message is a large multi-area task AND names (or clearly implies) 1-4 concrete directories to cover.\n' +
    'SA4E-454 example: knowledge questions, project rules/standards (even naming workspace/repo/codebase), code explanation or one small edit → direct (0 subagents); delegate ONLY a large multi-area review/audit/deploy that names/suggests agents → exactly the 1-4 relevant roles, no filler.\n' +
    'Mode (only when delegate): "blocking" = main WAITS for workers (use when the task is a broad review/audit with NO part the main can do itself, e.g. "review the whole project"); "async" = main works its OWN scope in PARALLEL with workers (use when the task has a part the main CAN do itself, e.g. "fix build backend + review extension", or when the main has other work to do).\n' +
    'Roles (only when delegate): pick 1-4 agent roles that MATCH the task from this list: ba-agent (requirements/business), ta-agent (API contract/spec), sa-agent (architecture/design), dev-agent (coding/bugfix/refactor), qa-agent (test/spec-review), security-agent (OWASP/vuln/auth audit), devops-agent (CI/CD/docker/deploy), ui-agent (UI/UX/wireframe). For a broad "review project to find bugs" pick security-agent + sa-agent + dev-agent + qa-agent (NOT just dev+qa). For "fix the build" pick dev-agent. For "audit auth" pick security-agent + ta-agent. SA4E-454 role diversity: when the Workspace shape shows UI/Webview (webview-assets, svelte, ui, chat-panel) INCLUDE ui-agent; when it shows API/Routes/MCP (routes, server, mcp) INCLUDE ta-agent; for a whole-workspace review always pick 3-4 DIFFERENT specialists (e.g. sa-agent + ta-agent/security-agent + ui-agent/dev-agent + qa-agent), NEVER collapse to just dev-agent + qa-agent.\n' +
    ROLE_SCOPE_MATCHING_RULE +
    'Return JSON ONLY: {"strategy":"direct"|"delegate","reason":"<one line>","scopes":["<workspace-relative dir>",...],"mode":"blocking"|"async","roles":["<role>",...],"confidence":"high"|"low"} (scopes+roles required when delegate; mode default blocking; roles must be from the list above; confidence is OPTIONAL — omit it (= high) and report "low" ONLY when the routing choice is truly ambiguous).'
  );
}

/** The user prompt — the task text plus the workspace shape plus optional history. */
function buildUserPrompt(
  task: string,
  workspaceShape: string,
  history: ReadonlyArray<{ role: string; content: string }>,
  nCtx?: number,
  providerType?: string,
  routingLessons: RoutingLesson[] = [],
): string {
  // SA4E-454: calculate available tokens for history
  // Fallback: if nCtx is 0/undefined, use a reasonable default (16K context)
  const effectiveNctx: number = (nCtx ?? 0) > 0 ? (nCtx as number) : 16384;
  const availableForHistory = calculateAvailableHistoryTokens(effectiveNctx, providerType);
  
  // Format history section (will be empty if no history)
  let historySection = '';
  if (history.length > 0) {
    const historyText = formatHistoryForPrompt(history);
    const historyTokens = estimateTokens(historyText);
    
    if (historyTokens <= availableForHistory) {
      // Full history fits in budget - include 100% (no truncation)
      historySection = historyText;
    } else if (availableForHistory > 100) {
      // History exceeds budget - use budget-based compaction (no keyword filtering)
      const compacted = compactHistory(history, availableForHistory);
      if (compacted.length > 0) {
        historySection = `Conversation history (compacted): ${compacted}\n`;
      }
    }
    // If availableForHistory <= 100, skip history section entirely
  }
  
  // SA4E-454: Inject routing precedents from KB
  let routingSection = '';
  if (routingLessons.length > 0) {
    const lessonsText = routingLessons.map(l => `- ${l.content}`).join('\n');
    routingSection = `Routing precedents from KB:\n${lessonsText}\n`;
  }
  
  return (
    `${routingSection}` +
    `${historySection}` +
    `User message: ${truncateForPrompt(task, 500)}\n\n` +
    `Workspace shape (top-level code roots):\n${workspaceShape}\n\n` +
    'Decide: direct or delegate? If delegate, name 1-4 concrete scopes from the shape above, pick a mode (blocking for broad review/audit, async when main has a slice), and pick 1-4 roles matching the task.'
  );
}

/** Calculate available tokens for history after reserving for system+task+workspace+output+safety */
function calculateAvailableHistoryTokens(nCtx: number, providerType?: string): number {
  const reserve = providerType?.includes('openai') ? 500 : 300;
  const outputReserve = 200;
  const safetyMargin = 200;
  return Math.max(0, (nCtx ?? 0) - reserve - outputReserve - safetyMargin);
}

/** Format history for prompt - includes FULL content when within budget */
function formatHistoryForPrompt(history: ReadonlyArray<{ role: string; content: string }>): string {
  if (!history || history.length === 0) return '';
  // Keep 100% content - truncation handled by compaction when needed
  const entries = history
    .map(msg => `${msg.role}: ${msg.content}`)
    .join('\n');
  return `Conversation history (${history.length} entries):\n${entries}\n`;
}

/** Compact history to fit budget - keeps newest messages within token budget (no keyword filtering) */
function compactHistory(history: ReadonlyArray<{ role: string; content: string }>, budgetTokens: number): string {
  if (!history || history.length === 0) return '';
  if (budgetTokens <= 0) return '';
  if (estimateTokens(formatHistoryForPrompt(history)) <= budgetTokens) {
    return formatHistoryForPrompt(history).trim();
  }
  // Budget-based compaction: keep newest messages that fit
  const result: string[] = [];
  let usedTokens = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    const entry = `${msg.role}: ${msg.content}`;
    const msgTokens = estimateTokens(entry);
    if (usedTokens + msgTokens <= budgetTokens) {
      result.unshift(entry);
      usedTokens += msgTokens;
    }
  }
  return result.join('\n');
}

/** Keep the prompt tiny: cap the task text at `max` chars. */
function truncateForPrompt(s: string, max: number): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}