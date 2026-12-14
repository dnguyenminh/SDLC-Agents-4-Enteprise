/**
 * B1 — persona sizing per context tier.
 *
 * Peer workers ALWAYS carry their role persona (workers used to get none, so
 * every worker looked like a generic coder). To stay inside small windows the
 * persona is stripped of the boilerplate shared by all roles and, if still
 * above the tier target, compressed (LLM, falling back to truncation).
 */
import { debugLog } from '../../debug-logger';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { getLeanMediumMode } from '../../config/harness-settings.js';
import { compressPersona, estimatePersonaTokens, stripPersonaBoilerplate } from './persona-compressor.js';
import { resolveBriefLlm } from './peer-approval.js';
import type { SessionHostOptions } from './types.js';

/** SA4E-454 1D-4b — the medium tiers are 16K < nCtx ≤ 65K (lean loadout zone). */
const MEDIUM_CONTEXT_WINDOW_CEILING = 65_536;

/**
 * Persona token target for a PEER WORKER by context window: 1200 on a 16K
 * window (13% of its ~9.1K static budget), 800 on 12K, 450 on the 8960
 * windows seen in UAT.
 */
export function workerPersonaTargetTokens(nCtx: number): number {
  if (nCtx >= 16000) return 1200;
  if (nCtx >= 12000) return 800;
  return 450;
}

/** Worker branch: strip shared boilerplate, then compress only if still too big. */
async function resolveWorkerPersona(
  opts: SessionHostOptions, persona: string, nCtx: number,
): Promise<string> {
  const stripped = stripPersonaBoilerplate(persona);
  const target = workerPersonaTargetTokens(nCtx);
  if (estimatePersonaTokens(stripped) <= target) return stripped;
  const compressed = await compressPersona(stripped, target, resolveBriefLlm(opts));
  debugLog(
    `[PiSessionHost] worker persona for ${opts.activeAgentId ?? '?'}: ` +
    `${persona.length} → ${compressed.length} chars (target=${target}t, nCtx=${nCtx})`,
  );
  return compressed;
}

/**
 * Persona to inject for this host. Workers always get one (compressed for
 * small windows); other agents keep the previous tier rules.
 * @param opts - Session host options (persona body, worker flag)
 * @param nCtx - Detected context window, if known
 */
export async function resolvePersonaForTier(
  opts: SessionHostOptions, nCtx: number | undefined,
): Promise<string | undefined> {
  const persona = opts.personaBody?.trim();
  if (!persona) return persona;
  if (typeof nCtx !== 'number' || nCtx <= 0) return persona;
  // SA4E-454 1D-4b: the medium tiers (16K < nCtx ≤ 65K) run the LEAN loadout
  // when leanMediumMode is on — the persona is sized there as well, not only
  // at ≤16K. Above 65K (or leanMediumMode off) the persona fits as-is.
  const mediumLean = nCtx > SMALL_CONTEXT_WINDOW_THRESHOLD
    && nCtx <= MEDIUM_CONTEXT_WINDOW_CEILING && getLeanMediumMode();
  if (nCtx > SMALL_CONTEXT_WINDOW_THRESHOLD && !mediumLean) return persona; // large model — persona fits
  if (opts.isPeerWorker) return resolveWorkerPersona(opts, persona, nCtx);
  const targetTokens = Math.max(2000, Math.floor(nCtx * 0.30));
  if (estimatePersonaTokens(persona) <= targetTokens) return persona;
  const compressed = await compressPersona(persona, targetTokens, resolveBriefLlm(opts));
  debugLog(
    `[PiSessionHost] persona compressed for ${opts.activeAgentId ?? '?'}: ` +
    `${persona.length} → ${compressed.length} chars (nCtx=${nCtx})`,
  );
  return compressed;
}
