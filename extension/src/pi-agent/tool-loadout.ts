/**
 * Role-aware tool loadout with schema-token cap — SA4E-355 Task 4 (UC-04).
 *
 * Wire-only composition (BR-11): role → tool-group mapping per FSD §3.4.4,
 * phase-based trim priority, and the OI-4 schema estimator. Core file tools
 * and the dynamic discovery pair are NEVER removed (BR-06); unknown roles
 * fail open (BR-07); a cap that cannot be met keeps the non-negotiable set
 * and hands the remainder to the budget gate (EF-1 UC-04).
 */
import { logger } from '../logger';
import type { ContextBudget } from './models/ContextBudget';
import { normalizeAgentRole } from './role-normalize';
import { estimateToolSchemaTokens, type LoadoutTool } from './tool-schema-tokens';

/** Core file tools — never dropped from any loadout (BR-06 / FSD §3.4.4). */
export const CORE_FILE_TOOLS: readonly string[] = ['read', 'write', 'edit', 'grep', 'find', 'ls'];

/** Dynamic discovery pair — never dropped (BR-06, tool-usage-dynamic pattern). */
export const DISCOVERY_TOOLS: readonly string[] = ['find_tools', 'execute_dynamic_tool'];

/** SA4E-420: 16K code-agent core engine tools (allowed across engineering roles). */
export const CORE_ENGINE_TOOLS = [
  'search_symbols',
  'get_file_skeleton',
  'read_code_block',
  'query_call_graph',
  'get_repo_map',
] as const;

/** 16K small-tier code intelligence tools allowed across MCP bridge & non-negotiable on small tier. */
export const SMALL_TIER_CODE_INTEL_TOOLS = [
  ...CORE_ENGINE_TOOLS,
  'mem_search',
  'get_curated_context',
  'code_search',
  // SA4E-445 v2.11: 3-tier module context pipeline (locate + skeleton + graph + KB cards)
  // — the small model calls ONE tool instead of ls + read_code_block + code_traverse.
  'get_module_context',
] as const;

export const SMALL_TIER_CODE_INTEL_TOOL_SET: ReadonlySet<string> = new Set(SMALL_TIER_CODE_INTEL_TOOLS);

/** Share of staticBudget reserved for tool schemas (FSD §3.4.4 schemaTokenCap). */
export const TOOL_SCHEMA_BUDGET_RATIO = 0.25;

/**
 * Role → allowed MCP tool-name prefixes (FSD §3.4.4). '*' = full set
 * (SM regression). Unknown/absent role keeps the whole pool (BR-07).
 */
export const ROLE_TOOL_PREFIXES: Record<string, readonly string[]> = {
  SM: ['*'],
  // SA4E-445 v2.7: every reviewer role can LOCATE code (code_search) - a worker
  // reviewing code without it falls back to guessing paths + whole-file reads.
  BA: ['docs_', 'mem_', 'jira_', 'code_', 'get_curated_context', 'get_module_context', ...CORE_ENGINE_TOOLS],
  SA: ['docs_', 'mem_', 'jira_', 'code_', 'drawio_', 'get_curated_context', 'get_module_context', ...CORE_ENGINE_TOOLS],
  TA: ['docs_', 'mem_', 'jira_', 'code_', 'drawio_', 'get_curated_context', 'get_module_context', ...CORE_ENGINE_TOOLS],
  DEV: ['git_', 'build_', 'code_', 'mem_', 'docs_', 'sandbox_', 'get_curated_context', 'get_module_context', ...CORE_ENGINE_TOOLS],
  DevOps: ['git_', 'build_', 'deploy_', 'pipeline_', 'code_', 'mem_', 'docs_', 'sandbox_', 'get_curated_context', 'get_module_context', ...CORE_ENGINE_TOOLS],
  QA: ['test_', 'qa_', 'jira_', 'mem_', 'code_', 'drawio_', 'sandbox_', 'get_curated_context', 'get_module_context', ...CORE_ENGINE_TOOLS],
  UI: ['docs_', 'drawio_', 'mem_', 'jira_', 'code_', 'get_curated_context'],
  Security: ['security_', 'mem_', 'code_', 'jira_', 'sandbox_', 'get_curated_context', 'get_module_context', ...CORE_ENGINE_TOOLS],
};

