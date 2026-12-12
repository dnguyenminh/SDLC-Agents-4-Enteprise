/**
 * Group C (design-c §4, §6): responsibility profile of an agent role and the
 * scope verdict of a task against it.
 */
import { z } from 'zod';

export const ScopeVerdictSchema = z.enum(['in_scope', 'out_of_scope', 'unknown']);
export type ScopeVerdict = z.infer<typeof ScopeVerdictSchema>;

export const ResponsibilityProfileSchema = z.object({
  role: z.string().min(1),
  source: z.enum(['file', 'fallback']),
  does: z.array(z.string()).max(60),
  doesNot: z.array(z.string()).max(20),
  cannotExecute: z.boolean(),
  summary: z.string().max(240),
});
export type ResponsibilityProfile = z.infer<typeof ResponsibilityProfileSchema>;

/**
 * Validates the output of `parsePersonaFromContent`, not the raw YAML. `label` and `outputDoc`
 * are optional because security-agent, sm-agent and ui-agent lack them.
 */
export const AgentFileFrontmatterSchema = z.object({
  name: z.string().min(1),
  role: z.string().min(1),
  capabilities: z.array(z.string()).min(1),
  advertise: z.string().optional(),
  label: z.string().optional(),
  outputDoc: z.string().optional(),
});

/** A profile plus the derived token arrays used by the matcher (not part of the schema). */
export interface LoadedProfile extends ResponsibilityProfile {
  doesTokens: string[][];
  doesNotTokens: string[][];
}

/** Result of matching a task against a profile. */
export interface MatchResult {
  verdict: ScopeVerdict;
  doesHits: number;
  doesNotHits: number;
  /** Closed-vocabulary pieces for the rejection reason (never copied from the message). */
  reasonVerb?: string;
  reasonObject?: string;
  executionRule: boolean;
}
