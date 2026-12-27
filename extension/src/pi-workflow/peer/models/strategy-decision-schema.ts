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
  // SA4E-454 fix: default 'high' — a legacy reply (or a model that omits the
  // field) must NOT be treated as uncertain and forced into a 2nd LLM debate
  // call on every turn. Only an explicit "low" triggers the debate.
  confidence: z.enum(['high', 'low']).catch('high'),
  lesson: z.any().optional(),
  // SA4E-454 Part 1: access mode — optional, defaults to 'write' for backward compat
  accessMode: z.enum(['read-only', 'write']).optional(),
});

/** Parsed raw decision. */
export type RawStrategyDecision = z.infer<typeof StrategyDecisionSchema>;
