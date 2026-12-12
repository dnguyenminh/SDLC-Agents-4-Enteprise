/**
 * SA4E-445 v2.6 — `worker_findings_recall` tool parameters.
 *
 * Split out of worker-findings-tool.ts (fix #9, gap e) so the advertised
 * schema and the runtime validation live next to each other.
 */
import { Type } from 'typebox';
import { z } from 'zod';

/** Default / max chars returned per recall (keeps the parent's context dense). */
const DEFAULT_RECALL_CHARS = 2000;
const MAX_RECALL_CHARS = 6000;

/** JSON schema of the tool arguments (as advertised to the model). */
export const RecallParams = Type.Object({
  query: Type.String({ description: 'What you need from the findings (e.g. "confirmed DB bugs with file:line").' }),
  ids: Type.Optional(Type.Array(Type.Number(), { description: 'KB ids from the findings index (default: all).' })),
  maxChars: Type.Optional(Type.Number({ description: `Max chars to return (default ${DEFAULT_RECALL_CHARS}, max ${MAX_RECALL_CHARS}).` })),
});

/** Runtime validation of the tool arguments (zod, per protocol rules). */
export const RecallArgsSchema = z.object({
  query: z.string().trim().min(1),
  ids: z.array(z.number().int()).optional(),
  maxChars: z.number().int().min(200).max(MAX_RECALL_CHARS).default(DEFAULT_RECALL_CHARS),
});
