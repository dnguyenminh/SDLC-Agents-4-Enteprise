/**
 * SA4E-454 v2.4 — the terse router prompt of the strategy decider.
 * Budget: ~300 token system + the user's question FIRST + workspace shape,
 * then the REMAINING window shared by routing lessons + conversation history.
 *
 * SA4E-454 fix: the old `truncateForPrompt(task, 500)` hard cap silently cut
 * long questions (the part after an injected <context> block was LOST). The
 * question is now priority one — kept in FULL whenever it fits the window;
 * the <context>…</context> file-list wrapper (which duplicates the
 * workspaceShape section that is sent separately) is stripped instead of burning
 * the budget.
 */
import type { LlmMessage } from '../../mcp/llm-provider';
import { ROLE_SCOPE_MATCHING_RULE } from './strategy-decider-constants.js';
import type { RoutingLesson } from './routing-kb-recall.js';
import type { AgentCatalogEntry } from './agent-catalog.js';
import { formatAgentCatalog } from './agent-catalog.js';
import { CONTEXT_TIER_16K } from '../session-host/window-scaling-policy.js';

/**
 * Strip a leading <context>…</context> block from the task — the
 * caller-side file list it carries duplicates the `workspaceShape` section
 * that is sent separately. When stripping would leave nothing, keep the
 * original task (never return an empty question).
 */
