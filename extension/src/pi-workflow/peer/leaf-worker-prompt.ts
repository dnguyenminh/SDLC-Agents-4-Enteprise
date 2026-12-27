/**
 * SA4E-445 Z1 — the LEAF WORKER system prompt (<= 600 chars).
 *
 * Evidence (transcript `14-00-31-412`, tab `dae4bff9`): the 16K leaf worker
 * received the FULL workspace prompt (2.460 chars) + the persona body
 * (4.794 chars) = 7.276 chars / 1.718 tokens of static context BEFORE its
 * first tool call. It also demanded tools the worker does NOT have
 * (`get_repo_map`, `sandbox_exec`) and carried the whole OOP "Design
 * Patterns" table. This prompt keeps ONLY what a leaf reviewer needs.
 */

/** The one-line focus of each review role (what to look for). */
const ROLE_FOCUS: Record<string, string> = {
  'dev-agent': 'logic bugs, null/error handling, async races, API contract drift',
  'qa-agent': 'vacuous assertions, missing edge cases, flaky or tautological tests',
  'security-agent': 'auth/authz gaps, injection, secret handling, unsafe deserialization',
};

/** The default focus when the role is unknown. */
const DEFAULT_FOCUS = 'concrete defects in the assigned scope only — report only what you verified';

/**
 * SA4E-445 Z1/BB2 — the custom PREAMBLE of a leaf worker.
 *
 * Pi SDK 1.5.0: setting `systemPrompt` (customPrompt) REPLACES the default
 * preamble AND suppresses the `tools` / `rules` / `docs` sections — measured
 * on the real transcript: 126 + 905 + 3.388 + 1.278 = 5.697 chars / ~1.387
 * tokens. This preamble keeps the two behavioural rules the default preamble
 * carried (autonomy + no plan-only answers) in ~275 chars.
 *
 * BB2: the old wording ("Your FIRST action MUST be a tool call") CONFLICTED
 * with the synthesis turn (the tools are locked there): 7/16 workers called
 * `read_code_block` on the forced report turn instead of writing the report.
 */
export const LEAF_WORKER_PREAMBLE = [
  'You are a read-only review agent inside the SDLC extension.',
  'During exploration, make a tool call first (never stop at a plan); work autonomously in one go.',
  'When told to write your FINAL report (no tools), output it immediately.',
  'Ask ONLY when truly blocked.',
  // SA4E-454 dot 8.5.1 Muc 1 (live dfbfb54d: 0/8 Doers submitted a finding —
  // "read-only" was misread as "submit_finding forbidden", even a confirmed
  // LOW-severity Golden Bug was dropped):
  'Read-only = NO edits; ALWAYS submit_finding every verified defect (LOW/MEDIUM too).',
].join(' ');

/** The role focus line (never longer than one sentence). */
function roleFocus(role?: string): string {
  const key = (role ?? '').trim().toLowerCase();
  return ROLE_FOCUS[key] ?? DEFAULT_FOCUS;
}

/**
 * Build the leaf worker's system prompt.
 *
 * It MUST stay <= 600 chars and MUST NOT mention `get_repo_map`,
 * `sandbox_exec` or the design-patterns table (those tools/tables are not
 * available to a leaf worker — naming them only wastes context).
 *
 * @param workspaceRoot - The workspace root (the ONLY absolute path to trust)
 * @param role - The worker role (dev-agent / qa-agent / security-agent / …)
 * @returns The prompt text (<= 600 chars)
 */
export function buildLeafWorkerSystemPrompt(workspaceRoot: string, role?: string): string {
  const root = (workspaceRoot || '').replace(/\\/g, '/');
  return [
    `Workspace root: ${root || '(unknown)'}`,
    'You are a LEAF REVIEW WORKER (read-only). Report only defects you verified in the real source.',
    `Focus: ${roleFocus(role)}.`,
    'Resolve relative paths against the workspace root; read targeted line ranges (read_code_block).',
    // SA4E-454 dot 8.5.1 Muc 1: read-only = no EDITS — submit_finding is the
    // REQUIRED recording path for EVERY verified defect (LOW/MEDIUM included).
    'Read-only = NO edits; ALWAYS submit_finding EVERY verified defect (LOW/MEDIUM too).',
    'AGENTS.md / GEMINI.md are already in your system prompt.',
  ].join('\n');
}
