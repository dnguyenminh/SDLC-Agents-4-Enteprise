/**
 * SA4E-459 Wave A — zod schema + key table for the `kbRag` admin config section.
 * Later waves append rows to KB_RAG_KEYS (and fields to the schema).
 */
import { z } from 'zod';
import type { KbRagSettingDef } from './models/KbRagSetting.js';

/**
 * Accepts a boolean or the strings 1/true/0/false (case-insensitive) and
 * normalises to boolean. Anything else fails validation.
 */
export const KbBooleanSchema = z.union([z.boolean(), z.string()]).transform((v, ctx) => {
  if (typeof v === 'boolean') return v;
  const s = v.trim().toLowerCase();
  if (s === '1' || s === 'true') return true;
  if (s === '0' || s === 'false') return false;
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be true/false (or 1/0)' });
  return z.NEVER;
});

/** Shipped default of hybrid search. Decided by the A5 gate: kept OFF, see documents/SA4E-461/OPEN-DECISION-HYBRID-FLAG.md. */
export const HYBRID_SEARCH_DEFAULT = false;

/** Definition table of the editable kbRag settings. */
export const KB_RAG_KEYS: readonly KbRagSettingDef[] = [
  {
    key: 'hybridSearchEnabled',
    envVar: 'KB_HYBRID_SEARCH_ENABLED',
    type: 'boolean',
    defaultValue: HYBRID_SEARCH_DEFAULT,
    requiresRestart: false,
    description: 'mem_search hybrid retrieval (BM25 + vector + graph fused by RRF). Off = legacy FTS + composite.',
  },
];

/** Settings schema (parsed output = effective values). */
export const KbRagSettingsSchema = z.object({
  hybridSearchEnabled: KbBooleanSchema,
});

/** Look up a definition by key. */
export function findKbRagDef(key: string): KbRagSettingDef | undefined {
  return KB_RAG_KEYS.find((d) => d.key === key);
}

/** Validate one key/value pair. Returns the normalised value or an error message. */
export function validateKbRagValue(key: string, value: unknown): { ok: true; value: boolean } | { ok: false; error: string } {
  const def = findKbRagDef(key);
  if (!def) return { ok: false, error: `Unknown kbRag key "${key}"` };
  const parsed = KbBooleanSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: `${key}: ${parsed.error.issues[0]?.message ?? 'invalid value'}` };
  return { ok: true, value: parsed.data };
}
