/**
 * SA4E-445 W8 — merge the LM Studio native context window into gateway models.
 *
 * LM Studio's `/v1/models` omits `loaded_context_length`; the native
 * `GET {origin}/api/v0/models` reports it. This helper fills the missing
 * `contextWindow` of each model from that endpoint (non-fatal, 2.5 s timeout).
 */
import { debugLog } from '../debug-logger';

/** A gateway model that may be missing its context window. */
export interface ContextWindowModel {
  id: string;
  contextWindow?: number;
}

/** Build a map of modelId → context window from the v0 payload. */
function contextWindowMap(
  data: Array<{ id?: string; loaded_context_length?: number; max_context_length?: number; context_length?: number }> | undefined,
): Map<string, number> {
  const byId = new Map<string, number>();
  for (const m of data ?? []) {
    if (typeof m.id !== 'string') continue;
    const cw = m.loaded_context_length ?? m.max_context_length ?? m.context_length;
    if (typeof cw === 'number' && cw > 0) byId.set(m.id, cw);
  }
  return byId;
}

/** Fetch `/api/v0/models` and fill the missing `contextWindow` of each model. */
export async function mergeLmStudioContextWindows(
  models: ContextWindowModel[], cleanBase: string, headers: Record<string, string>,
): Promise<void> {
  if (models.length === 0 || !models.some((m) => m.contextWindow === undefined)) return;
  const origin = cleanBase.replace(/\/v1\/?$/i, '');
  const controller = new AbortController();
  // The timeout bounds the WHOLE exchange (headers + body) and is always cleared.
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${origin}/api/v0/models`, { method: 'GET', headers, signal: controller.signal });
    if (!res.ok) return;
    const json = (await res.json()) as { data?: Array<{ id?: string; loaded_context_length?: number; max_context_length?: number; context_length?: number }> };
    const byId = contextWindowMap(json.data);
    for (const entry of models) {
      if (entry.contextWindow === undefined) entry.contextWindow = byId.get(entry.id);
    }
  } catch (err) {
    // Non-fatal: the models keep the context window they already had.
    debugLog(`[LmStudioContext] /api/v0/models merge failed: ${(err as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}