/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 3 (bản vá bổ sung) — the `project_context` cap of
 * the 16K coordinator.
 *
 * THE GAP (the false-pass of the first patch): the slim preamble (318 chars)
 * + the slim prompt (1.241 chars) were applied, but the `project_context`
 * section (the workspace `AGENTS.md`) was left untouched. On the REAL repo
 * workspace the coordinator's static sections measured 7.585 chars
 * (318 + 1.264 + 5.949 + 54) — 2.5x over the 3.000-char target.
 *
 * THE FIX: the coordinator's `project_context` gets a CHAR budget derived from
 * the sections it already spends (preamble + prompt + cwd), then the reducer
 * `capBaseAgentsFiles` (the SAME reducer the base cap uses — never a second
 * truncation algorithm) trims the context file to that budget while keeping
 * the `NON_STRIPPABLE_RE` security lines (SA4E-411 BR-05).
 *
 * THE RENDER RESERVE (measured on the Pi SDK `buildSystemPromptSections`):
 *   addendum wrapper 23 + project_context wrapper 37 + section header 45
 *   + the join 2 + the per-file tags 55 = 162 chars (ONE context file).
 * The directive's own "+80" estimate under-counts that by 82 chars (it would
 * leave 3.077 > 3.000), so the reserve below keeps the measured 162 + a
 * 138-char margin for the ancestor context files (the SDK loads one context
 * file per ancestor directory: 55 chars of tags + the path each).
 */
import { WIRE_CHARS_PER_TOKEN } from '../../pi-agent/prompt-compressor.js';
import { capBaseAgentsFiles, isBaseAgentsFile } from './agents-files-cap.js';

/** The TOTAL static-char budget of the 16K coordinator (the Vòng 6 target). */
export const COORDINATOR_16K_STATIC_CHAR_BUDGET = 3000;

/**
 * The chars the Pi SDK renders AROUND the coordinator prompt (the measured
 * 162 for ONE context file) plus a margin for the ancestor context files
 * (the SDK loads one context file per ancestor directory: 55 chars of tags
 * + the path each).
 */
export const COORDINATOR_16K_SECTION_RESERVE = 300;

/** The static sections the coordinator already spends (the measured inputs). */
export interface CoordinatorStaticChars {
  /** The custom preamble (the SDK default sections are replaced by it). */
  preambleChars: number;
  /** The slim workspace prompt (the addendum CONTENT, without its wrapper). */
  promptChars: number;
  /** The `<cwd>` section (the normalized root + the 13-char wrapper). */
  cwdChars: number;
  /** The path chars of the context files (the SDK renders every path). */
  projectPathChars: number;
}

/**
 * The token budget left for the coordinator's `project_context`.
 *
 * @param c - The static sections the coordinator already spends.
 * @returns The wire tokens of the context file (0 when the budget is spent).
 */
export function coordinatorProjectContextTokenBudget(c: CoordinatorStaticChars): number {
  const reserve = c.projectPathChars + COORDINATOR_16K_SECTION_RESERVE;
  const chars = COORDINATOR_16K_STATIC_CHAR_BUDGET
    - c.preambleChars - c.promptChars - c.cwdChars - reserve;
  return Math.max(0, Math.floor(chars / WIRE_CHARS_PER_TOKEN));
}

/**
 * The path chars the SDK renders for the coordinator's context files.
 *
 * EVERY context file renders its own path (`<project_instructions path="…">`),
 * so the SUM of the paths is accounted for (the first file only in the
 * single-file case, which is the common one).
 *
 * @param files - The context files of the host (the AGENTS.md family).
 * @returns The rendered path chars (0 when there is no context file).
 */
export function coordinatorContextPathChars(files: ReadonlyArray<{ path: string }>): number {
  return files.filter((f) => isBaseAgentsFile(f.path)).reduce((sum, f) => sum + f.path.length, 0);
}

/**
 * Trims the coordinator's context files to the given token budget.
 *
 * REUSES `capBaseAgentsFiles` (the shared reducer): head lines + the
 * `NON_STRIPPABLE_RE` security lines + the truncation marker survive.
 *
 * @param files - The context files of the coordinator.
 * @param maxTokens - The wire-token budget of the whole `project_context`.
 * @returns The trimmed files (the SAME array reference when already within budget).
 */
export function capCoordinatorProjectContext<T extends { path: string; content: string }>(
  files: T[],
  maxTokens: number,
): T[] {
  return capBaseAgentsFiles(files, maxTokens);
}
