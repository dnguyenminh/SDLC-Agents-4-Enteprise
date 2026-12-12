// SA4E-445 — the CONTEXT WINDOW of one model entry (the preflight probe).
//
// WHY a separate module: the probe (`live-e2e-probe.mjs`) must read the SERVED
// context window exactly like the extension does
// (`extension/src/mcp/providers/openai-model-detect.ts::extractModelContextWindow`).
// The two chains drifted apart once (the probe read `context_length` FIRST ⇒
// it planned a 262144-token prompt for a 16384-token slot).
//
// SA4E-450 (TA F4) — the `--ctx-size` parsing is now IDENTICAL to the
// extension's `parseCtxSizeArg`:
//   - `--ctx-size <value>` (the value is the NEXT arg) or `--ctx-size=<value>`;
//   - `Number.parseInt(raw, 10)` — `65536abc` ⇒ 65536;
//   - the FIRST finite value > 0 wins (an invalid value is SKIPPED, the scan
//     continues — `--ctx-size --foo --ctx-size=131072` ⇒ 131072);
//   - the flag must be EXACT: `--ctx-size-foo=99` is not the flag.

/**
 * The `--ctx-size` launch arg of a llama.cpp server (the whole KV pool).
 *
 * @param {string[]} [args] - The launch args of the model
 * @returns {number|undefined} The parsed size (undefined when there is none)
 */
export function parseCtxSizeArg(args) {
  if (!Array.isArray(args)) return undefined;
  for (let i = 0; i < args.length; i++) {
    const raw = args[i] === '--ctx-size'
      ? args[i + 1]
      : typeof args[i] === 'string' && args[i].startsWith('--ctx-size=')
        ? args[i].slice('--ctx-size='.length)
        : undefined;
    if (raw === undefined) continue;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

/**
 * The context window of one model entry.
 *
 * Priority (SA4E-445 HM7 — the SAME chain as the extension): llama.cpp reports
 * `context_length` = `n_ctx_train` (the TRAIN window, e.g. 262144) while
 * `meta.n_ctx` = the real per-slot SERVED limit (e.g. 16384 — the value its
 * own HTTP 400 quotes) ⇒ the SERVED window must win, so `meta.n_ctx` is read
 * BEFORE `context_length`. The `--ctx-size` launch arg (the whole KV pool) is
 * the LAST resort.
 *
 * @param {object} entry - One entry of `/v1/models`
 * @returns {number|undefined} The served window (undefined when there is none)
 */
export function contextWindowOf(entry) {
  const candidates = [
    entry?.loaded_context_length,
    entry?.max_context_length,
    entry?.meta?.n_ctx,
    entry?.context_length,
    entry?.max_model_len,
    parseCtxSizeArg(entry?.status?.args),
  ];
  const found = candidates.find((v) => typeof v === 'number' && v > 0);
  return found ?? undefined;
}
