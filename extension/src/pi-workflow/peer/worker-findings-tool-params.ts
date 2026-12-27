/**
 * SA4E-445 v2.6 — `worker_findings_recall` tool parameters.
 *
 * Split out of worker-findings-tool.ts (fix #9, gap e) so the advertised
 * schema and the runtime validation live next to each other.
 *
 * SA4E-454 dot 8 (UAT dogfood #2): the recall budget SCALES with the caller's
 * real context window. SA4E-454 dot 8.4: the scaling is PROPORTIONAL
 * (`proportionalRecallChars(usable)`, [6K, 36K]) — the 16K/32K/>32K tier
 * table is gone. `executeRecall` clamps to the caller's tier at runtime.
 */
import { Type } from 'typebox';
import { z } from 'zod';
import { proportionalRecallChars, usableFromNCtx } from '../../pi-agent/proportional-budget.js';

/** Hard ceiling the schema accepts (clamped down to the caller's tier at runtime). */
export const MAX_RECALL_CHARS_ABSOLUTE = 36000;

/** One recall-budget tier of the caller's context window. */
export interface RecallCharsTier {
  /** Windows up to this size (inclusive) use this tier. */
  maxWindow: number;
  defaultChars: number;
  maxChars: number;
}

/** The window an UNKNOWN nCtx is budgeted for (conservative local default). */
const UNKNOWN_WINDOW_NCTX = 16384;

/**
 * SA4E-454 dot 8.4 — the recall budget is PROPORTIONAL (continuous):
 * `proportionalRecallChars(usable)` = 30% of usable tokens at 3.5 chars/token,
 * [6K, 36K]. The old 16K/32K/>32K tier table is gone; `defaultChars` is half
 * of `maxChars` (a focused question needs less than the ceiling).
 */
export function recallCharsTierFor(nCtx: number | undefined): RecallCharsTier {
  const w = typeof nCtx === 'number' && nCtx > 0 ? nCtx : UNKNOWN_WINDOW_NCTX;
  const maxChars = proportionalRecallChars(usableFromNCtx(w));
  return { maxWindow: Number.POSITIVE_INFINITY, defaultChars: Math.floor(maxChars * 0.5), maxChars };
}

/** JSON schema of the tool arguments (as advertised to the model). */
export const RecallParams = Type.Object({
  query: Type.String({ description: 'What you need from the findings (e.g. "confirmed DB bugs with file:line").' }),
  ids: Type.Optional(Type.Array(Type.Number(), { description: 'KB ids from the findings index (default: all).' })),
  maxChars: Type.Optional(Type.Number({ description: `Max chars to return (proportional to your context window: about half of ${MAX_RECALL_CHARS_ABSOLUTE} chars at most, scaled down on small windows).` })),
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
