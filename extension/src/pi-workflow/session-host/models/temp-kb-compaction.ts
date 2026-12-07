/**
 * Models and Zod schemas for Context Compaction Temp KB & Cross-Validation.
 * Stores offloaded thinking blocks, evicted tool outputs, and pruned turns
 * during context compaction so they can be cross-validated with the main context.
 */
import { z } from 'zod';

export const TempKbItemKindSchema = z.enum(['thinking', 'tool_result', 'pruned_turn']);
export type TempKbItemKind = z.infer<typeof TempKbItemKindSchema>;

export const ThinkingKeyPointsSchema = z.object({
  fileLineRefs: z.array(z.string()),
  verifiedFacts: z.array(z.string()),
  deadEnds: z.array(z.string()),
  openQuestions: z.array(z.string()),
  nextFocus: z.string().optional(),
  digest: z.string(),
});

export type ThinkingKeyPoints = z.infer<typeof ThinkingKeyPointsSchema>;

export const TempKbCompactedEntrySchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  sourceKey: z.string().min(1),
  kind: TempKbItemKindSchema,
  turnIndex: z.number().int().min(0),
  toolCallId: z.string().optional(),
  toolName: z.string().optional(),
  filePath: z.string().optional(),
  rawContent: z.string(),
  digest: z.string(),
  fileLineRefs: z.array(z.string()),
  verifiedFacts: z.array(z.string()),
  deadEnds: z.array(z.string()),
  kbId: z.number().int().nullable().default(null),
  timestamp: z.number().int(),
});

export type TempKbCompactedEntry = z.infer<typeof TempKbCompactedEntrySchema>;

export const TempKbFileSchema = z.object({
  entries: z.array(TempKbCompactedEntrySchema),
});

export interface TempKbValidationSummary {
  totalTempKbEntries: number;
  thinkingEntries: number;
  evictedToolEntries: number;
  confirmedRefs: string[];
  recoveredFindings: string[];
  flaggedDeadEnds: string[];
  validationBlock: string;
}
