/**
 * SA4E-454 1D-1 — the Pi SDK auto-retry lifecycle → working-status hook.
 * Shared by turn-pump-session.ts and the turn-pump.ts mirror: ONE source,
 * no copy to drift out of sync.
 */
import type { SessionTurnHooks } from './turn-guards.js';

/** The pump-level sink shape (`TurnPumpContext.onWorkingStatus`). */
export interface WorkingStatusSink {
  onWorkingStatus?: (working: boolean, label: string) => void;
}

/**
 * Forward one SDK event to the working-status hook.
 * auto_retry_start → working:true (reads attempt/maxAttempts/delayMs);
 * auto_retry_end keeps working:true on success, only success:false sends
 * working:false (a successful retry means the turn is still running).
 */
export function forwardAutoRetryStatus(event: unknown, hooks: SessionTurnHooks): void {
  const e = event as {
    type?: string; attempt?: number; maxAttempts?: number; delayMs?: number;
    success?: boolean; errorMessage?: string;
  } | null;
  if (!e || typeof e.type !== 'string') return;
  if (e.type === 'auto_retry_start') {
    const waitSec = Math.round((e.delayMs ?? 0) / 1000);
    // SA4E-454 m3 Bug #3: a TIMEOUT retry says so (not only HTTP 429) — the
    // zombie worker of UAT 22:04 burned a 5-minute request into this.
    if (typeof e.errorMessage === 'string' && /request timed out/i.test(e.errorMessage)) {
      hooks.onWorkingStatus?.(true, `⏳ Timeout — đang thử lại lần ${e.attempt ?? 1}/${e.maxAttempts ?? '?'} sau ${waitSec}s…`);
      return;
    }
    hooks.onWorkingStatus?.(true, `Retry ${e.attempt ?? 1}/${e.maxAttempts ?? '?'} — waiting ${waitSec}s…`);
    return;
  }
  if (e.type === 'auto_retry_end') {
    if (e.success) hooks.onWorkingStatus?.(true, `Retry ${e.attempt ?? 1} succeeded — continuing…`);
    else hooks.onWorkingStatus?.(false, `Retry failed after ${e.attempt ?? 1} attempt(s)`);
  }
}

/** Merge the pump-level working-status sink into the turn hooks (when absent). */
export function withWorkingStatus<S extends WorkingStatusSink>(ctx: S, hooks: SessionTurnHooks): SessionTurnHooks {
  if (hooks.onWorkingStatus || !ctx.onWorkingStatus) return hooks;
  return { ...hooks, onWorkingStatus: ctx.onWorkingStatus };
}
