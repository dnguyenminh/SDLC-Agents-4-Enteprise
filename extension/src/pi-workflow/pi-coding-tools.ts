/**
 * PiCodingTools — SA4E-333 Phase 1 / SA4E-336 OS-aware shell.
 * Builds workspace-aware systemPrompt + file tools from pi-coding-agent.
 * SRP: only tool/systemPrompt construction, no engine logic.
 */
import { debugLog } from '../debug-logger';
import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core';
import { createWorkspaceInfoTool } from './workspace-info-tool.js';
import { withNotFoundHint } from './not-found-hint.js';
import { createPowerShellToolSafe, isWindows } from './shell-tool-factory.js';
import {
  isInternalFindLine, isInternalGrepLine, withoutInternalDirs,
} from './pi-coding-tools-internal.js';

export const BASH_DIALECT_NOTE =
  'Shell is Bash (POSIX) — use ls (never `dir /b`), forward-slash paths. ' +
  'Prefer the dedicated ls/read/grep/find tools over bash for file exploration. ';

export function withBashDialectHint<T extends AgentTool>(tool: T): T {
  if (!tool.description || tool.description.includes('Shell is Bash (POSIX)')) return tool;
  return { ...tool, description: BASH_DIALECT_NOTE + tool.description };
}

const BASE_PROMPT_LINES: readonly string[] = [
  'You are running inside the SDLC Agents VS Code extension chat.',
  'Always resolve relative file paths against the workspace root above.',
  'When asked where you are / workspace path, answer with the workspace root verbatim.',
  'Work autonomously in one go: explore with your tools and finish the task instead of narrating plans.',
  'Ask the user a question ONLY when blocked (missing credentials, ambiguous destructive action, genuinely unclear scope).',
  'Never ask scoping questions when the request already states the scope (e.g. "review the whole repo" means the whole workspace).',
  'ALWAYS build absolute paths from the exact Workspace root above — never guess the drive letter.',
  'If a path does not exist, list the PARENT folder and copy exact names — never guess deeper nested paths by hand; for files use read, for folders use ls.',
  'If a tool result includes "Did you mean", use that exact path on the next call instead of retrying the old one.',
  'For exploration/review tasks, call get_workspace_info first to see the real layout.',
  'NEVER paste shell commands for the user to run — always EXECUTE them yourself with your tools.',
];

/**
 * SA4E-445 item 6 — ONE merged code-intelligence + diagnostic-first block.
 *
 * The previous `CODE_INTELLIGENCE_3TIER_LINES` + `DIAGNOSTIC_FIRST_LINES`
 * pair repeated the same 3-tier guidance twice (get_repo_map / search_symbols
 * / get_file_skeleton / read_code_block / run diagnostics first), spending
 * static tokens on duplication. Merged into a single concise block that keeps
 * every rule (ground → navigate → diagnose → evidence → dynamic tools →
 * not-found) with no loss of meaning.
 */
const CODE_INTELLIGENCE_LINES: readonly string[] = [
  'MANDATORY 3-TIER CODE INTELLIGENCE RULES + DIAGNOSTIC-FIRST FOR REVIEWS/AUDITS:',
  '1. Ground: ALWAYS call get_repo_map + mem_search / get_curated_context FIRST (1-2 calls) for architecture and known KB issues — never crawl folders.',
  '2. Navigate: use code_search and search_symbols to pinpoint functions, classes, interfaces; get_file_skeleton for structure (NEVER read whole large files); query_call_graph for caller/callee.',
  '3. Diagnose: run tsc / lint / test ONCE or TWICE via shell/sandbox_exec (real compiler output pinpoints failing files+lines in seconds); read_code_block ONLY the reported ranges (max 50 lines). Never repeat diagnostics.',
  '4. Evidence: base findings ONLY on real source (src/, backend/, extension/) + compiler/test output — never root scratchpad (audit*.json, PROJECT-REVIEW-*.md) or documents/ STATUS/quality-gate files.',
  '5. Dynamic tools: find_tools to discover, execute_dynamic_tool to run (Jira, design gate, draw.io, export).',
  '6. ENOENT / "Did you mean" / not-found path: never repeat it — use the suggestion or check the parent once, then move on.',
];

/** Shared system-prompt guidance (OS-independent). */
function sharedPromptLines(normalizedRoot: string): string[] {
  return [
    `Workspace root: ${normalizedRoot || '(unknown)'}`,
    ...BASE_PROMPT_LINES,
    ...CODE_INTELLIGENCE_LINES,
  ];
}

