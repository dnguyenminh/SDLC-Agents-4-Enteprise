/**
 * openai-model-detect — local-server model & context window detection.
 * Extracted from OpenAIProvider (BR-18). Both helpers are non-fatal:
 * they log at debug level and return undefined so callers keep defaults.
 */
import { fetchLmStudioContextWindow } from './lmstudio-context.js';
import { fetchLlamaServedContext } from './llama-props-context.js';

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

/** The numeric value of a `--flag <N>` / `--flag=<N>` / `-f <N>` / `-f=<N>` arg (undefined when absent/invalid). */
function numericFlagArg(args: string[], flags: readonly string[]): number | undefined {
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === undefined) continue;
    let raw: string | undefined;
    for (const flag of flags) {
      if (token === flag) raw = args[i + 1];
      else if (token.startsWith(`${flag}=`)) raw = token.slice(flag.length + 1);
      if (raw !== undefined) break;
    }
    if (raw === undefined) continue;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

/**
 * SA4E-454 dot 8.4.1 Muc 2 — the `--parallel` / `-np` slot count of a llama.cpp
 * launch. The KV pool (`--ctx-size`) is SHARED by the slots: each slot serves
 * `ctxSize / parallel`. Default 1 when absent or invalid.
 */
export function parseParallelArg(args?: string[]): number {
  if (!Array.isArray(args)) return 1;
  const n = numericFlagArg(args, ["--parallel", "-np"]);
  return n && n > 0 ? n : 1;
}

/**
 * SA4E-454 dot 8.4.1 Muc 2 — the per-slot SERVED window from the launch args:
 * `--ctx-size` (or `-c`) divided by `--parallel` / `-np`.
 *
 * LIVE EVIDENCE (dogfood 2026-12-16 11:40): `args: ["--ctx-size", "65536",
 * "--parallel", "2"]` served 32768/slot — reading 65536 pinned budget.nCtx at
 * 65.536 while the real per-slot window was 32.768. Old contract kept:
 * `["--ctx-size", "65536"]` (no parallel) ⇒ 65536 (HM7 test).
 */
export function servedCtxFromArgs(args?: string[]): number | undefined {
  if (!Array.isArray(args)) return undefined;
  const ctxSize = numericFlagArg(args, ["--ctx-size", "-c"]);
  if (!ctxSize || ctxSize <= 0) return undefined;
  return Math.floor(ctxSize / parseParallelArg(args));
}

/**
 * The context window the local server is SERVING right now.
 *
 * Priority (SA4E-445 HM7): llama.cpp reports `context_length` = `n_ctx_train`
 * (the TRAIN window, e.g. 262144) while `meta.n_ctx` = the real per-slot
 * SERVED limit (e.g. 16384 — the value its own HTTP 400 quotes). The served
 * window must win, so `meta.n_ctx` is read BEFORE `context_length`.
 * LM Studio / vLLM / OpenRouter expose no `meta.n_ctx`, so their behaviour is
 * unchanged.
 */
export function extractModelContextWindow(model?: LocalModelEntry): number | undefined {
  if (!model) return undefined;
  if (typeof model.loaded_context_length === "number" && model.loaded_context_length > 0) return model.loaded_context_length;
  if (typeof model.max_context_length === "number" && model.max_context_length > 0) return model.max_context_length;
  if (typeof model.meta?.n_ctx === "number" && model.meta.n_ctx > 0) return model.meta.n_ctx;
  // llama.cpp launch args — `--ctx-size` is the whole KV POOL divided by
  // `--parallel` (the per-slot served window, SA4E-454 dot 8.4.1). Read BEFORE
  // `context_length`, which llama-server reports as n_ctx_train (e.g. 262144).
  const served = servedCtxFromArgs(model.status?.args);
  if (served !== undefined) return served;
  if (typeof model.context_length === "number" && model.context_length > 0) return model.context_length;
  if (typeof model.max_model_len === "number" && model.max_model_len > 0) return model.max_model_len;
  return undefined;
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

/**
 * The served window of the preferred model (or the first loaded one) via the
 * llama-server `/props` API. Skips models that are not "loaded" so the probe
 * never triggers a router autoload.
 */
async function probeLoadedModelContext(
  apiBase: string,
  models: LocalModelEntry[],
  preferredModelId?: string,
): Promise<number | undefined> {
  const preferred = preferredModelId?.trim();
  const target = preferred
    ? models.find((m) => m.id === preferred)
    : models.find((m) => m.status?.value === "loaded");
  if (!target || target.status?.value !== "loaded") return undefined;
  return await fetchLlamaServedContext(apiBase, target.id);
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
        // Ask the loaded model's own server for its served n_ctx (the API is the source of truth).
        const served = await probeLoadedModelContext(apiBase, data.data, preferredModelId);
        if (served !== undefined) return served;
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
