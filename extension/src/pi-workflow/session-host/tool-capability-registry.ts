/**
 * SA4E-445 Contract A — THE single source of truth for tool capabilities.
 *
 * Every tool visible to the pi-workflow session hosts declares its file-system
 * impact here: `access: 'read-only' | 'mutating'`. The read-only turn gate
 * (coordinator-tool-gate.ts) is FAIL-CLOSED against this registry:
 *
 *   - a tool declared 'read-only'  → allowed on a read-only turn;
 *   - a tool declared 'mutating'   → blocked;
 *   - a tool with NO declaration   → BLOCKED (fail-closed — a future write tool
 *     that forgets to declare itself can never slip through).
 *
 * Replaces the handwritten `READ_ONLY_BLOCKED_TOOLS` blocklist: blocklists leak
 * (every new bridge/exporter tool must be remembered), capability metadata +
 * fail-closed defaults do not.
 *
 * THE THIRD CLASS — `'sandbox-gated'`: arbitrary computation inside the
 * approval-gated client sandbox (`sandbox_exec`). It is NOT a workspace reader
 * (a command can compute anything) yet it is NOT a workspace writer either
 * (the sandbox is contained and every DANGEROUS_ARG call asks the user first).
 * It is the DOCUMENTED NEXT STEP of a read-only turn (the gate denial names
 * it), so a read-only turn keeps it — declared explicitly, never by default.
 */
import { formatDenial } from './denial-message.js';

/** The file-system capability of ONE tool. */
export type ToolAccess = 'read-only' | 'sandbox-gated' | 'mutating';

/**
 * The registry: tool name → access capability.
 *
 * ONLY tools that are PROVEN read-only belong here. Anything that creates,
 * changes, moves or deletes a workspace file (directly, via the engine, or via
 * an MCP bridge `output_path`) is 'mutating' or simply ABSENT (fail-closed).
 */
export const TOOL_ACCESS_REGISTRY: Readonly<Record<string, ToolAccess>> = Object.freeze({
  // SDK built-in file readers
  read: 'read-only',
  read_code_block: 'read-only',
  read_method: 'read-only',
  ls: 'read-only',
  grep: 'read-only',
  find: 'read-only',
  // code-intel engine readers
  code_search: 'read-only',
  get_curated_context: 'read-only',
  get_file_skeleton: 'read-only',
  get_module_context: 'read-only',
  get_repo_map: 'read-only',
  get_workspace_info: 'read-only',
  audit_loc: 'read-only',
  get_symbols: 'read-only',
  search_symbols: 'read-only',
  // KB / memory readers (mem_generate = backend generation/CRAG read-only path)
  mem_search: 'read-only',
  mem_generate: 'read-only',
  kb_search: 'read-only',
  worker_findings_recall: 'read-only',
  context_recall: 'read-only',
  // peer coordination (status/wait/list/cancel/send never write workspace
  // files — peer_send sends a coordination message to another agent tab)
  peer_list: 'read-only',
  peer_agents: 'read-only',
  peer_status: 'read-only',
  peer_wait: 'read-only',
  peer_cancel: 'read-only',
  peer_send: 'read-only',
  // discovery pair (find_tools lists; execute_dynamic_tool is gated separately
  // by allowlist + read-only subclass checks in bridge-execute-handler)
  find_tools: 'read-only',
  // agent run introspection
  agent_runs: 'read-only',
  agent_state: 'read-only',
  ask_human: 'read-only',
  // the leaf-worker REPORTING channel (writes the evidence store / KB, never a
  // workspace file — a read-only reviewer must keep it to submit its findings)
  submit_finding: 'read-only',
  // approval-gated computation: the DOCUMENTED next step of a read-only turn
  // (the sandbox is contained; every DANGEROUS_ARG call asks the user first)
  sandbox_exec: 'sandbox-gated',
});

/**
 * Explicit mutating tools (documented for the denial message, not required by
 * fail-closed — an ABSENT tool is blocked too). `sandbox_exec` is NOT here: it
 * is declared 'sandbox-gated' (allowed on read-only turns, approval-gated).
 */
export const KNOWN_MUTATING_TOOLS: ReadonlySet<string> = new Set([
  'write', 'edit', 'apply_patch',
  'stream_write_file', // MCP bridge: writes/appends any workspace file
  'embed_image', // writes the embedded markdown to `output_path`
  'drawio_export_png', // writes the PNG next to the diagram
  'drawio_auto_layout', // rewrites the .drawio file in place
  'export_docx', // writes the .docx artifact
  'bash', 'powershell', // arbitrary shell — can mutate anything
  'jira_create_issue', 'jira_update_issue', 'jira_add_comment',
  'mem_ingest', 'mem_ingest_file', 'kb_ingest', 'kb_batch_index',
]);

/**
 * SA4E-445 Wave 2 — category metadata ON THE REGISTRY, one source of truth for
 * the 10+ handwritten tool `Set`s that drifted across session-host, economizer,
 * transcript-compaction, peer and turn-budget. Every consumer derives its Set
 * via {@link toolsWithCategory} instead of maintaining its own literal list.
 */