/** Phase → MCP prefixes preferred for that phase — trimmed last (FSD §3.4.2 step 4). */
const PHASE_PREFERRED_PREFIXES: Record<string, readonly string[]> = {
  requirements: ['jira_', 'brd_'],
  specification: ['fsd_', 'docs_', 'jira_'],
  design: ['drawio_', 'tdd_', 'docs_', ...CORE_ENGINE_TOOLS],
  'test-planning': ['test_', 'qa_', 'stp_', 'stc_'],
  implementation: ['git_', 'build_', 'code_', 'sandbox_', ...CORE_ENGINE_TOOLS],
  testing: ['test_', 'jira_', 'report_', 'sandbox_', ...CORE_ENGINE_TOOLS],
  deployment: ['deploy_', 'pipeline_', 'release_'],
};

/** Options for {@link buildSessionToolLoadout} (FSD §3.4.6). */
export interface LoadoutOptions {
  /** Pipeline role — drives the MCP tool-group filter (BR-07 fail-open). */
  role?: string;
  /** Pipeline phase — preferred tools are trimmed last (FSD §3.4.2 step 4). */
  phase?: string;
  /** Schema-token cap for the WHOLE loadout (share of staticBudget). */
  schemaTokenCap?: number;
  /** Escalation step 3 / small tier: keep only core + discovery (BR-06). */
  minimal?: boolean;
  /** Core + shell + orientation entries — never dropped. Defaults to {@link CORE_FILE_TOOLS}. */
  coreTools?: readonly LoadoutTool[];
  /** Discovery pair — never dropped. Defaults to {@link DISCOVERY_TOOLS}. */
  discoveryTools?: readonly LoadoutTool[];
  /** MCP/extension pool subject to the role filter and cap trim. */
  mcpTools?: readonly LoadoutTool[];
  /** Small Tier (<=16K): keeps SMALL_TIER_CODE_INTEL_TOOLS in non-negotiable set. */
  isSmallTier?: boolean;
}

/** Result of {@link buildSessionToolLoadout} (FSD §3.4.4). */
export interface LoadoutResult {
  /** Ordered tool-name allowlist: core → discovery → kept MCP (deduped). */
  loadout: string[];
  /** Measured schema tokens — deducted from staticBudget before gate measurement. */
  schemaTokens: number;
  /** True when the cap could not be met even at the min set (EF-1 UC-04). */
  capExceeded: boolean;
  /** True when reduced to core + discovery only (escalation step 3 / small tier). */
  minimal: boolean;
  /** SA4E-445: small-tier-protected tool names (never dropped, incl. min-loadout). */
  smallTierProtected: string[];
}

/** Derives the tool-schema token cap from the session budget (FSD §3.4.4). */
export function toolSchemaTokenCap(budget: ContextBudget): number {
  return Math.floor(budget.staticBudget * TOOL_SCHEMA_BUDGET_RATIO);
}

/** Wraps bare tool names as name-only loadout entries (OI-4 name estimate). */
export function nameTools(names: readonly string[]): LoadoutTool[] {
  return names.map((name) => ({ name }));
}

/**
 * Builds the role-aware, budget-capped tool loadout (UC-04).
 * Unknown role keeps the full pool (BR-07); minimal mode keeps only the
 * non-negotiable set (BR-06); over-cap trims the lowest phase-priority
 * tools first and logs PI_TOOL_SCHEMA_CAP when the cap is unreachable.
 */
