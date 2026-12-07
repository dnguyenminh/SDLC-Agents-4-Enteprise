/**
 * openai-model-detect — local-server model & context window detection.
 * Extracted from OpenAIProvider (BR-18). Both helpers are non-fatal:
 * they log at debug level and return undefined so callers keep defaults.
 */
import { fetchLmStudioContextWindow } from './lmstudio-context.js';

/** Detect the first loaded model id from a local server /v1/models endpoint. */
export async function fetchFirstModelId(
  apiBase: string,
  cached?: string
): Promise<string | undefined> {
  if (cached) { return cached; }
  try {
    const response = await fetch(`${apiBase}/models`, {
      method: "GET",
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      const data = await response.json() as { data?: Array<{ id: string }> };
      const id = data.data?.[0]?.id;
      if (id) { return id; }
    }
  } catch (err) {
    console.debug(`[OpenAIProvider] model detection failed (non-fatal): ${(err as Error).message}`);
  }
  return undefined;
}

export interface LocalModelEntry {
  id: string;
  context_length?: number;
  max_model_len?: number;
  max_context_length?: number;
  loaded_context_length?: number;
  meta?: { n_ctx?: number };
  status?: { value?: string; args?: string[] };
}

function parseCtxSizeArg(args?: string[]): number | undefined {
  if (!Array.isArray(args)) return undefined;
  for (let i = 0; i < args.length; i++) {
    const raw = args[i] === "--ctx-size"
      ? args[i + 1]
      : args[i]?.startsWith("--ctx-size=")
        ? args[i].slice("--ctx-size=".length)
        : undefined;
    if (raw === undefined) continue;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

export function extractModelContextWindow(model?: LocalModelEntry): number | undefined {
  if (!model) return undefined;
  if (typeof model.loaded_context_length === "number" && model.loaded_context_length > 0) return model.loaded_context_length;
  if (typeof model.max_context_length === "number" && model.max_context_length > 0) return model.max_context_length;
  if (typeof model.context_length === "number" && model.context_length > 0) return model.context_length;
  if (typeof model.max_model_len === "number" && model.max_model_len > 0) return model.max_model_len;
  if (typeof model.meta?.n_ctx === "number" && model.meta.n_ctx > 0) return model.meta.n_ctx;
  return parseCtxSizeArg(model.status?.args);
}

function selectLocalContextWindow(
  models: LocalModelEntry[],
  preferredModelId?: string,
): number | undefined {
  const preferred = preferredModelId?.trim();
  if (preferred) {
    const exactCtx = extractModelContextWindow(models.find((m) => m.id === preferred));
    if (exactCtx !== undefined) return exactCtx;
  }
  for (const model of models) {
    if (model.status?.value === "loaded") {
      const ctx = extractModelContextWindow(model);
      if (ctx !== undefined) return ctx;
    }
  }
  for (const model of models) {
    const ctx = extractModelContextWindow(model);
    if (ctx !== undefined) return ctx;
  }
  return undefined;
}

/** Detect context window from /v1/models (LM Studio / llama-server / local servers). */
export async function detectLocalContextWindow(apiBase: string, preferredModelId?: string): Promise<number | undefined> {
  try {
    const response = await fetch(`${apiBase}/models`, {
      method: "GET",
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) {
      const data = await response.json() as { data?: LocalModelEntry[] };
      if (Array.isArray(data.data) && data.data.length > 0) {
        const result = selectLocalContextWindow(data.data, preferredModelId);
        if (result !== undefined) return result;
      }
    }
  } catch (err) {
    console.debug(`[OpenAIProvider] context window detection failed (non-fatal): ${(err as Error).message}`);
  }
  // SA4E-445 W8: LM Studio /v1/models omits loaded_context_length — try /api/v0/models.
  return await fetchLmStudioContextWindow(apiBase, preferredModelId, selectLocalContextWindow);
}
