/**
 * SA4E-411 DEFECT-LIVE-08 (SA4E-422) — Hard static-budget cap for project
 * `base.agentsFiles` (`AGENTS.md` / `GEMINI.md`) on small tier or drop-steering
 * escalation. Preserves `NON_STRIPPABLE_RE` security lines (BR-05) and never
 * truncates `engine://repo-map.md` or `engine://scratchpad-format.md`.
 */
import { estimateTokenCount, estimateWireTokens, NON_STRIPPABLE_RE } from '../../pi-agent/prompt-compressor.js';
import { proportionalBaseAgentsCap } from '../../pi-agent/proportional-budget.js';

export const SDK_BASE_PROMPT_RESERVE = 1500;
export const MIN_BASE_AGENTS_TOKENS = 512;
export const SMALL_TIER_MAX_BASE_AGENTS_TOKENS = 2000;
export const SMALL_TIER_TOOL_SCHEMA_FLOOR = 1800;
export const AGENTS_TRUNCATED_MARKER = '\n...[truncated to fit 16K static budget]';

/**
 * Base agents files = the SDK project-context family (pi-coding-agent
 * `loadContextFileFromDir` picks the first of AGENTS.override.md / AGENTS.md /
 * AGENTS.MD / CLAUDE.md / CLAUDE.MD per directory). These are the REDUCIBLE
 * bulk of the static context: the host compresses and caps them, so the budget
 * gate must measure the reduced form (SA4E-445) instead of the raw file.
 */
const BASE_AGENTS_FILE_NAMES = new Set(['agents.override.md', 'agents.md', 'claude.md']);

/** True when `filePath` is a base agents file (AGENTS.md / CLAUDE.md family). */
export function isBaseAgentsFile(filePath: string): boolean {
  const base = (filePath.split(/[\\/]/).pop() ?? '').toLowerCase();
  return BASE_AGENTS_FILE_NAMES.has(base);
}

export interface BaseAgentsBudgetParams {
  staticBudget: number;
  engineFiles: ReadonlyArray<{ content: string }>;
  toolSchemaTokens: number;
  workspacePrompt: string;
  /** DEFECT-CHAT16K-04: apply strict 16K small-tier ceiling so static baseline stays <= 9,000 tokens. */
  tierSmall?: boolean;
  /** SA4E-454 dot 8.4: `usableTokensOf(budget)` — the PROPORTIONAL cap (12% of usable, [1K, 8K]) applies at EVERY window. */
  usable?: number;
}

/** Computes remaining static budget available for `base.agentsFiles` after engine, tools, workspace, and SDK base. */
export function computeMaxBaseAgentsTokens(p: BaseAgentsBudgetParams): number {
  const engineTokens = p.engineFiles.reduce((s, f) => s + estimateTokenCount(f.content), 0);
  const workspaceTokens = estimateTokenCount(p.workspacePrompt);
  const toolTokens = p.tierSmall ? Math.max(p.toolSchemaTokens, SMALL_TIER_TOOL_SCHEMA_FLOOR) : p.toolSchemaTokens;
  const remaining = p.staticBudget - engineTokens - toolTokens - workspaceTokens - SDK_BASE_PROMPT_RESERVE;
  // SA4E-454 dot 8.4: the proportional cap (continuous, no 16K/32K cliff) binds
  // EVERY tier; MIN_BASE_AGENTS_TOKENS stays the floor.
  const proportional = typeof p.usable === 'number' && p.usable > 0 ? proportionalBaseAgentsCap(p.usable) : remaining;
  const baseCap = Math.max(MIN_BASE_AGENTS_TOKENS, Math.min(Math.floor(remaining), proportional));
  return p.tierSmall ? Math.min(SMALL_TIER_MAX_BASE_AGENTS_TOKENS, baseCap) : baseCap;
}

export function securityLinesOf(content: string): string[] {
  return content.split('\n').filter((line) => NON_STRIPPABLE_RE.test(line));
}

function totalWireTokens(files: ReadonlyArray<{ content: string }>): number {
  return files.reduce((s, f) => s + estimateWireTokens(f.content), 0);
}

/** Drop low-priority half of project context files to security lines only (mirrors session-budget-gate). */
function dropSecondHalfToSecurity<T extends { content: string }>(files: readonly T[]): T[] {
  const keep = Math.max(1, Math.ceil(files.length / 2));
  return files.map((f, i) => (i < keep ? f : { ...f, content: securityLinesOf(f.content).join('\n') }));
}

function truncateContentToBudget(content: string, maxTokens: number): string {
  if (estimateWireTokens(content) <= maxTokens) return content;
  const markerTok = estimateWireTokens(AGENTS_TRUNCATED_MARKER);
  const secLines = securityLinesOf(content);
  const secReserve = Math.min(Math.floor(maxTokens * 0.35), estimateWireTokens(secLines.join('\n')));
  const headBudget = Math.max(0, maxTokens - markerTok - secReserve);
  const keptHead: string[] = [];
  const keptSet = new Set<string>();
  let used = 0;
  for (const line of content.split('\n')) {
    const cost = estimateWireTokens(`${line}\n`);
    if (used + cost > headBudget) break;
    keptHead.push(line); keptSet.add(line); used += cost;
  }
  const tailSec = collectMissingSecurityLines(secLines, keptSet, Math.max(0, maxTokens - used - markerTok));
  const combined = [...keptHead, ...tailSec].join('\n');
  const safeBody = estimateWireTokens(combined) + markerTok <= maxTokens ? combined : combined.slice(0, Math.max(0, (maxTokens - markerTok) * 3));
  return `${safeBody}${AGENTS_TRUNCATED_MARKER}`;
}

function collectMissingSecurityLines(secLines: readonly string[], alreadyKept: ReadonlySet<string>, budget: number): string[] {
  const extra: string[] = [];
  let used = 0;
  for (const line of secLines) {
    if (alreadyKept.has(line)) continue;
    const cost = estimateWireTokens(`${line}\n`);
    if (used + cost > budget) break;
    extra.push(line);
    used += cost;
  }
  return extra;
}

/**
 * Caps `base.agentsFiles` so total wire tokens <= `maxTokens`:
 *  1) No-op (returns original array reference) when already within budget.
 *  2) Drops lower-priority half to `NON_STRIPPABLE_RE` lines when >1 file.
 *  3) Truncates remaining files proportionally preserving head + security lines + marker.
 */
export function capBaseAgentsFiles<T extends { path: string; content: string }>(
  files: T[],
  maxTokens: number,
): T[] {
  if (files.length === 0 || totalWireTokens(files) <= maxTokens) return files;
  const reduced = files.length > 1 ? dropSecondHalfToSecurity(files) : files;
  if (totalWireTokens(reduced) <= maxTokens) return reduced;
  const nonEmpty = reduced.filter((f) => f.content.length > 0);
  if (nonEmpty.length === 0) return reduced;
  const perFileMin = Math.max(32, Math.floor(maxTokens / nonEmpty.length));
  let budgetLeft = maxTokens;
  let remainingCount = nonEmpty.length;
  return reduced.map((file) => {
    if (file.content.length === 0) return file;
    const rawTok = estimateWireTokens(file.content);
    const share = Math.max(perFileMin, Math.floor(budgetLeft / remainingCount));
    const cap = Math.min(budgetLeft, share);
    const next = rawTok <= cap ? file.content : truncateContentToBudget(file.content, cap);
    budgetLeft = Math.max(0, budgetLeft - estimateWireTokens(next));
    remainingCount--;
    return next === file.content ? file : { ...file, content: next };
  });
}
