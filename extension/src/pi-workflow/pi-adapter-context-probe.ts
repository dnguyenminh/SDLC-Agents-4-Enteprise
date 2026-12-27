import type { LlmProvider } from '../mcp/llm-provider';
import { debugError } from '../debug-logger.js';

export interface ContextProbeState {
  probeDone: boolean;
  detectedWindow?: number;
  /** SA4E-370: number of async probe attempts made (for retry bookkeeping). */
  attempts?: number;
}

/** SA4E-370: a failed probe may be retried up to this many total attempts. */
const MAX_PROBE_ATTEMPTS = 3;

/**
 * FIX E: context-window detection helper extracted from PiWorkflowAdapter
 * to keep the adapter within the 200-line standard.
 * SA4E-370: a failed probe no longer locks the state permanently — it is
 * retried on the next call until a window is detected or attempts run out.
 */
/** The async probe attempt (split out — the retry policy is the same concern). */
async function probeProviderWindow(provider: LlmProvider, state: ContextProbeState): Promise<void> {
  state.attempts = (state.attempts ?? 0) + 1;
  try {
    const detected = await provider.detectContextWindow?.();
    const windowSize = typeof detected === 'number' && detected > 0 ? detected : provider.getContextWindow?.();
    if (windowSize > 0) state.detectedWindow = windowSize;
  } catch (err) {
    debugError('[ContextProbe] detectContextWindowEarly failed', err as Error);
  }
  // SA4E-370: retry on the next call until detected or attempts exhausted.
  state.probeDone = state.detectedWindow !== undefined || state.attempts >= MAX_PROBE_ATTEMPTS;
}

export async function detectContextWindowEarlyHelper(
  provider: LlmProvider | undefined,
  state: ContextProbeState
): Promise<void> {
  if (state.probeDone) return;
  if (!provider) {
    // One-shot lock: nothing to probe against.
    state.probeDone = true;
    return;
  }
  if (typeof provider.detectContextWindow !== 'function') {
    // One-shot lock: no async probe to retry; the synchronous window is final.
    state.probeDone = true;
    if (typeof provider.getContextWindow === 'function') {
      const windowSize = provider.getContextWindow();
      if (windowSize > 0) state.detectedWindow = windowSize;
    }
    return;
  }
  await probeProviderWindow(provider, state);
}

export function getDetectedContextWindowHelper(
  provider: LlmProvider | undefined,
  state: ContextProbeState
): number | undefined {
  if (state.detectedWindow !== undefined) return state.detectedWindow;
  // SA4E-370: only trust the provider's synchronous window after a real probe
  // attempt happened — before that it may still hold a placeholder (8192).
  if (state.probeDone && provider && typeof provider.getContextWindow === 'function') {
    const w = provider.getContextWindow();
    if (w > 0) { state.detectedWindow = w; }
  }
  return state.detectedWindow;
}

/**
 * SA4E-454 dot 8.4.1 Muc 3 — the probe-state slot of an adapter instance.
 * `AdapterCore` keeps `contextProbeState` PROTECTED and the file is frozen at
 * its 501-line size debt, so the model-switch path reaches the slot through
 * this narrow accessor instead of widening the core file.
 */
export function probeStateOf(adapter: unknown): ContextProbeState | undefined {
  const state = (adapter as { contextProbeState?: ContextProbeState } | undefined)?.contextProbeState;
  return state && typeof state === 'object' ? state : undefined;
}

/**
 * SA4E-454 dot 8.4.1 Muc 3 — force the NEXT `detectContextWindowEarly()` to
 * re-probe: the user switched models and the cached window belongs to the OLD
 * model (dogfood: Bonsai-8B's 17664 was reused for qwen-text's 32768).
 */
export function resetContextProbeState(state: ContextProbeState): void {
  state.probeDone = false;
  state.detectedWindow = undefined;
  state.attempts = 0;
}

/**
 * SA4E-445 — parse the REAL context window from a provider
 * exceed_context_size_error message (the provider is ground truth; probes and
 * config can be stale/wrong — UAT: assumed 16384 while the server enforced
 * 8960, so every verifier request died with "11482 > 8960").
 *
 * Recognized shapes:
 *   exceed_context_size_error: 11482 > 8960
 *   "n_ctx": 8960
 *   available context size (8960 tokens)
 *   This model's maximum context length is 8960 tokens
 */
export function parseExceedContextWindow(errMessage: string): number | undefined {
  const patterns = [
    /n_ctx["\s:]+(\d+)/i,
    /available context size \((\d+) tokens\)/i,
    /maximum context length is (\d+) tokens/i,
    />\s*(\d+)\s*$/m,
  ];
  for (const re of patterns) {
    const m = errMessage.match(re);
    const val = m?.[1] ? Number.parseInt(m[1], 10) : NaN;
    if (Number.isFinite(val) && val > 0) return val;
  }
  return undefined;
}
