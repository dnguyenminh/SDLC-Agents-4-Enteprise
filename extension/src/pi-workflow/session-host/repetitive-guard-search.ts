/**
 * SA4E-445 — the EMPTY-SEARCH streak of the repetitive tool-call guard.
 *
 * Three consecutive similar empty searches are a doom loop: the model is
 * looking for something that does not exist. In EBV (verify) mode an empty
 * search advances the cursor instead — it never trips.
 *
 * (Split out of repetitive-tool-call-guard.ts — one concern per file.)
 */
import { handleEmptySearchEbv } from './verification-guard.js';
import { saveLedger } from '../peer/evidence-ledger.js';
import {
  SEARCH_TOOLS, PROGRESS_SEARCH_OR_READ_TOOLS, areSearchesSimilar,
  extractSearchScope, extractSearchPattern, isEmptySearchResult,
} from './repetitive-tool-call-detector.js';
import type { GuardContext } from './repetitive-guard-context.js';

/** The message of the empty-search trip. */
export const REPETITIVE_EMPTY_SEARCH_MESSAGE =
  'REPETITIVE_EMPTY_SEARCH: Search tools returned empty / no files found 3 consecutive times. STOP searching for non-existent files and switch to running compiler/test diagnostics or inspecting real source code.';

/** Trip when the last three empty searches are similar. */
function tripOnSimilarEmptySearches(ctx: GuardContext, toolName: string): boolean {
  const [s1, s2, s3] = ctx.state.emptySearches.slice(-3);
  if (!areSearchesSimilar(s1, s2) || !areSearchesSimilar(s2, s3)) return false;
  ctx.trip(toolName, REPETITIVE_EMPTY_SEARCH_MESSAGE);
  return true;
}

/** Check the empty-search streak; true when the turn must stop. */
export function checkEmptySearches(
  ctx: GuardContext, toolName: string, isError: boolean, result: unknown, args: unknown,
): boolean {
  if (!isEmptySearchResult(toolName, isError, result)) {
    if (!isError && (SEARCH_TOOLS.has(toolName) || PROGRESS_SEARCH_OR_READ_TOOLS.has(toolName))) {
      ctx.state.emptySearches.length = 0;
    }
    return false;
  }
  // EBV (verify mode): an empty search advances the cursor, never trips.
  // SA4E-445 reviewer fix #1 — the cursor stays VERIFIER-ONLY: a Round-1
  // worker writes the same ledger but must still trip on empty searches.
  if (ctx.ebvMode && ctx.ledger) {
    handleEmptySearchEbv(ctx.ledger, toolName, args);
    saveLedger(ctx.ledger);
    return true;
  }
  const list = ctx.state.emptySearches;
  list.push({ toolName, scope: extractSearchScope(args), pattern: extractSearchPattern(args) });
  if (list.length > 5) list.shift();
  if (list.length >= 3) return tripOnSimilarEmptySearches(ctx, toolName);
  return false;
}