/** OS-aware system prompt (SA4E-336): PowerShell dialect on win32, bash on non-win32. */
export function buildWorkspaceSystemPrompt(workspaceRoot: string): string {
  const normalized = (workspaceRoot || '').replace(/\\/g, '/');
  const shared = sharedPromptLines(normalized);
  if (isWindows()) {
    return [
      ...shared,
      'The shell tool is Windows PowerShell (pwsh).',
      'Use PowerShell cmdlets (Get-ChildItem/Get-Content/Test-Path) or their aliases (ls/cat/dir all work).',
      'Windows paths work as-is (c:\\... or c:/...) — no translation needed.',
    ].join('\n');
  }
  return [
    ...shared,
    'The shell tool is Bash (POSIX).',
    'Use forward slashes: ls not dir /b.',
    'Paths: /c/... instead of c:\\...',
  ].join('\n');
}

const PATH_TOOLS = new Set(['read', 'ls', 'find', 'grep', 'edit']);

/** SA4E-445: default result cap injected into find calls (model may override). */
export const DEFAULT_FIND_RESULT_LIMIT = 200;

/**
 * SA4E-445 — inject a bounded default `limit` into find calls that omit one.
 * The upstream default (1000 results ≈ 5K tokens) can single-handedly trip a
 * 16K worker's headroom guard; the tool's own "limit reached" notice tells the
 * model to refine or pass a larger limit when it really needs more.
 */
export function withDefaultFindLimit<T extends AgentTool>(tool: T, defaultLimit = DEFAULT_FIND_RESULT_LIMIT): T {
  const execute = tool.execute;
  const wrapped = async (
    toolCallId: string,
    params: never,
    signal?: AbortSignal,
    onUpdate?: never,
  ): Promise<AgentToolResult<unknown>> => {
    const p = (params ?? {}) as Record<string, unknown>;
    const bounded = typeof p.limit === 'number' ? params : ({ ...p, limit: defaultLimit } as never);
    return (execute as (...a: unknown[]) => Promise<AgentToolResult<unknown>>)(
      toolCallId,
      bounded,
      signal,
      onUpdate,
    );
  };
  return { ...tool, execute: wrapped as T['execute'] };
}

function buildShellTool(m: typeof import('@earendil-works/pi-coding-agent'), workspaceRoot: string): AgentTool | null {
  if (isWindows()) return createPowerShellToolSafe(m, workspaceRoot);
  const bash = m.createBashTool(workspaceRoot) as unknown as AgentTool;
  return withBashDialectHint(bash);
}

/** SA4E-445 A7: the tools whose results must hide the internal metadata. */
function hideInternalMetadata(tools: AgentTool[]): AgentTool[] {
  return tools.map((t) => {
    if (t.name === 'grep') return withoutInternalDirs(t, isInternalGrepLine);
    if (t.name === 'find') return withoutInternalDirs(t, isInternalFindLine);
    return t;
  });
}

/** Create all built-in coding tools bound to workspaceRoot. Returns [] on failure (never throws). */
export async function createWorkspaceTools(workspaceRoot: string): Promise<AgentTool[]> {
  if (!workspaceRoot) return [];
  try {
    const m = await import('@earendil-works/pi-coding-agent');
    const tools = buildWorkspaceToolList(m, workspaceRoot);
    debugLog(`[PiCodingTools] bound ${tools.length} tools to ${workspaceRoot}`);
    return tools;
  } catch (err) {
    debugLog(`[PiCodingTools] create tools failed (non-fatal): ${(err as Error).message}`);
    return [];
  }
}

/** The built-in tools of the workspace, with the find limit / path hint / internal filter applied. */
function buildWorkspaceToolList(
  m: typeof import('@earendil-works/pi-coding-agent'), workspaceRoot: string,
): AgentTool[] {
  const shellTool = buildShellTool(m, workspaceRoot);
  const core = [
    m.createReadTool(workspaceRoot), m.createWriteTool(workspaceRoot), m.createEditTool(workspaceRoot),
    shellTool, m.createGrepTool(workspaceRoot), m.createFindTool(workspaceRoot), m.createLsTool(workspaceRoot),
  ].filter(Boolean) as unknown as AgentTool[];
  // SA4E-445: find defaults to 1000 results — ONE such call measured ~5K
  // tokens, instantly tripping the 16K worker's 70% headroom guard. Inject a
  // sane default; the model can still pass an explicit limit.
  const bounded = core.map((t) => (t.name === 'find' ? withDefaultFindLimit(t) : t));
  const hinted = bounded.map((t) => (PATH_TOOLS.has(t.name) ? withNotFoundHint(t, workspaceRoot) : t));
  // SA4E-445 A7: grep/find must never expose `.pi/` (transcripts) or
  // `.code-intel*` (the index) — the worker read them as project source.
  return [...hideInternalMetadata(hinted), createWorkspaceInfoTool(workspaceRoot)];
}
