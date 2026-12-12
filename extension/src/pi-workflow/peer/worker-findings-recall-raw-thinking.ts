/**
 * SA4E-445 PHẦN 18 (K2) — is one index entry a raw-thinking fallback / trip
 * banner? Split out of worker-findings-recall-entry.ts (200-line standard).
 *
 * The ONLY reliable raw-thinking signal is the ingest verdict's error marker:
 * a trip banner / unstructured fallback ALWAYS gets `error` =
 * GAP_UNSTRUCTURED_FALLBACK at store time (worker-findings-ingest-verdict.ts,
 * when verifyFinding().reason === 'unstructured-fallback').
 *
 * Regression guard: `verified === false` + a systemCheck marker is NOT a
 * raw-thinking signal — it is exactly what a REAL finding with a wrong or
 * missing citation looks like, and keying on it here made recall swallow the
 * finding (no VERIFIED/UNVERIFIED marker, no `verified` map entry, empty
 * `usedIds`). A reply that merely lacks a file:line citation (error contains
 * 'no structured finding') is likewise a REAL (unverified) finding and must be
 * recalled with its UNVERIFIED marker, not turned into a short notice.
 */
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { UNSTRUCTURED_THINKING_HEADER } from './worker-thinking-fallback.js';

/** K2: the short notice returned INSTEAD of a raw-thinking monologue. */
export const RAW_THINKING_NOTICE = '[UNSTRUCTURED THINKING FALLBACK — not a finding; do NOT cite]';

/** True when the entry is a raw-thinking fallback / trip banner (K2 short notice). */
export function isRawThinkingEntry(e: WorkerFindingIndexEntry): boolean {
  if (!e.error) return false;
  const lower = e.error.toLowerCase();
  return lower.includes('unstructured') || lower.includes('trip');
}

/**
 * K2: true when the STORED BODY itself starts with the raw-thinking header
 * (covers the KB-outage path, where the row error is the KB error, not a
 * banner marker, and the body is read from the local copy).
 */
export function isRawThinkingBody(body: string): boolean {
  return (body ?? '').trimStart().startsWith(UNSTRUCTURED_THINKING_HEADER);
}
