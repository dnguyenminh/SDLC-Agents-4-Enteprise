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

/** Publish the `compaction_end` summary block + the instant gauge drop. */
function publishCompactionEnd(result: PumpCompactionResult, ctx: TurnPumpContext, hooks: SessionTurnHooks): void {
  const outTokens = result.usage?.output ?? Math.ceil((result.summary ?? '').length / 4);
  const header = `Compaction · ${fmtK(result.tokensBefore)} in · ${fmtK(outTokens)} out`;
  try {
    hooks.onToolEvent?.({
      phase: 'end', id: `compaction-${Date.now()}`, name: 'context-compaction',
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
  if (e?.type !== 'compaction_end' || e.aborted === true || !e.result) return;
  publishCompactionEnd(e.result, ctx, hooks);
}