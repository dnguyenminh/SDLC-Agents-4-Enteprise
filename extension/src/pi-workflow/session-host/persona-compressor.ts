/**
 * SA4E-445 — LLM-based persona compression for small-context tiers.
 *
 * A large agent persona (e.g. sm-agent ~72K chars ≈ 9K tokens) can alone fill a
 * 16K model's static budget (9,151 tokens), so the session budget gate REJECTS
 * the turn with PI_CONTEXT_BUDGET_EXCEEDED. Hard truncation loses the persona's
 * rules; instead we ask the SAME chat LLM to summarize the persona into a
 * compact version that keeps the role, hard rules and constraints.
 *
 * Fail-open: no LLM / LLM error → section-preserving fallback (every markdown
 * heading survives; the budget is shared between the sections).
 * Cached by (persona + target) so the LLM runs at most once per persona — the
 * FALLBACK is cached too, so a 30 s timeout is paid once and not per worker.
 */
import type { BriefLlm } from '../peer/subagent-prompt.js';
import { debugLog } from '../../debug-logger';
import { CHARS_PER_TOKEN } from './persona-compressor-budget.js';
import { compressSectionsDeterministically } from './persona-compressor-sections.js';

/** Compressed-persona cache (host-lifetime; keyed by length + cheap hash). */
const cache = new Map<string, string>();
/** In-flight compressions keyed like cache (dedupes concurrent callers). */
const inflight = new Map<string, Promise<string>>();

function personaKey(persona: string, targetTokens: number): string {
  let h = 0;
  for (let i = 0; i < persona.length; i++) h = (h * 31 + persona.charCodeAt(i)) | 0;
  return `${persona.length}:${h}:${targetTokens}`;
}

/** Rough token estimate (chars/4) — matches the gate's estimator. */
export function estimatePersonaTokens(persona: string): number {
  return Math.ceil(persona.length / CHARS_PER_TOKEN);
}

/**
 * SA4E-445 / A8 — the deterministic fallback.
 *
 * The old fallback cut the persona at a fixed offset and lost 82 % of the
 * file (every section after the first). The new one keeps every markdown
 * heading and shares the budget between the sections.
 */
function truncate(persona: string, targetTokens: number): string {
  return compressSectionsDeterministically(persona, targetTokens);
}

/**
 * Return a persona that fits `targetTokens`. Compresses via the LLM when the
 * persona is too large; falls back to a hard truncation when no LLM is wired or
 * the LLM call fails/times out. Cached by persona content + target.
 */
export function compressPersona(
  persona: string,
  targetTokens: number,
  llm: BriefLlm | undefined,
): Promise<string> {
  const trimmed = (persona ?? '').trim();
  if (!trimmed || estimatePersonaTokens(trimmed) <= targetTokens) return Promise.resolve(trimmed);
  const key = personaKey(trimmed, targetTokens);
  const cached = cache.get(key);
  if (cached) return Promise.resolve(cached);
  // B1: concurrent workers of the same role share ONE compression call.
  const running = inflight.get(key);
  if (running) return running;
  const job = runCompression(trimmed, targetTokens, llm, key).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

/** One LLM compression attempt; falls back to the section-preserving cut (logged). */
async function runCompression(
  trimmed: string,
  targetTokens: number,
  llm: BriefLlm | undefined,
  key: string,
): Promise<string> {
  const compressed = llm ? await askLlm(trimmed, targetTokens, llm) : undefined;
  if (compressed) {
    const fitted = estimatePersonaTokens(compressed) <= targetTokens
      ? compressed
      : truncate(compressed, targetTokens);
    cache.set(key, fitted);
    return fitted;
  }
  // SA4E-445 / A8: the FALLBACK is cached too — the LLM timed out after 30 s
  // and every parallel worker repeated that timeout for the same persona.
  const fallback = truncate(trimmed, targetTokens);
  cache.set(key, fallback);
  return fallback;
}

/** Ask the LLM for a compressed persona; undefined when it failed or timed out. */
async function askLlm(trimmed: string, targetTokens: number, llm: BriefLlm): Promise<string | undefined> {
  try {
    const out = await llm.chat(
      [{
        role: 'user',
        content:
          `Compress the agent persona below to AT MOST ${targetTokens} tokens (~${targetTokens * CHARS_PER_TOKEN} chars). ` +
          'Keep: the role/identity, core responsibilities, hard rules (MUST/NEVER), and key constraints. ' +
          'Drop: verbose explanations, repeated examples, and long rationale. ' +
          'Output ONLY the compressed persona text — no preamble, no code fences.\n\n--- PERSONA ---\n' +
          trimmed,
      }],
      { maxTokens: Math.min(targetTokens * 2, 4000), signal: AbortSignal.timeout(30_000) },
    );
    return (out ?? '').trim() || undefined;
  } catch (err) {
    debugLog(`[persona-compressor] LLM compression failed, using the section-preserving fallback: ${(err as Error)?.message ?? err}`);
    return undefined;
  }
}

/** UG-evidence policy: from its marker to the next HTML marker (or end). */
const UG_BLOCK = /<!-- UG-EVIDENCE-POLICY -->[\s\S]*?(?=<!-- SA4E-385:PEERBUS-GUIDANCE:BEGIN -->|$)/;
/** Generic PeerBus guidance block (identical in every role). */
const PEERBUS_BLOCK = /<!-- SA4E-385:PEERBUS-GUIDANCE:BEGIN -->[\s\S]*?<!-- SA4E-385:PEERBUS-GUIDANCE:END -->/;

/**
 * B1: drop the boilerplate that is identical in every role persona (UG-evidence
 * policy + PeerBus guidance). Irrelevant to a review worker; the peer protocol
 * is delivered through tool guidelines.
 * @param persona - Full persona body
 * @returns Persona without the two boilerplate blocks
 */
export function stripPersonaBoilerplate(persona: string): string {
  return (persona ?? '').replace(UG_BLOCK, '').replace(PEERBUS_BLOCK, '').trim();
}