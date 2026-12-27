/**
 * DEFECT-CHAT16K-08 (Layer 3) — `before_provider_request` payload guard.
 * Prevents `@earendil-works/pi-ai`'s hardcoded `CONTEXT_SAFETY_TOKENS = 4096`
 * from clamping `max_tokens` down to `1` when real context headroom >= 1024
 * tokens remains. Non-mutating, never exceeds `contextWindow`.
 *
 * SA4E-454 dot 8.4.1 Muc 1: the `<= 32768` gate is GONE — a stale registry
 * window (16384 fallback) squeezed `max_tokens` to 1 on a 32K/64K server too
 * (dogfood 2026-12-16: `17.973 > 16.384` ⇒ `max_tokens = 1` ⇒ `stop=length`
 * after "Let"). ANY window with real headroom gets the safe floor.
 */
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import { logger } from '../../logger.js';

export const SMALL_PAYLOAD_CONTEXT_LIMIT = 32768;
export const MIN_SAFE_OUTPUT_TOKENS = 1024;
export const PAYLOAD_SAFETY_HEADROOM = 512;
export const SMALL_PAYLOAD_FLOOR_EXTENSION_NAME = 'sa4e-small-context-payload-floor';

const CONSERVATIVE_CHARS_PER_TOKEN = 3.5;

export interface SmallContextPayloadFloorOptions {
  contextWindow: number;
  modelMaxTokens?: number;
}

function safeJsonLength(value: unknown): number {
  if (value == null) return 0;
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

/** Conservative prompt-token estimate over outgoing messages + tools + system payload. */
export function estimatePayloadPromptTokens(payload: Record<string, unknown>): number {
  const chars =
    safeJsonLength(payload.messages) +
    safeJsonLength(payload.tools) +
    safeJsonLength(payload.system);
  return Math.ceil(chars / CONSERVATIVE_CHARS_PER_TOKEN);
}

function findClampedMaxTokensField(
  payload: Record<string, unknown>,
): { field: 'max_tokens' | 'max_completion_tokens'; value: number } | undefined {
  for (const field of ['max_tokens', 'max_completion_tokens'] as const) {
    const val = payload[field];
    if (typeof val === 'number' && Number.isFinite(val) && val < MIN_SAFE_OUTPUT_TOKENS) {
      return { field, value: val };
    }
  }
  return undefined;
}

function computeFloorTarget(
  opts: SmallContextPayloadFloorOptions,
  approxPromptTokens: number,
): { target: number; headroom: number } | undefined {
  const headroom = Math.floor(opts.contextWindow - approxPromptTokens - PAYLOAD_SAFETY_HEADROOM);
  if (headroom < MIN_SAFE_OUTPUT_TOKENS) return undefined;
  const modelCap =
    typeof opts.modelMaxTokens === 'number' && Number.isFinite(opts.modelMaxTokens) && opts.modelMaxTokens > 0
      ? Math.floor(opts.modelMaxTokens)
      : Math.max(MIN_SAFE_OUTPUT_TOKENS, Math.floor(opts.contextWindow * 0.25));
  return { target: Math.min(modelCap, Math.max(MIN_SAFE_OUTPUT_TOKENS, headroom)), headroom };
}

/**
 * Raises a squeezed `max_tokens` / `max_completion_tokens` (< 1024) on a small-context
 * provider payload to `min(modelMaxTokens, max(1024, contextWindow - approxPrompt - 512))`
 * ONLY when real headroom >= 1024 tokens exists. Returns `undefined` for no-op.
 */
export function applySmallContextMaxTokensFloor(
  payload: unknown,
  opts: SmallContextPayloadFloorOptions,
): Record<string, unknown> | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
  if (!Number.isFinite(opts.contextWindow) || opts.contextWindow <= 0) return undefined;
  const rec = payload as Record<string, unknown>;
  const clamped = findClampedMaxTokensField(rec);
  if (!clamped) return undefined;
  const approxPromptTokens = estimatePayloadPromptTokens(rec);
  const floor = computeFloorTarget(opts, approxPromptTokens);
  if (!floor || floor.target <= clamped.value) return undefined;
  logger.info('PI_SMALL_CONTEXT_MAX_TOKENS_FLOOR', {
    field: clamped.field, from: clamped.value, to: floor.target,
    contextWindow: opts.contextWindow, approxPromptTokens, headroom: floor.headroom,
  });
  return { ...rec, [clamped.field]: floor.target };
}

/** Hidden InlineExtension registering the `before_provider_request` floor guard. */
export function createSmallContextPayloadExtension(
  opts: SmallContextPayloadFloorOptions,
): InlineExtension {
  return {
    name: SMALL_PAYLOAD_FLOOR_EXTENSION_NAME,
    hidden: true,
    factory: (pi) => {
      pi.on('before_provider_request', (event) => applySmallContextMaxTokensFloor(event.payload, opts));
    },
  };
}
