/**
 * 12-Factor P1-1 — Tool OUTPUT schemas (SA4E-411).
 *
 * Central registry of Zod schemas describing the JSON envelope each code-intel
 * tool returns. Handlers validate their result against these schemas BEFORE
 * serialising, so a malformed envelope becomes an explicit `SCHEMA_INVALID`
 * error instead of silently-broken JSON reaching the client.
 *
 * Adding a tool's output contract = one entry in TOOL_OUTPUT_SCHEMAS.
 */
import { z } from 'zod';

/** One located symbol (Tier 1 of get_module_context). */
export const LocatedSymbolSchema = z.object({
  name: z.string(),
  kind: z.string(),
  file: z.string(),
  line: z.number().optional(),
});

/** One call-graph neighbour (Tier 2a of get_module_context). */
export const GraphNodeSchema = z.object({
  node: z.string(),
  edge: z.string(),
  direction: z.enum(['out', 'in']),
});

/** One module-scoped KB rule card (Tier 2b of get_module_context). */
export const KbCardSchema = z.object({
  id: z.number(),
  summary: z.string(),
  type: z.string(),
  severity: z.string().optional(),
});

/** Full output envelope of `get_module_context`. */
export const ModuleContextResultSchema = z.object({
  module: z.string(),
  symbol: z.string().optional(),
  intent: z.string().optional(),
  located: z.array(LocatedSymbolSchema),
  graph: z.array(GraphNodeSchema),
  cards: z.array(KbCardSchema),
  budgetExhausted: z.boolean(),
  tokensUsed: z.number(),
});

/** Registry: tool name -> output schema. */
export const TOOL_OUTPUT_SCHEMAS: Record<string, z.ZodType> = {
  get_module_context: ModuleContextResultSchema,
};

/** Flatten a ZodError into a compact "path: message" string. */
function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((e) => `${e.path.join('.') || '(root)'}: ${e.message}`)
    .join('; ');
}

/**
 * Validate a tool's output value against its registered schema.
 * @returns { ok: true } when valid (or no schema registered — pass-through),
 *          { ok: false, error } with a human-readable reason otherwise.
 */
export function validateToolOutput(
  name: string,
  value: unknown,
): { ok: boolean; error?: string } {
  const schema = TOOL_OUTPUT_SCHEMAS[name];
  if (!schema) return { ok: true };
  const parsed = schema.safeParse(value);
  if (parsed.success) return { ok: true };
  return { ok: false, error: formatZodError(parsed.error) };
}

/** Build a SCHEMA_INVALID error envelope (12-Factor P1-1). */
export function schemaErrorEnvelope(message: string): string {
  return JSON.stringify({ error: { code: 'SCHEMA_INVALID', message } });
}

/** True when a parsed value is already an `{ error }` envelope. */
function isErrorEnvelope(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'error' in value;
}

/**
 * Validate an already-serialised tool output string (12-Factor P1-1).
 * Passes through existing `{ error }` envelopes; rejects malformed JSON and
 * schema violations with a SCHEMA_INVALID envelope instead of broken output.
 */
export function validateOutputString(name: string, raw: string): string {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return schemaErrorEnvelope('output is not valid JSON'); }
  if (isErrorEnvelope(value)) return raw;
  const check = validateToolOutput(name, value);
  return check.ok ? raw : schemaErrorEnvelope(check.error ?? 'output schema mismatch');
}