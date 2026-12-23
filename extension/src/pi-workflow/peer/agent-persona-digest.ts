/**
 * SA4E-445 fix #4 — SHA-256 cached LLM digest for agent personas.
 *
 * Reads `.code-intel/agents/*.md`, strips the PEERBUS-GUIDANCE block,
 * calls LLM ONCE (on cache miss) to extract:
 *   - identity, scope/responsibilities, outputs, CANNOT-do
 *   - deterministic `hardConstraints` (lines with MUST/NEVER/⛔/MANDATORY)
 *
 * Cache: `.pi/cache/agent-persona-digests.json` — atomic write (temp→rename).
 * Fail-open: returns raw `personaBody` when no provider or error/timeout.
 *
 * Main entry point — re-exports from sub-modules.
 */
export {
  AgentPersonaDigest,
  AgentPersonaDigestCache,
} from './agent-persona-digest-types.js';

export {
  ensureAgentPersonaDigest,
  getAgentPersonaDigestSync,
  resolveAgentPersonaWithDigest,
} from './agent-persona-digest-core.js';

export { computeSha256 } from './agent-persona-digest-types.js';

export {
  stripPeerbusGuidance,
  extractHardConstraints,
  buildDigestPrompt,
  callLlmForDigest,
} from './agent-persona-digest-llm.js';

export {
  loadCache,
  saveCache,
  getCachedDigest,
} from './agent-persona-digest-cache.js';