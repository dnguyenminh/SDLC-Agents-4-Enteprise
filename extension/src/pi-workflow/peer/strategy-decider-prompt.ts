/**
 * SA4E-445 v2.2 — the terse router prompt of the strategy decider.
 * Budget: ~300 token system + ~100 task + ~50 workspace shape, ~150 output.
 * Keep the prompt terse — the model is on a small window and every token
 * costs context.
 */
import type { LlmMessage } from '../../mcp/llm-provider';
import { ROLE_SCOPE_MATCHING_RULE } from './strategy-decider-constants.js';

/** Build the system + user messages of the decision call. */
export function buildStrategyMessages(task: string, workspaceShape: string): LlmMessage[] {
  const system = buildSystemPrompt();
  const user = buildUserPrompt(task, workspaceShape);
  const messages: LlmMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
  return messages;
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
    'Return JSON ONLY: {"strategy":"direct"|"delegate","reason":"<one line>","scopes":["<workspace-relative dir>",...],"mode":"blocking"|"async","roles":["<role>",...]} (scopes+roles required when delegate; mode default blocking; roles must be from the list above).'
  );
}

/** The user prompt — the task text plus the workspace shape. */
function buildUserPrompt(task: string, workspaceShape: string): string {
  return (
    `User message: ${truncateForPrompt(task, 500)}\n\n` +
    `Workspace shape (top-level code roots):\n${workspaceShape}\n\n` +
    'Decide: direct or delegate? If delegate, name 1-4 concrete scopes from the shape above, pick a mode (blocking for broad review/audit, async when main has a slice), and pick 1-4 roles matching the task.'
  );
}

/** Keep the prompt tiny: cap the task text at `max` chars. */
function truncateForPrompt(s: string, max: number): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}
