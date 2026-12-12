/**
 * Test-infra: the injected `workspace.getConfiguration(...)` values.
 *
 * WHY a separate module: `vscode.ts` is the ALIAS TARGET of the `vscode`
 * module id (see extension/vitest.config.ts) and it already sits at the
 * 200-line repo budget — the injection seam lives here so the mock file
 * itself does NOT grow past the limit.
 *
 * BEHAVIOUR CONTRACT (back-compatible):
 *   - NO injection  → `get()` returns `undefined` (the legacy behaviour every
 *     existing unit test relies on — a partial config must NOT start
 *     returning defaults and silently change production branches).
 *   - WITH injection → the injected value wins; a key that was not injected
 *     falls back to the caller's default value.
 *
 * The keys are the DOTTED suffixes inside the `sdlcAgents` section
 * (`llm.provider`, `llm.model`, `llm.lmstudio.baseUrl`, …). A fully
 * qualified key (`sdlcAgents.llm.provider`) is accepted too.
 */

/** The injected values (null = the legacy "undefined" behaviour). */
let injected: Record<string, unknown> | null = null;

/** Inject the values the `sdlcAgents` section returns (test-infra only). */
export function __setConfigurationValues(values: Record<string, unknown>): void {
  injected = { ...values };
}

/** Drop the injected values — the mock returns `undefined` again. */
export function __resetConfigurationValues(): void {
  injected = null;
}

/** The `get()` of the mocked configuration section. */
export function configGet(section: string | undefined, key: string, defaultValue?: unknown): unknown {
  if (!injected) return undefined;
  const full = section ? `${section}.${key}` : key;
  if (full in injected) return injected[full];
  if (key in injected) return injected[key];
  return defaultValue;
}