export type ToolCategory =
  | 'pathArgReader' // args carry a file path (+ optional line range)
  | 'fileIdentity' // args identify ONE concrete file/dir (not a sweep)
  | 'scopePath' // args identify a file/scope worth remembering
  | 'dedupeExempt' // own dedupe (read ledger) or polling repeats are meaningful
  | 'harvest' // successful output carries reusable findings after compaction
  | 'evidenceInUse' // protected from evidence-compactor eviction while active
  | 'repeatHardStopExempt' // polling tools that never trip the hard stop
  | 'search' // sweep/search tools with path args
  | 'progressSearchOrRead' // success proves forward progress (empty-search guard)
  | 'failureLoopExempt'; // read-only inspection that must not trip failure loop

/** The ONLY declaration of every tool-category Set (all names verified below). */
export const TOOL_CATEGORY_METADATA: Readonly<Record<ToolCategory, readonly string[]>> = Object.freeze({
  pathArgReader: ['read', 'read_code_block'],
  fileIdentity: ['read', 'ls'],
  scopePath: ['read', 'read_code_block', 'grep', 'find', 'ls', 'code_search', 'edit', 'write'],
  dedupeExempt: ['read', 'read_code_block', 'peer_wait', 'peer_status'],
  harvest: [
    'code_search', 'search_symbols', 'get_curated_context', 'get_file_skeleton',
    'read_code_block', 'get_repo_map', 'powershell', 'bash', 'sandbox_exec',
    'get_module_context', 'read', 'grep', 'ls',
  ],
  evidenceInUse: ['read_code_block', 'read', 'worker_findings_recall'],
  repeatHardStopExempt: ['peer_wait', 'peer_status', 'peer_list', 'peer_agents'],
  search: ['find', 'grep', 'ls'],
  progressSearchOrRead: [
    'find', 'grep', 'ls', 'read', 'read_code_block', 'read_method',
    'code_search', 'get_curated_context', 'mem_search',
  ],
  failureLoopExempt: ['read', 'read_method', 'ls', 'find', 'grep', 'peer_list', 'peer_status', 'submit_finding'],
});

const categoryCache = new Map<ToolCategory, ReadonlySet<string>>();

/** The derived Set of ONE tool category (the single source of truth). */
export function toolsWithCategory(cat: ToolCategory): ReadonlySet<string> {
  let cached = categoryCache.get(cat);
  if (!cached) {
    cached = new Set(TOOL_CATEGORY_METADATA[cat]);
    categoryCache.set(cat, cached);
  }
  return cached;
}

/** True when `toolName` belongs to `cat`. */
export function hasToolCategory(cat: ToolCategory, toolName: string): boolean {
  return toolsWithCategory(cat).has(toolName);
}

/** True when every categorized tool is declared in the access registry (invariant). */
export function categorizedToolsAreDeclared(): string[] {
  const undeclared: string[] = [];
  for (const tools of Object.values(TOOL_CATEGORY_METADATA)) {
    for (const name of tools) {
      if (TOOL_ACCESS_REGISTRY[name] === undefined && !KNOWN_MUTATING_TOOLS.has(name)) undeclared.push(name);
    }
  }
  return undeclared;
}

/** True when the tool is PROVEN read-only (declared). Absent ⇒ false (fail-closed). */
export function isReadOnlyTool(toolName: string): boolean {
  return TOOL_ACCESS_REGISTRY[toolName] === 'read-only';
}

/**
 * True when a tool may run on an `accessMode: 'read-only'` turn: declared
 * 'read-only' OR 'sandbox-gated' (approval-gated computation). Absent tools
 * fail closed (blocked) — {@link isReadOnlyTool} alone is NOT the gate check.
 */
export function isAllowedInReadOnlyMode(toolName: string): boolean {
  const access = TOOL_ACCESS_REGISTRY[toolName];
  return access === 'read-only' || access === 'sandbox-gated';
}

/**
 * Contract A + B verdict for a read-only turn.
 * `undefined` = allow; otherwise the 3-part block reason (what / why / next).
 */
export function readOnlyGateVerdict(toolName: string): string | undefined {
  if (isAllowedInReadOnlyMode(toolName)) return undefined;
  const what = KNOWN_MUTATING_TOOLS.has(toolName)
    ? `Blocked: '${toolName}' (mutates the workspace)`
    : `Blocked: '${toolName}' (UNDECLARED file-system impact — fail-closed: undeclared tools are blocked on read-only turns)`;
  return formatDenial({
    what,
    why: `accessMode is 'read-only' — no workspace file may be created or changed this turn`,
    nextStep: 'answer from already-read evidence; for a one-off computation run inline code with '
      + 'sandbox_exec ["-c", "<code>"] (python) / ["-e", "<code>"] (node) — the user is asked to allow it; '
      + 'otherwise ask the user to re-run the task with write access.',
  });
}