export function buildSessionToolLoadout(options: LoadoutOptions = {}): LoadoutResult {
  const core = options.coreTools ?? nameTools(CORE_FILE_TOOLS);
  const discovery = options.discoveryTools ?? nameTools(DISCOVERY_TOOLS);
  if (options.minimal) {
    const alwaysKeep = [...core, ...discovery];
    return compose(alwaysKeep, [], tokensOf(alwaysKeep), false, true, []); // BR-06 only
  }

  const roleFiltered = filterByRole(options.mcpTools ?? [], options.role);

  // Small Tier (<=16K): role-allowed tools in SMALL_TIER_CODE_INTEL_TOOLS
  // are non-negotiable and protected from being dropped by trimToCap
  const smallTierProtected: LoadoutTool[] = [];
  if (options.isSmallTier) {
    for (const tool of roleFiltered) {
      if (SMALL_TIER_CODE_INTEL_TOOL_SET.has(tool.name)) {
        smallTierProtected.push(tool);
      }
    }
  }

  const seen = new Set<string>();
  const alwaysKeep: LoadoutTool[] = [];
  for (const t of [...core, ...discovery, ...smallTierProtected]) {
    if (!seen.has(t.name)) {
      seen.add(t.name);
      alwaysKeep.push(t);
    }
  }

  const minTokens = tokensOf(alwaysKeep);
  const remainingCandidates = roleFiltered.filter((t) => !seen.has(t.name));
  const candidates = sortForTrim(remainingCandidates, options.phase);
  const { kept, capExceeded } = trimToCap(
    candidates,
    minTokens,
    options.schemaTokenCap,
    options.isSmallTier ? SMALL_TIER_CODE_INTEL_TOOL_SET : undefined
  );
  return compose(alwaysKeep, kept, minTokens + tokensOf(kept), capExceeded, false, smallTierProtected.map((t) => t.name));
}

/**
 * Role filter: unknown role or '*' keeps everything (BR-07 / SM regression).
 * Role ids such as `dev-agent` are normalized to their canonical key first
 * (SA4E-445 item 2) so they no longer fail open.
 */
function filterByRole(pool: readonly LoadoutTool[], role: string | undefined): LoadoutTool[] {
  const allowed = ROLE_TOOL_PREFIXES[normalizeAgentRole(role)];
  if (!allowed || allowed.includes('*')) return [...pool];
  return pool.filter((t) => allowed.some((prefix) => t.name.startsWith(prefix)));
}

/** Sorts candidates for trimming: phase-preferred first, stable on pool order. */
function sortForTrim(candidates: LoadoutTool[], phase: string | undefined): LoadoutTool[] {
  const preferred = PHASE_PREFERRED_PREFIXES[(phase ?? '').trim()] ?? [];
  return candidates
    .map((tool, index) => ({ tool, index, priority: preferred.some((p) => tool.name.startsWith(p)) ? 2 : 1 }))
    .sort((a, b) => b.priority - a.priority || a.index - b.index)
    .map((entry) => entry.tool);
}

/** Drops lowest-priority candidates (end of sorted list) until within cap. */
function trimToCap(
  candidates: LoadoutTool[],
  minTokens: number,
  cap: number | undefined,
  protectedSet?: ReadonlySet<string>
): { kept: LoadoutTool[]; capExceeded: boolean } {
  if (cap === undefined || cap < 0) return { kept: [...candidates], capExceeded: false };
  const kept = [...candidates];
  let total = minTokens + tokensOf(kept);
  let i = kept.length - 1;
  while (total > cap && i >= 0) {
    const candidate = kept[i];
    if (protectedSet && protectedSet.has(candidate.name)) {
      i--;
      continue;
    }
    kept.splice(i, 1);
    total -= estimateToolSchemaTokens(candidate);
    i = Math.min(i, kept.length - 1);
  }
  const capExceeded = total > cap;
  if (capExceeded) {
    logger.warn('PI_TOOL_SCHEMA_CAP', { tokens: total, cap }); // EF-1 UC-04 — gate decides
  }
  return { kept, capExceeded };
}

/** Composes the ordered, deduped name allowlist plus the token accounting. */
function compose(
  alwaysKeep: LoadoutTool[],
  keptMcp: LoadoutTool[],
  schemaTokens: number,
  capExceeded: boolean,
  minimal: boolean,
  smallTierProtected: string[] = []
): LoadoutResult {
  const loadout = [...alwaysKeep, ...keptMcp]
    .map((t) => t.name)
    .filter((n, i, all) => typeof n === 'string' && n && all.indexOf(n) === i);
  return { loadout, schemaTokens, capExceeded, minimal, smallTierProtected };
}

/** Sum of estimated schema tokens across tools (OI-4). */
function tokensOf(tools: readonly LoadoutTool[]): number {
  return tools.reduce((sum, t) => sum + estimateToolSchemaTokens(t), 0);
}
