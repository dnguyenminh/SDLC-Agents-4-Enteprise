/**
 * The LIVENESS PROBE of a silent worker: before the idle watchdog kills a
 * worker, the host (on behalf of the coordinator) asks the LLM server whether
 * the work is still being processed.
 *
 * Why: a worker is SILENT (no tool event, no thinking delta) while its model
 * call runs — a long compaction on a local LLM took 41 min live (2026-12-24).
 * Silence alone is not death. The probe tells the two apart:
 *   - `active`      — a slot of the server is processing AND its counters
 *                     moved since the previous probe (real progress);
 *   - `idle`        — the server answers but nothing is being processed (or a
 *                     processing slot made no progress since the last probe);
 *   - `unreachable` — the server does not answer;
 *   - `unknown`     — the server answers but exposes no slot API (cloud).
 * Source: llama-server `GET /slots` (per-model in router mode), else `/v1/models`.
 * Lives in session-host/: the peer module has NO network surface (AC7).
 */
import { getProviderContext } from '../peer/session-gateway-state.js';

/** The probe verdict. */
export type LivenessVerdict = 'active' | 'idle' | 'unreachable' | 'unknown';
/** One probe result; `progress` is compared with the next probe. */
export interface LivenessProbe { verdict: LivenessVerdict; detail: string; progress?: string }

/** Timeout of one probe request (the server is local). */
const PROBE_TIMEOUT_MS = 5000;

/** One llama-server slot (the fields the probe reads). */
interface Slot { id?: number; is_processing?: boolean; id_task?: number; n_decoded?: number; next_token?: Array<{ n_decoded?: number }> }

/** The origin of an OpenAI-compatible base URL (`…/v1` stripped). */
function originOf(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v1$/i, '');
}

/** GET `url` as JSON; undefined on a non-OK status; throws when unreachable. */
async function getJson(url: string): Promise<unknown | undefined> {
  const res = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
  return res.ok ? await res.json() : undefined;
}

/** The progress fingerprint of the processing slots (task id + decoded tokens). */
function progressOf(slots: Slot[]): string {
  return slots
    .filter((s) => s.is_processing === true)
    .map((s) => `${s.id}:${s.id_task}:${s.n_decoded ?? s.next_token?.[0]?.n_decoded ?? ''}`)
    .join('|');
}

/** The verdict of a slot list against the previous fingerprint. */
function verdictOfSlots(slots: Slot[], previous?: string): LivenessProbe {
  const progress = progressOf(slots);
  if (!progress) return { verdict: 'idle', detail: 'LLM server answers, no slot is processing' };
  if (previous !== undefined && previous === progress) {
    return { verdict: 'idle', detail: `LLM slot processing but NO progress since the last check (${progress})`, progress };
  }
  return { verdict: 'active', detail: `LLM is processing (${progress})`, progress };
}

/**
 * Ask the LLM server whether the worker's model work is still alive.
 * @param previousProgress the fingerprint of the previous probe of this worker
 */
export async function probeWorkerLiveness(previousProgress?: string): Promise<LivenessProbe> {
  const ctx = getProviderContext();
  if (!ctx?.baseUrl) return { verdict: 'unknown', detail: 'no LLM base URL known' };
  const origin = originOf(ctx.baseUrl);
  const model = ctx.configuredModelId ? `?model=${encodeURIComponent(ctx.configuredModelId)}` : '';
  try {
    const slots = await getJson(`${origin}/slots${model}`) ?? await getJson(`${origin}/slots`);
    if (Array.isArray(slots)) return verdictOfSlots(slots as Slot[], previousProgress);
    const models = await getJson(`${origin}/v1/models`);
    return models !== undefined
      ? { verdict: 'unknown', detail: 'LLM server answers but exposes no slot API' }
      : { verdict: 'unreachable', detail: 'LLM server returned an error' };
  } catch (err) {
    return { verdict: 'unreachable', detail: `LLM server unreachable: ${(err as Error).message}` };
  }
}