export function stripContextWrapper(task: string): string {
  const t = String(task ?? '');
  const stripped = t.replace(/^\s*<context>[\s\S]*?<\/context>\s*/, '').trim();
  return stripped.length > 0 ? stripped : t;
}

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
  agentCatalog?: AgentCatalogEntry[],
): LlmMessage[] {
  const system = buildSystemPrompt(agentCatalog);
  const user = buildUserPrompt(task, workspaceShape, history ?? [], nCtx, providerType, routingLessons ?? []);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/** The system prompt — the routing rules of the small-context router. */
function buildSystemPrompt(agentCatalog?: AgentCatalogEntry[]): string {
  const catalogLines = agentCatalog && agentCatalog.length > 0
    ? formatAgentCatalog(agentCatalog, 400)
    : '';
  const rolesLine = catalogLines
    ? `Available agents (from workspace catalog — use their advertise + capabilities to decide):\n${catalogLines}\n` +
      'When the catalog is empty, fall back to known roles: ba-agent, ta-agent, sa-agent, dev-agent, qa-agent, security-agent, devops-agent, ui-agent, sm-agent.\n'
    : 'Roles (only when delegate): pick 1-4 agent roles that MATCH the task from this list: ba-agent (requirements/business), ta-agent (API contract/spec), sa-agent (architecture/design), dev-agent (coding/bugfix/refactor), qa-agent (test/spec-review), security-agent (OWASP/vuln/auth audit), devops-agent (CI/CD/docker/deploy), ui-agent (UI/UX/wireframe). For a broad "review project to find bugs" pick security-agent + sa-agent + dev-agent + qa-agent (NOT just dev+qa). For "fix the build" pick dev-agent. For "audit auth" pick security-agent + ta-agent. SA4E-454 role diversity: when the Workspace shape shows UI/Webview (webview-assets, svelte, ui, chat-panel) INCLUDE ui-agent; when it shows API/Routes/MCP (routes, server, mcp) INCLUDE ta-agent; for a whole-workspace review always pick 3-4 DIFFERENT specialists (e.g. sa-agent + ta-agent/security-agent + ui-agent/dev-agent + qa-agent), NEVER collapse to just dev-agent + qa-agent.\n';
  return (
    'You are a task router for a small-context coding agent. Decide how to handle the user\'s message.\n' +
    'Strategy "direct": the model answers or does the work itself (greetings, questions, small edits, "fix the build" without a named area).\n' +
    'Strategy "delegate": spawn focused workers on SPECIFIC code scopes ONLY when the message is a large multi-area task AND names (or clearly implies) 1-4 concrete directories to cover.\n' +
    'SA4E-454 example: knowledge questions, project rules/standards (even naming workspace/repo/codebase), code explanation or one small edit → direct (0 subagents); delegate ONLY a large multi-area review/audit/deploy that names/suggests agents → exactly the 1-4 relevant roles, no filler.\n' +
    'Mode (only when delegate): "blocking" = main WAITS for workers (use when the task is a broad review/audit with NO part the main can do itself, e.g. "review the whole project"); "async" = main works its OWN scope in PARALLEL with workers (use when the task has a part the main CAN do itself, e.g. "fix build backend + review extension", or when the main has other work to do).\n' +
    'accessMode (required): "read-only" = user wants analysis/review/explanation only (NO file edits); "write" = user wants to create/edit/delete/refactor files. Default "write" if omitted.\n' +
    rolesLine +
    ROLE_SCOPE_MATCHING_RULE +
    'Return JSON ONLY: {"strategy":"direct"|"delegate","reason":"<one line>","scopes":["<workspace-relative dir>",...],"mode":"blocking"|"async","roles":["<role>",...],"confidence":"high"|"low","accessMode":"read-only"|"write"} (scopes+roles required when delegate; mode default blocking; roles must be from the list above; confidence is OPTIONAL — omit it (= high) and report "low" ONLY when the routing choice is truly ambiguous; accessMode defaults to "write").'
  );
}

/** The fixed closing instruction of the user prompt. */
const DECIDE_TAIL =
  'Decide: direct or delegate? If delegate, name 1-4 concrete scopes from the shape above, pick a mode (blocking for broad review/audit, async when main has a slice), and pick 1-4 roles matching the task.';

/**
 * The user prompt: the user's question FIRST (never dropped, never ellipsised
 * — the old 500-char cap is gone), then the REMAINING window budget shared by
 * the routing lessons and the conversation history, then the workspace shape.
 */
function buildUserPrompt(
  task: string,
  workspaceShape: string,
  history: ReadonlyArray<{ role: string; content: string }>,
  nCtx?: number,
  providerType?: string,
  routingLessons: RoutingLesson[] = [],
): string {
  const effectiveNctx: number = (nCtx ?? 0) > 0 ? (nCtx as number) : CONTEXT_TIER_16K;
  const userQuestion = stripContextWrapper(task);
  const taskSection = `User message: ${userQuestion}\n\n`;
  const shapeSection = `Workspace shape (top-level code roots):\n${workspaceShape}\n\n`;
  // Total body budget (system reserve + output + safety already subtracted);
  // the question and the shape are FIXED costs — everything else shares the rest.
  const bodyBudget = calculateAvailableHistoryTokens(effectiveNctx, providerType);
  const remaining = Math.max(0, bodyBudget - estimateTokens(taskSection + shapeSection) - estimateTokens(DECIDE_TAIL));
  const lessonsSection = buildLessonsSection(routingLessons, remaining);
  const historyBudget = Math.max(0, remaining - estimateTokens(lessonsSection));
  const historySection = buildHistorySection(history, historyBudget);
  return taskSection + lessonsSection + historySection + shapeSection + DECIDE_TAIL;
}

/** Calculate the body budget: window − system reserve − output − safety. */
function calculateAvailableHistoryTokens(nCtx: number, providerType?: string): number {
  const reserve = providerType?.includes('openai') ? 500 : 300;
  const outputReserve = 200;
  const safetyMargin = 200;
  return Math.max(0, (nCtx ?? 0) - reserve - outputReserve - safetyMargin);
}

/** Build the routing-lessons section within `budgetTokens` (Σ tokens ≤ budget). */
function buildLessonsSection(lessons: RoutingLesson[], budgetTokens: number): string {
  if (!lessons || lessons.length === 0 || budgetTokens <= 0) return '';
  const header = 'Routing precedents from KB:\n';
  const lines: string[] = [];
  let used = estimateTokens(header);
  for (const lesson of lessons) {
    const line = `- ${lesson.content}\n`;
    if (used + estimateTokens(line) > budgetTokens) continue;
    lines.push(line.trimEnd());
    used += estimateTokens(line);
  }
  return lines.length > 0 ? header + lines.join('\n') + '\n' : '';
}

/** Build the history section: full text when it fits, else newest-first compaction. */
function buildHistorySection(history: ReadonlyArray<{ role: string; content: string }>, budgetTokens: number): string {
  if (!history || history.length === 0 || budgetTokens <= 100) return '';
  const historyText = formatHistoryForPrompt(history);
  if (estimateTokens(historyText) <= budgetTokens) return historyText;
  const compacted = compactHistory(history, budgetTokens);
  return compacted.length > 0 ? `Conversation history (compacted): ${compacted}\n` : '';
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
