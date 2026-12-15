/**
 * SA4E-445 v2.6 — `worker_findings_recall` tool parameters.
 *
 * Split out of worker-findings-tool.ts (fix #9, gap e) so the advertised
 * schema and the runtime validation live next to each other.
 *
 * SA4E-454 dot 8 (UAT dogfood #2): the recall budget now SCALES with the
 * caller's real context window — a 16K coordinator keeps the old
 * 2000/6000 byte-exact behavior, a 32K gets 4000/12000, a 64K/128K cloud
 * gets 16000/32000. `executeRecall` clamps to the caller's tier at runtime.
 */
import { Type } from 'typebox';
import { z } from 'zod';

/** Hard ceiling the schema accepts (clamped down to the caller's tier at runtime). */
export const MAX_RECALL_CHARS_ABSOLUTE = 32000;

/** One recall-budget tier of the caller's context window. */
export interface RecallCharsTier {
  /** Windows up to this size (inclusive) use this tier. */
  maxWindow: number;
  defaultChars: number;
  maxChars: number;
}

/**
 * The tiers — ≤16K keeps the ORIGINAL 2000/6000 byte-exact; >16K..32K doubles;
 * >32K (64K/128K cloud) gets the wide budget so ~30 KB of worker entries fit
 * in ONE recall instead of being truncated at 6,000 chars.
 */
export const RECALL_CHARS_TIERS: readonly RecallCharsTier[] = [
  { maxWindow: 16384, defaultChars: 2000, maxChars: 6000 },
  { maxWindow: 32768, defaultChars: 4000, maxChars: 12000 },
  { maxWindow: Number.POSITIVE_INFINITY, defaultChars: 16000, maxChars: 32000 },
];

/** The tier of a context window (undefined/unknown/local → the 16K tier). */
export function recallCharsTierFor(nCtx: number | undefined): RecallCharsTier {
  const w = typeof nCtx === 'number' && nCtx > 0 ? nCtx : 16384;
  for (const t of RECALL_CHARS_TIERS) if (w <= t.maxWindow) return t;
  return RECALL_CHARS_TIERS[RECALL_CHARS_TIERS.length - 1]!;
}

/** JSON schema of the tool arguments (as advertised to the model). */
export const RecallParams = Type.Object({
  query: Type.String({ description: 'What you need from the findings (e.g. "confirmed DB bugs with file:line").' }),
  ids: Type.Optional(Type.Array(Type.Number(), { description: 'KB ids from the findings index (default: all).' })),
  maxChars: Type.Optional(Type.Number({ description: `Max chars to return (tier-scaled by your context window: default 2000/max 6000 at ≤16K, up to default 16000/max ${MAX_RECALL_CHARS_ABSOLUTE} above 32K).` })),
});

/**
 * Runtime validation (zod, per protocol rules). `maxChars` is OPTIONAL here —
 * the tier default is applied by the caller (it needs the caller's nCtx).
 */
export const RecallArgsSchema = z.object({
  query: z.string().trim().min(1),
  ids: z.array(z.number().int()).optional(),
  maxChars: z.number().int().min(200).max(MAX_RECALL_CHARS_ABSOLUTE).optional(),
});
