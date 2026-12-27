/**
 * SA4E-454 dot 8.5 Muc 2 — the Pi SDK compaction lifecycle, surfaced in the
 * turn pump (split out of turn-pump-session.ts — one concern per file).
 *
 * `compaction_start` drives the working bar; `compaction_end` publishes the
 * REAL summary as a live `context-compaction` block
 * (`Compaction · 24.8K in · 2.4K out` + the full 7-section content) and DROPS
 * the context gauges (Header + Left Rail + Sidebar) IMMEDIATELY via
 * `onContextUsage(estimatedTokensAfter)` — the old gauge kept the pre-compact
 * number until the next turn's usage arrived.
 */
import type { SessionTurnHooks } from './turn-guards.js';
import type { TurnPumpContext } from './turn-pump-session.js';

/** The `compaction_end` result (the SDK shape, narrowed). */
interface PumpCompactionResult {
  summary?: string; tokensBefore?: number; estimatedTokensAfter?: number;
  usage?: { output?: number };
}

/** K tokens (1 decimal) for the `Compaction · X in · Y out` header. */
function fmtK(tokens: number | undefined): string {
  const n = Math.max(0, tokens ?? 0);
  return `${Math.round(n / 100) / 10}K`;
}

/**
 * Publish the `compaction_end` summary block + the instant gauge drop.
 *
 * SA4E-454 dot 8.7 Muc 1 — the webview `updateToolCall` only updates a block
 * that `renderToolCall` already appended (same `id`): publishing ONLY the
 * `end` phase made the router silently drop 100% of the blocks (0/6 rendered
 * on live `15eb370a`). The `start`/`end` pair mirrors `publishTripCompaction`
 * and `notifyRepetitiveTrip`.
 */
function publishCompactionEnd(result: PumpCompactionResult, ctx: TurnPumpContext, hooks: SessionTurnHooks): void {
  const outTokens = result.usage?.output ?? Math.ceil((result.summary ?? '').length / 4);
  const header = `Compaction · ${fmtK(result.tokensBefore)} in · ${fmtK(outTokens)} out`;
  const id = `compaction-${Date.now()}`;
  try {
    hooks.onToolEvent?.({
      phase: 'start', id, name: 'context-compaction',
      args: { reason: 'deep-compaction', tokensBefore: result.tokensBefore },
    });
    hooks.onToolEvent?.({
      phase: 'end', id, name: 'context-compaction',
      isError: false, result: `${header}\n\n${result.summary ?? ''}`,
    });
  } catch { /* the UI block must never break the turn */ }
  if (typeof result.estimatedTokensAfter === 'number' && result.estimatedTokensAfter > 0) {
    try { hooks.onContextUsage?.(result.estimatedTokensAfter, ctx.budget?.nCtx); } catch {}
  }
}

/** One SDK compaction lifecycle event (BEFORE the trip gate — always surfaced). */
export function forwardCompactionEvents(event: unknown, ctx: TurnPumpContext, hooks: SessionTurnHooks): void {
  const e = event as { type?: string; aborted?: boolean; result?: PumpCompactionResult } | undefined;
  if (e?.type === 'compaction_start') {
    try { ctx.onWorkingStatus?.(true, '🗜️ Đang nén ngữ cảnh…'); } catch { /* status only */ }
    return;
  }
  if (e?.type !== 'compaction_end') return;
  // dot 8.7: the working label never hangs — even an ABORTED compaction ends it.
  try { ctx.onWorkingStatus?.(false, ''); } catch { /* status only */ }
  if (e.aborted === true || !e.result) return;
  publishCompactionEnd(e.result, ctx, hooks);
  try { ctx.onCompactionEnd?.(); } catch { /* escalation hook must never break the turn */ }
}