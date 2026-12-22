/**
 * SA4E-454 — the BASE tool set of a session host.
 *
 * Split out of `loadout.ts` so that file stays inside the repo standard
 * (≤200 lines/file, ≤20 logical SLOC/function). The behaviour is UNCHANGED —
 * only the file boundary moved.
 */
import { CORE_ENGINE_TOOLS } from '../../pi-agent/tool-loadout.js';
import { estimateToolSchemaTokens } from '../../pi-agent/tool-schema-tokens.js';
import { SANDBOX_EXEC_TOOL_NAME } from './engine-safe-tools.js';
import { WORKSPACE_INFO_TOOL_NAME } from '../workspace-info-tool.js';
import { PEER_TOOL_NAMES, getMaxPeerDepth } from '../peer/constants.js';

/**
 * SA4E-445 Z1 — the MINIMAL tool set of a leaf review worker (Factor 10).
 *
 * Measured on the real 16K transcript (`14-00-31-412`): the worker was
 * offered 20 tools = 14.372 chars of schemas + 3.388 chars of `<rules>`
 * about the 9 coordinator `peer_*` tools it never used. The leaf set keeps
 * exactly the four tools a reviewer needs, plus the two MCP bridges below.
 */
export const LEAF_WORKER_TOOLS: readonly string[] = ['read_code_block', 'grep', 'ls', 'submit_finding'];

/** SA4E-445 Z1 — the only MCP bridge tools a leaf review worker keeps. */
export const LEAF_WORKER_BRIDGE_TOOLS: readonly string[] = ['code_search', 'mem_search'];

/** The loadout options that decide whether a host is a LEAF review worker. */
export interface LeafWorkerFlags {
  isPeerWorker?: boolean;
  isSmallTier?: boolean;
  readOnly?: boolean;
  accessMode?: 'read-only' | 'write';
}

/**
 * SA4E-445 Z1 — is this host a LEAF review worker?
 *
 * A peer worker on a small tier (or ANY read-only peer worker) has no use for
 * the 9 coordinator `peer_*` tools: they cost 3.388 chars of `<rules>` and
 * 14.372 chars of schemas on a window that has only ~2.000 free tokens.
 */
export function isLeafReviewWorker(opts?: LeafWorkerFlags): boolean {
  return Boolean(opts?.isPeerWorker && (opts?.isSmallTier || opts?.readOnly || opts?.accessMode === 'read-only'));
}

/** The code-intel tools of the host (the engine-gated set vs the client-side pair). */
function codeIntelToolsOf(enginePinned: boolean): string[] {
  // SA4E-411 DEFECT-LIVE-01: when enginePin is active, the 5 CORE_ENGINE_TOOLS are
  // non-negotiable minimum tools (never stripped by min-loadout) and legacy read_method
  // is omitted to save tool-schema tokens. Unpinned behavior is unchanged.
  if (enginePinned) return [...CORE_ENGINE_TOOLS];
  // SA4E-445: workers have no engine pin, but read_code_block is CLIENT-side
  // (needs only the locator + bridge) — expose it so workers read targeted
  // symbol ranges instead of whole files. The SDK-only engine tools
  // (search_symbols / get_file_skeleton / query_call_graph / get_repo_map)
  // stay engine-gated; workers use code_search + read_code_block.
  return ['read_method', 'read_code_block'];
}

/** The shell tools of the host (the sandbox tool replaces the raw shell). */
function shellToolsOf(opts?: { engineSandboxActive?: boolean }): string[] {
  const shellTool = process.platform === 'win32' ? 'powershell' : 'bash';
  // SA4E-424: when enginePin is active, omit raw unsandboxed powershell/bash
  // so the model cannot bypass sandbox_exec. Legacy/offline callers keep shellTool.
  return opts?.engineSandboxActive ? [SANDBOX_EXEC_TOOL_NAME] : [shellTool, SANDBOX_EXEC_TOOL_NAME];
}

/** The peer tools of the host (stripped at the max recursion depth). */
function peerToolsOf(opts?: { isPeerWorker?: boolean; depth?: number }): string[] {
  // SA4E-445: peer tools follow the EXPLICIT peer-worker flag + recursion depth.
  // - Coordinator (user tab): keeps the full peer_* set on EVERY tier.
  // - Peer worker (spawnedByPeer): KEEPS peer_* while depth < MAX_PEER_DEPTH so a
  //   sub-agent can delegate further (recursive team). At max depth they are
  //   stripped (leaf) so the recursion is bounded, not an infinite fan-out.
  return opts?.isPeerWorker && (opts?.depth ?? 0) >= getMaxPeerDepth() ? [] : [...PEER_TOOL_NAMES];
}

/** The mutating tools of the host (a read-only worker gets NONE). */
function mutatingToolsOf(opts: { isPeerWorker?: boolean; readOnly?: boolean } | undefined, shellTools: string[]): string[] {
  // SA4E-445 P2 (§11.9): READ-ONLY review workers get NO mutating tools —
  // write/edit/shell would let a review tier modify the repo it reviews.
  return opts?.isPeerWorker && opts?.readOnly ? [] : ['write', 'edit', ...shellTools];
}

/**
 * SA4E-336: OS-aware base tool loadout (TDD §3.6).
 * win32 → include `powershell`, exclude `bash`; non-win32 → the reverse.
 * A single shell tool per platform avoids model confusion / dual shell.
 * SA4E-360 (C-360-R1): `read_method` joins the loadout as a core read-only
 * symbol-slice tool (delta ⑥).
 * SA4E-454 Part 1: accessMode — 'read-only' strips write/edit tools.
 * @param _workspaceRoot workspace root (reserved; loadout is platform-driven)
 * @returns ordered tool-name allowlist including the orientation tool
 */
export function getSessionToolLoadout(
  _workspaceRoot: string,
  opts?: { engineSandboxActive?: boolean; enginePinned?: boolean; isSmallTier?: boolean; isPeerWorker?: boolean; readOnly?: boolean; depth?: number; accessMode?: 'read-only' | 'write' },
): string[] {
  // SA4E-445 Z1: the leaf review worker gets the minimal set and NOTHING else.
  if (isLeafReviewWorker(opts)) return [...LEAF_WORKER_TOOLS];
  const enginePinned = Boolean(opts?.enginePinned || opts?.engineSandboxActive);
  const shellTools = shellToolsOf(opts);
  const mutatingTools = mutatingToolsOf(opts, shellTools);
  // SA4E-454 Part 1: accessMode 'read-only' strips write/edit from mutating tools
  const filteredMutatingTools = opts?.accessMode === 'read-only'
    ? mutatingTools.filter((t) => t !== 'write' && t !== 'edit')
    : mutatingTools;
  return [
    'read', ...filteredMutatingTools, 'grep', 'find', 'ls',
    WORKSPACE_INFO_TOOL_NAME, ...codeIntelToolsOf(enginePinned), ...peerToolsOf(opts),
  ];
}

/** UC-04: estimated schema tokens of bare tool names (OI-4 name estimate). */
export function tokensOfNames(names: readonly string[]): number {
  return names.reduce((sum, name) => sum + estimateToolSchemaTokens({ name }), 0);
}
