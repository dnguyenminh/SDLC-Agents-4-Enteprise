/**
 * SA4E-445 v2.6 — contracts of the worker-findings recall.
 *
 * Split out of worker-findings-recall.ts (fix #9, gap e) so the request and
 * result shapes are shared by the recall flow without a circular import.
 */

/** Recall request (already validated by the tool layer). */
export interface RecallRequest {
  sessionId: string;
  workspaceRoot: string;
  query: string;
  maxChars: number;
  /** Optional subset of KB ids (from the index); default = all stored entries. */
  ids?: number[];
}

/** Recall outcome returned to the parent. */
export interface RecallResult {
  text: string;
  usedIds: number[];
  /** Index rows that could not be recalled (not stored / fetch failed). */
  gaps: string[];
  /** False when the LLM was unavailable and a plain excerpt was returned. */
  selectedByLlm: boolean;
  /**
   * SA4E-445 Bug #5 — system grep verdict per recalled KB id (usedIds only):
   * true only when every file/symbol cited by that entry exists in the workspace.
   */
  verified: Record<number, boolean>;
  /** SA4E-445 Bug #5 — round-mismatch warnings (must be reported, never dropped). */
  roundConflicts: string[];
}
