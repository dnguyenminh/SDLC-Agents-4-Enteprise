/**
 * llama-server (router mode) context-window probe.
 *
 * `/v1/models` reports `context_length` = n_ctx_train, not the served window.
 * The served per-slot window is exposed by the model's own server through
 * `GET {origin}/props?model=<id>` → `default_generation_settings.n_ctx`.
 * Only call this for a model whose `status.value` is "loaded": the router
 * autoloads (and so starts) an unloaded model on the first request to it.
 */

/** Timeout for the props probe; the model server is local. */
const PROPS_TIMEOUT_MS = 2500;

/**
 * Read the served per-slot n_ctx of a LOADED llama-server model.
 * @param apiBase OpenAI-compatible base URL (e.g. http://localhost:1234/v1)
 * @param modelId id of a model already in the "loaded" state
 * @returns n_ctx, or undefined when the server has no /props or reports none
 */
export async function fetchLlamaServedContext(apiBase: string, modelId: string): Promise<number | undefined> {
  try {
    const origin = apiBase.replace(/\/v1\/?$/i, "");
    const url = `${origin}/props?model=${encodeURIComponent(modelId)}`;
    const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(PROPS_TIMEOUT_MS) });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { default_generation_settings?: { n_ctx?: number } };
    const n = json.default_generation_settings?.n_ctx;
    return typeof n === "number" && n > 0 ? n : undefined;
  } catch (err) {
    console.debug(`[llama-props] served n_ctx probe failed (non-fatal): ${(err as Error).message}`);
    return undefined;
  }
}
