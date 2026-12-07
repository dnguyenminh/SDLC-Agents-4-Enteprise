/**
 * B2 — zod schema for the LLM strategy-decider reply (protocol boundary).
 * Lenient on optional fields (bad values fall back to defaults) but strict on
 * `strategy`, which must be exactly "direct" or "delegate".
 */
import { z } from 'zod';

/** Raw decision as emitted by the model, before role/scope filtering. */
export const StrategyDecisionSchema = z.object({
  strategy: z.enum(['direct', 'delegate']),
  reason: z.string().catch(''),
  scopes: z.array(z.unknown()).catch([]),
  mode: z.unknown().catch('blocking'),
  roles: z.array(z.unknown()).catch([]),
});

/** Parsed raw decision. */
export type RawStrategyDecision = z.infer<typeof StrategyDecisionSchema>;
