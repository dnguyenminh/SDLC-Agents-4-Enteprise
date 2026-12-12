/**
 * SA4E-445 W8 — LM Studio native context-window probe.
 *
 * LM Studio's OpenAI-compatible `/v1/models` OMITS `loaded_context_length` /
 * `max_context_length`, so the caller falls back to the native REST API
 * `GET {origin}/api/v0/models`, which reports the real `loaded_context_length`.
 */
/** The minimal model-entry shape the selector needs. */
export interface LmStudioModelEntry {
  id: string;
  loaded_context_length?: number;
  max_context_length?: number;
  context_length?: number;
  meta?: { n_ctx?: number };
}

/** Fetch the native LM Studio `/api/v0/models` and read the context window. */
export async function fetchLmStudioContextWindow(
  apiBase: string,
  preferredModelId: string | undefined,
  select: (data: LmStudioModelEntry[], preferred?: string) => number | undefined,
): Promise<number | undefined> {
  try {
    const origin = apiBase.replace(/\/v1\/?$/i, '');
    const res = await fetch(`${origin}/api/v0/models`, { method: 'GET', signal: AbortSignal.timeout(2500) });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { data?: LmStudioModelEntry[] };
    return Array.isArray(json.data) && json.data.length > 0 ? select(json.data, preferredModelId) : undefined;
  } catch {
    return undefined; // non-fatal
  }
}