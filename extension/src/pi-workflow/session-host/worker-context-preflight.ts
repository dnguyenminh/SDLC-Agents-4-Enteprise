/**
 * SA4E-445 — peer-worker / small-window prompt preflight.
 *
 * Root cause it closes: the security-lines-only slice for workers was applied
 * only to the budget-gate MEASUREMENT, while the real `agentsFilesOverride`
 * delivered the full AGENTS.md (~10K tokens) → 400 exceed_context_size_error.
 * Here: (1) the worker slice applied to the REAL prompt path, and (2) a
 * guard that trims project_context (never security lines) when the estimated
 * prompt would exceed 85% of n_ctx.
 */
import { estimateWireTokens } from '../../pi-agent/prompt-compressor.js';
import { logger } from '../../logger';
import { capBaseAgentsFiles, securityLinesOf } from './agents-files-cap.js';

/** Max share of n_ctx the estimated prompt may occupy. */
export const PREFLIGHT_PROMPT_RATIO = 0.85;
/** Headroom for the user task + SDK base prompt, which the host cannot measure up front. */
export const PREFLIGHT_FIXED_RESERVE_TOKENS = 2000;

type ProjectFile = { path: string; content: string };

export interface PreflightInput {
  nCtx: number;
  /** Estimated tokens of everything except project files (tools, workspace prompt, engine/skeleton). */
  otherTokens: number;
  ratio?: number;
  /**
   * SA4E-454 dot 8.4.1 Muc 5: the resolved `staticBudget` — the total estimated
   * static may not exceed `min(floor(nCtx × ratio), staticBudget)` at ANY window
   * (dogfood 2026-12-16: n_ctx 17.664 let the static reach 13.034 while the
   * budget said 9.941 → the turn died `exceed_context_size_error`).
   */
  staticBudget?: number;
}
export interface PreflightResult<T extends ProjectFile> {
  files: T[];
  trimmed: boolean;
  beforeTokens: number;
  afterTokens: number;
}

const tokensOf = (files: ReadonlyArray<{ content: string }>): number =>
  files.reduce((s, f) => s + estimateWireTokens(f.content), 0);

/** Keeps only the NON_STRIPPABLE (security) lines of each file (worker slice). */
export function sliceToSecurityLines<T extends ProjectFile>(files: readonly T[]): T[] {
  return files.map((f) => ({ ...f, content: securityLinesOf(f.content).join('\n') }));
}

function keepsAllSecurity(orig: readonly ProjectFile[], next: readonly ProjectFile[]): boolean {
  return orig.every((f, i) => securityLinesOf(f.content).every((l) => (next[i]?.content ?? '').includes(l)));
}

/** Trims project files to fit the allowance; security lines are never dropped. */
export function trimProjectContextToFit<T extends ProjectFile>(
  files: T[], input: PreflightInput,
): PreflightResult<T> {
  const beforeTokens = tokensOf(files);
  const windowCap = Math.floor(input.nCtx * (input.ratio ?? PREFLIGHT_PROMPT_RATIO));
  const cap = input.staticBudget && input.staticBudget > 0 ? Math.min(windowCap, input.staticBudget) : windowCap;
  const allowed = Math.max(0, cap - input.otherTokens);
  if (beforeTokens <= allowed) return { files, trimmed: false, beforeTokens, afterTokens: beforeTokens };
  const capped = capBaseAgentsFiles(files, allowed);
  const usable = tokensOf(capped) <= allowed && keepsAllSecurity(files, capped);
  const result = usable ? capped : sliceToSecurityLines(files); // security-only is the floor
  return { files: result, trimmed: true, beforeTokens, afterTokens: tokensOf(result) };
}

/** Preflight over the composed list: only `projectPaths` files are trimmed; engine/skeleton files stay intact. */
export function preflightProjectContext<T extends ProjectFile>(
  all: T[], projectPaths: ReadonlySet<string>,
  ctx: { nCtx: number; workspacePrompt: string; toolSchemaTokens: number; staticBudget?: number },
): T[] {
  const project = all.filter((f) => projectPaths.has(f.path));
  const others = tokensOf(all.filter((f) => !projectPaths.has(f.path)))
    + estimateWireTokens(ctx.workspacePrompt) + ctx.toolSchemaTokens + PREFLIGHT_FIXED_RESERVE_TOKENS;
  const r = trimProjectContextToFit(project, { nCtx: ctx.nCtx, otherTokens: others, staticBudget: ctx.staticBudget });
  if (!r.trimmed) return all;
  logger.warn('PI_PREFLIGHT_PROJECT_CONTEXT_TRIMMED', {
    nCtx: ctx.nCtx, beforeTokens: r.beforeTokens, afterTokens: r.afterTokens,
    otherTokens: others, files: project.map((f) => f.path.split(/[\\/]/).pop()),
    securityLinesKept: true,
  });
  const byPath = new Map(r.files.map((f) => [f.path, f]));
  return all.map((f) => byPath.get(f.path) ?? f);
}
