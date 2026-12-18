/**
 * SA4E-445 Z3 — the model of a STRUCTURED finding.
 *
 * The worker used to return free-form Markdown, so the system had to keep 7
 * regex modules (finding-citations, finding-line-content, finding-verify-run,
 * report-sanitize, report-block-downgrade, report-verdict-marker,
 * report-missing-files) to guess what the model meant. With `submit_finding`
 * the model hands the HOST a typed record and the host verifies it against the
 * REAL source on disk BEFORE it is accepted.
 */
import { z } from 'zod';

/**
 * SA4E-445 PHẦN 18 (`N1`) — the SIZE LIMITS of a structured finding.
 *
 * ONE source of truth: the Zod validator (what the host enforces) and the
 * TypeBox tool schema (what the MODEL sees) MUST declare the same numbers —
 * the drift let the model submit a 512-char quote and be rejected for a
 * limit it could not know.
 */
/**
 * SA4E-454 dot 8.7.24 — the `quoted_code` cap raised 400 → 2000.
 *
 * A verified finding is stored in the KB (NOT in the model's live context), so
 * the old 400-char cap (~10-15 lines) was unsatisfiable for a REAL code region
 * (the live `submit_finding` failures quoted a 16-line range > 400 chars and
 * were rejected in a loop). 2000 chars (~40-60 lines) fits a real region while
 * still bounding the record. Zod + the TypeBox tool schema + the reject hint all
 * interpolate THIS constant, so they can never drift apart.
 */
export const STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS = 2000;
export const STRUCTURED_FINDING_MAX_SYMPTOM_CHARS = 500;
export const STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS = 500;

/** The payload the model sends to `submit_finding`. */
export const StructuredFindingInputSchema = z.object({
  file_path: z.string().min(1),
  start_line: z.number().int().min(1),
  end_line: z.number().int().min(1),
  quoted_code: z.string().min(4).max(STRUCTURED_FINDING_MAX_QUOTED_CODE_CHARS),
  symbol: z.string().optional(),
  severity: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']),
  symptom: z.string().min(10).max(STRUCTURED_FINDING_MAX_SYMPTOM_CHARS),
  root_cause: z.string().min(10).max(STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS),
});

/** The payload + the line-order rule (`end_line` must not precede `start_line`). */
export const StructuredFindingSchema = StructuredFindingInputSchema.refine(
  (v) => v.end_line >= v.start_line,
  { message: 'end_line must be >= start_line', path: ['end_line'] },
);

/** One HOST-VERIFIED finding (the input + the host-stamped provenance). */
export const VerifiedFindingRecordSchema = StructuredFindingInputSchema.extend({
  id: z.string(),
  workerTabId: z.string(),
  role: z.string(),
  scope: z.string(),
  round: z.number().int().min(1),
  verifiedAt: z.string(),
  /**
   * SA4E-454 dot 8.7.2 Muc 1 — the tabs that CONFIRMED this finding on top of
   * the original `workerTabId` (a Round-2 Verifier confirming a Round-1 Doer).
   * Optional ⇒ 100% backwards-compatible with the existing store files.
   */
  confirmedByTabIds: z.array(z.string()).optional(),
});

export type StructuredFindingInput = z.input<typeof StructuredFindingInputSchema>;
export type VerifiedFindingRecord = z.infer<typeof VerifiedFindingRecordSchema>;
