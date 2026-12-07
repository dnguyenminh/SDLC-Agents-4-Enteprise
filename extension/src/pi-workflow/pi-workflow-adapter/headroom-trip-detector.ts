/**
 * SA4E-445 (S2) — headroom/budget trip detection for an aborted session prompt.
 *
 * The synthesized result carries the STRUCTURED `reason` so downstream logic
 * never re-parses the display text. The evidence-store fallback reads the
 * canonical key (tab id) the checkpoint writer used — see
 * `resolveEvidenceSessionKey` (S1).
 */
import { getOrCreateEvidenceStore } from '../session-host/session-evidence-store.js';
import type { TurnTripReason } from '../turn-trip.js';

export interface HeadroomTripInfo {
  tripped: boolean;
  message?: string;
  reason?: TurnTripReason;
}

function classifyRecord(description: string | undefined, title: string | undefined): TurnTripReason {
  const text = `${description ?? ''} ${title ?? ''}`;
  if (text.includes('TOKEN_HEADROOM_REACHED') || text.includes('Token Headroom')) return 'TOKEN_HEADROOM_REACHED';
  if (text.includes('TOOL_BUDGET_REACHED') || text.includes('Tool Budget')) return 'TOOL_BUDGET_REACHED';
  return 'CIRCUIT_BREAKER';
}

export function checkBatchBudgetOrHeadroomTrip(
  sessionId?: string,
  workspaceRoot?: string,
  err?: unknown
): HeadroomTripInfo {
  const errStr = err instanceof Error ? err.message : String(err ?? '');
  if (errStr.includes('TOKEN_HEADROOM_REACHED')) {
    return {
      tripped: true,
      reason: 'TOKEN_HEADROOM_REACHED',
      message: 'TOKEN_HEADROOM_REACHED: Token usage has reached 70% of usable context budget.',
    };
  }
  if (errStr.includes('TOOL_BUDGET_REACHED')) {
    return {
      tripped: true,
      reason: 'TOOL_BUDGET_REACHED',
      message: 'TOOL_BUDGET_REACHED: Tool execution budget reached for this turn.',
    };
  }
  if (!sessionId) return { tripped: false };
  try {
    const store = getOrCreateEvidenceStore(sessionId, workspaceRoot);
    const records = store.getEvidence();
    for (let i = records.length - 1; i >= 0; i--) {
      const rec = records[i];
      if (
        rec.title?.includes('Batch Checkpoint') ||
        rec.description?.includes('TOKEN_HEADROOM_REACHED') ||
        rec.description?.includes('TOOL_BUDGET_REACHED')
      ) {
        return {
          tripped: true,
          reason: classifyRecord(rec.description, rec.title),
          message: rec.description || rec.title,
        };
      }
    }
  } catch {
    /* best-effort: detection must never break the turn */
  }
  return { tripped: false };
}
