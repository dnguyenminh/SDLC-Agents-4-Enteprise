/**
 * SA4E-445 Z3 — the SOURCE verification of one `submit_finding` payload.
 *
 * (Split out of submit-finding-tool.ts — the file reached the 200-line budget
 * once the `JJ23` anchor lock and the `N1` schema limits were added. This is a
 * pure refactor: the behaviour is unchanged, `submit-finding-tool.ts` re-exports
 * `verifyFindingAgainstSource` so every existing import keeps working.)
 *
 * Verify one finding against the REAL source on disk in < 5 ms:
 *   1. the schema is valid;
 *   2. the file is inside the assigned scope, exists, and the line range is
 *      inside the file;
 *   3. the cited lines are executable code and the quoted code really appears
 *      there, ANCHORED at both ends of the range (`JJ23`);
 *   4. the declared symbol really exists in the file.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  StructuredFindingSchema,
  STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS,
  STRUCTURED_FINDING_MAX_SYMPTOM_CHARS,
  type StructuredFindingInput,
  type VerifiedFindingRecord,
} from './models/structured-finding.js';
import { checkBounds, checkQuotedCode, checkSymbol } from './submit-finding-source-checks.js';
import { quotedCodeTooLongReason } from './submit-finding-reject-hint.js';
import { checkNotSelfRefuting } from './submit-finding-self-refuting.js';
import { appendVerifiedFinding, nextFindingId, readVerifiedFindings } from './verified-findings-store.js';
import { mirrorVerifiedFindingToKb } from './verified-findings-kb.js';
import type { SubmitFindingOptions, FindingAcceptance, FindingRejection } from './submit-finding-tool.js';

/** One schema issue (the Zod issue shape, narrowed to what we read). */
interface SchemaIssue {
  path: readonly PropertyKey[];
  message: string;
  code?: string;
}

/** The message of one schema issue (the raw Zod text is never shown). */
function schemaIssueMessage(issue: SchemaIssue, params: unknown): string {
  const field = issue.path.map((p) => String(p)).join('.');
  if (field === 'quoted_code' && issue.code === 'too_big') {
    const raw = (params as { quoted_code?: unknown } | undefined)?.quoted_code;
    return quotedCodeTooLongReason(typeof raw === 'string' ? raw.length : 0);
  }
  if (field === 'symptom' && issue.code === 'too_big') {
    return `symptom must be ≤ ${STRUCTURED_FINDING_MAX_SYMPTOM_CHARS} characters`;
  }
  if (field === 'root_cause' && issue.code === 'too_big') {
    return `root_cause must be ≤ ${STRUCTURED_FINDING_MAX_ROOT_CAUSE_CHARS} characters`;
  }
  return `${field}: ${issue.message}`;
}

/** The rejection message of an invalid payload (`N1` — actionable, not raw). */
function invalidPayloadReason(params: unknown, issues: ReadonlyArray<SchemaIssue>): string {
  const details = issues.map((i) => schemaIssueMessage(i, params)).join('; ');
  return `REJECTED: invalid finding payload — ${details}`;
}

/** Checks 2–4 against the file on disk (scope, range, quote, symbol). */
function sourceRejection(opts: SubmitFindingOptions, input: StructuredFindingInput): string | undefined {
  const bounds = checkBounds(opts.workspaceRoot, opts.assignedScope, input);
  if (bounds) return bounds;
  const content = fs.readFileSync(path.resolve(opts.workspaceRoot, input.file_path), 'utf8');
  const lines = content.split('\n');
  if (input.end_line > lines.length) {
    return `REJECTED: ${input.file_path} has only ${lines.length} lines — end_line ${input.end_line} is out of range.`;
  }
  const quoted = checkQuotedCode(lines, input);
  if (quoted) return quoted;
  return checkSymbol(content, input);
}

/** The stored record: the input + the host-stamped provenance. */
function buildVerifiedRecord(opts: SubmitFindingOptions, input: StructuredFindingInput): VerifiedFindingRecord {
  return {
    ...input,
    id: nextFindingId(opts.parentTabId, opts.workspaceRoot),
    workerTabId: opts.workerTabId,
    role: opts.role,
    scope: opts.assignedScope ?? '',
    round: opts.round,
    verifiedAt: new Date().toISOString(),
  };
}

/**
 * Verify one finding against the REAL source (pure up to the final append).
 * @returns The acceptance (with the record) or the rejection reason.
 */
export function verifyFindingAgainstSource(
  opts: SubmitFindingOptions,
  params: unknown,
): FindingAcceptance | FindingRejection {
  const parsed = StructuredFindingSchema.safeParse(params);
  if (!parsed.success) {
    return { ok: false, reason: invalidPayloadReason(params, parsed.error.issues) };
  }
  const input = parsed.data;
  const selfRefuting = checkNotSelfRefuting(input);
  if (selfRefuting) return { ok: false, reason: selfRefuting };
  const rejected = sourceRejection(opts, input);
  if (rejected) return { ok: false, reason: rejected };
  const record = buildVerifiedRecord(opts, input);
  const stored = appendVerifiedFinding(opts.parentTabId, opts.workspaceRoot, record);
  // B1 Phase 2: mirror the ACCEPTED finding into the backend KB (fire-and-
  // forget, fail-open) — a deduped/failed local append is not re-mirrored.
  if (stored) mirrorVerifiedFindingToKb(opts.parentTabId, record);
  return { ok: true, record, totalAccepted: readVerifiedFindings(opts.parentTabId, opts.workspaceRoot).length };
}
