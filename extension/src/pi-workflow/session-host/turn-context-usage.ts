/**
 * SA4E-454 m3 Bug #5 — realtime context usage from the Pi SDK.
 *
 * `message_end` carries the assistant message WITH its real `usage`
 * (source of truth — see repetitive-guard-observers.ts `messageEndUsage`).
 * Every assistant step (after each LLM/tool call) reports the LIVE context
 * size, so the chat gauge updates in realtime instead of only after the
 * whole turn. A zero/degenerate usage never wipes a good value.
 */
import type { SessionTurnHooks } from './turn-guards.js';
import { getSessionTelemetry } from './session-parametric-telemetry.js';

/** The pump-level sink shape (`TurnPumpContext.onContextUsage`). */
export interface ContextUsageSink {
  onContextUsage?: (usedTokens: number, maxTokens?: number) => void;
}

/** The usage block of one assistant message (input + cacheRead + output). */
interface MessageUsage {
  totalTokens?: unknown;
  input?: unknown;
  cacheRead?: unknown;
  output?: unknown;
}

/** Extract the live total tokens of a `message_end` assistant message. */
export function messageEndLiveTokens(event: unknown): number | undefined {
  const e = event as { type?: unknown; message?: { role?: unknown; usage?: unknown } } | null;
  if (!e || e.type !== 'message_end') return undefined;
  const message = e.message;
  if (!message || message.role !== 'assistant' || !message.usage || typeof message.usage !== 'object') {
    return undefined;
  }
  const u = message.usage as MessageUsage;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const total = num(u.totalTokens) || (num(u.input) + num(u.cacheRead) + num(u.output));
  return total > 0 ? Math.floor(total) : undefined;
}

/** Forward one SDK event to the context-usage hook and live parametric telemetry. */
export function forwardContextUsage(
  event: unknown,
  hooks: SessionTurnHooks,
  maxTokens?: number,
  sessionKey?: string,
  promptChars?: number,
): void {
  const live = messageEndLiveTokens(event);
  if (live === undefined) return;
  if (sessionKey) {
    const rawInput = (event as { message?: { usage?: { input?: unknown } } })?.message?.usage?.input;
    const inputTokens = typeof rawInput === 'number' && Number.isFinite(rawInput) && rawInput > 0 ? rawInput : undefined;
    try { getSessionTelemetry(sessionKey).observe({ promptChars, inputTokens, totalTokens: live }); } catch { /* fail-open */ }
  }
  try { hooks.onContextUsage?.(live, maxTokens); } catch { /* the gauge must never break the turn */ }
}

/** Merge the pump-level context-usage sink into the turn hooks (when absent). */
export function withContextUsage<S extends ContextUsageSink>(ctx: S, hooks: SessionTurnHooks): SessionTurnHooks {
  if (hooks.onContextUsage || !ctx.onContextUsage) return hooks;
  return { ...hooks, onContextUsage: ctx.onContextUsage };
}
