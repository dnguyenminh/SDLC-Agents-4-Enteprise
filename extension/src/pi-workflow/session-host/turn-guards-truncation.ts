/** SA4E-445 — TruncationGuard circuit breaker (extracted from turn-guards.ts). */

import { logger } from '../../logger.js';
import { extractToolResultText } from '../pi-event-mapper.js';
import { requestSessionAbort } from './session-abort.js';
import {
  MAX_CONSECUTIVE_TRUNCATIONS, MAX_TOTAL_TRUNCATIONS, notifyTrip,
} from './turn-guards-shared.js';

/** Circuit breaker over one session.prompt() pump. */
export function createTruncationGuard(session: unknown, hooks: import('./turn-guards.js').SessionTurnHooks): import('./turn-guards.js').TruncationGuard {
  let c = 0, t = 0, tripped = false;
  let tripMessage: string | undefined;
  const trip = (r: string) => { tripped = true; tripMessage = r; logger.warn(`[SessionHost] truncation circuit breaker tripped (${r})`); requestSessionAbort(session); notifyTrip(hooks, r); };
  return { observe(e) { if (tripped) return; if (!isTruncatedToolResult(e)) { const ev = e as { type?: unknown; isError?: unknown }; if (ev?.type === 'tool_execution_end' && ev.isError === false) c = 0; return; } c++; t++; if (c >= MAX_CONSECUTIVE_TRUNCATIONS) trip(`${c} consecutive`); else if (t >= MAX_TOTAL_TRUNCATIONS) trip(`${t} total`); }, isTripped: () => tripped, getTripMessage: () => tripMessage };
}

function isTruncatedToolResult(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const ev = e as { type?: unknown; isError?: unknown; result?: unknown };
  if (ev.type !== 'tool_execution_end' || ev.isError !== true) return false;
  const t = extractToolResultText(ev.result) ?? '';
  return t.includes('was not executed') && t.includes('hit the output token limit');
}
