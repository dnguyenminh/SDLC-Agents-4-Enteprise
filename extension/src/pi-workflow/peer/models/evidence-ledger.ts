/**
 * SA4E-445 PHẦN 11 (EE10) — the SCHEMAS of the evidence ledger.
 *
 * (Split out of evidence-ledger.ts — the ledger file is a NEW file of this
 * effort and must stay inside the 200-line repo standard.)
 *
 * The ledger is the single source of truth for "what the worker really read".
 * The schema is the boundary that keeps a corrupted file from poisoning the
 * host (a bad entry is dropped, the rest of the ledger survives).
 */
import { z } from 'zod';

/** ONE entry of the ledger (one finished tool call). */
export const LedgerEntrySchema = z.object({
  id: z.string(),
  // SA4E-454 M2 (H3): the TERMINAL tools join the enum — a `command-exec`
  // entry proves what the model REALLY ran. Optional fields only ⇒ every old
  // entry still validates (100% backward compatible).
  tool: z.enum(['read', 'read_code_block', 'grep', 'find', 'code_search', 'ls', 'bash', 'run_command', 'execute_command']),
  kind: z.enum(['file-read', 'symbol-search', 'file-list', 'command-exec']),
  args: z.record(z.string(), z.unknown()),
  file: z.string().optional(),
  lineStart: z.number().optional(),
  lineEnd: z.number().optional(),
  // SA4E-454 M2 (H3): the REAL command string + the REAL exit code (when the
  // host can see one — an unknown code stays UNDEFINED, never fabricated).
  command: z.string().optional(),
  exitCode: z.number().optional(),
  symbols: z.array(z.string()).default([]),
  found: z.boolean(),
  contentHash: z.string().optional(),
  at: z.string(),
  findingId: z.string().optional(),
  // SA4E-445 JJ6: extra fields for error handling and result text
  result: z.string().optional(),
  isError: z.boolean().optional(),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

/** The state of ONE finding the worker is chasing (the EBV cursor). */
export const FindingStateSchema = z.object({
  id: z.string(),
  claim: z.string(),
  citations: z.array(z.string()),
  status: z.enum(['pending', 'reading', 'bound', 'unverifiable', 'done']),
  boundEntryIds: z.array(z.string()).default([]),
  missingRefs: z.array(z.string()).default([]),
  verdict: z.enum(['confirmed', 'refuted', 'unverifiable']).optional(),
  nudgeCount: z.number().int().default(0),
  updatedAt: z.string(),
});
export type FindingState = z.infer<typeof FindingStateSchema>;

/** The cursor of the ledger (the finding the worker is on). */
export const CursorStateSchema = z.object({
  findings: z.array(FindingStateSchema),
  activeId: z.string().nullable(),
});
export type CursorState = z.infer<typeof CursorStateSchema>;

/** The ledger FILE (the persisted shape). */
export const LedgerFileSchema = z.object({
  version: z.literal(1),
  sessionId: z.string(),
  workspaceRoot: z.string(),
  updatedAt: z.string(),
  entries: z.array(LedgerEntrySchema),
  cursor: CursorStateSchema,
});
export type LedgerFile = z.infer<typeof LedgerFileSchema>;
