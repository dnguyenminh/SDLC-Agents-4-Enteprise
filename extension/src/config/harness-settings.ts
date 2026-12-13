/**
 * SA4E-454 — the fail-open reader of the Harness v2 settings.
 *
 * The Harness v2 (Doer → Checker → deterministic Gate) adds FIVE user
 * settings under `sdlcAgents.harness.*`:
 *   - `autoDelegate`        — auto | always | off        (default `auto`)
 *   - `verificationMode`    — fast | balanced | strict   (default `balanced`)
 *   - `thinkingCapChars`    — number, `0` = auto by nCtx  (default `0`)
 *   - `leanMediumMode`      — boolean, `true` = lean-12 at 32K/64K, `false` = standard/full (default `true`)
 *   - `cloudMaxConcurrency` — number, max parallel workers on cloud providers (default `3`, min `1`, max `5`)
 *
 * They must be readable OUTSIDE the VS Code host as well (unit tests, the
 * headless/non-VSCode runtime), so this module NEVER imports `vscode` at the
 * top level — it resolves the module lazily inside the read and degrades to
 * the documented DEFAULT when the host is absent, the key is missing, or the
 * value has the wrong type (fail-open, NEVER throw).
 *
 * THE PATTERN is the proven one of the repo (`services/worktree-open-folders.ts`
 * — a setting read that degrades gracefully outside the extension host).
 */

/** The auto-delegation modes of the Harness v2. */
export type AutoDelegateMode = 'auto' | 'always' | 'off';

/** The verification depths of the Harness v2 (Gate 1 / 2 / 3). */
export type VerificationMode = 'fast' | 'balanced' | 'strict';

/** The documented defaults (mirrors `extension/package.json`). */
export const DEFAULT_AUTO_DELEGATE_MODE: AutoDelegateMode = 'auto';
export const DEFAULT_VERIFICATION_MODE: VerificationMode = 'balanced';
export const DEFAULT_THINKING_CAP_CHARS = 0;
export const DEFAULT_LEAN_MEDIUM_MODE = true;
export const DEFAULT_CLOUD_MAX_CONCURRENCY = 3;

/** The five Harness v2 settings, already normalised. */
export interface HarnessSettings {
  autoDelegate: AutoDelegateMode;
  verificationMode: VerificationMode;
  thinkingCapChars: number;
  leanMediumMode: boolean;
  cloudMaxConcurrency: number;
}

/**
 * The `vscode` module — resolved LAZILY (only inside the extension host).
 * Outside the host the `require` throws (module not found) or is undefined
 * (ESM scope) — both are caught and degrade to the defaults.
 */
function getVscode(): any {
  try {
    return require('vscode');
  } catch {
    return undefined;
  }
}

/** Read ONE raw setting value (undefined when the host/key is absent). */
function readSetting(key: string): unknown {
  try {
    const config = getVscode()?.workspace?.getConfiguration?.('sdlcAgents');
    return config?.get?.(key);
  } catch {
    return undefined;
  }
}

/** Normalise the auto-delegation mode (anything unknown ⇒ the default). */
export function normalizeAutoDelegateMode(raw: unknown): AutoDelegateMode {
  if (raw === 'auto' || raw === 'always' || raw === 'off') return raw;
  return DEFAULT_AUTO_DELEGATE_MODE;
}

/** Normalise the verification mode (anything unknown ⇒ the default). */
export function normalizeVerificationMode(raw: unknown): VerificationMode {
  if (raw === 'fast' || raw === 'balanced' || raw === 'strict') return raw;
  return DEFAULT_VERIFICATION_MODE;
}

/** Normalise the thinking cap (a non-positive / non-number ⇒ auto = 0). */
export function normalizeThinkingCapChars(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return DEFAULT_THINKING_CAP_CHARS;
  return Math.floor(raw);
}

/** Normalise the lean-medium mode (anything unknown ⇒ the default). */
export function normalizeLeanMediumMode(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  return DEFAULT_LEAN_MEDIUM_MODE;
}

/** Normalise the cloud max concurrency (non-positive / non-number / out of range ⇒ the default). */
export function normalizeCloudMaxConcurrency(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 && raw <= 5) return Math.floor(raw);
  return DEFAULT_CLOUD_MAX_CONCURRENCY;
}

/** Read ALL FIVE settings (fail-open on every one of them). */
export function readHarnessSettings(): HarnessSettings {
  return {
    autoDelegate: normalizeAutoDelegateMode(readSetting('harness.autoDelegate')),
    verificationMode: normalizeVerificationMode(readSetting('harness.verificationMode')),
    thinkingCapChars: normalizeThinkingCapChars(readSetting('harness.thinkingCapChars')),
    leanMediumMode: normalizeLeanMediumMode(readSetting('harness.leanMediumMode')),
    cloudMaxConcurrency: normalizeCloudMaxConcurrency(readSetting('harness.cloudMaxConcurrency')),
  };
}

/** The auto-delegation mode of this turn (default `auto`). */
export function getAutoDelegateMode(): AutoDelegateMode {
  return normalizeAutoDelegateMode(readSetting('harness.autoDelegate'));
}

/** The verification depth of this turn (default `balanced`). */
export function getVerificationMode(): VerificationMode {
  return normalizeVerificationMode(readSetting('harness.verificationMode'));
}

/** The thinking-cap override in characters (`0` = auto by the window tier). */
export function getThinkingCapChars(): number {
  return normalizeThinkingCapChars(readSetting('harness.thinkingCapChars'));
}

/** The lean-medium mode (default `true` — lean-12 at 32K/64K, standard/full when `false`). */
export function getLeanMediumMode(): boolean {
  return normalizeLeanMediumMode(readSetting('harness.leanMediumMode'));
}

/** The cloud max concurrency (default `3`, min `1`, max `5`). */
export function getCloudMaxConcurrency(): number {
  return normalizeCloudMaxConcurrency(readSetting('harness.cloudMaxConcurrency'));
}
