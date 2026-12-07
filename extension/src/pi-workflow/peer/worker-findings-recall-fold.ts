/**
 * SA4E-445 Bug #5 — fold per-entry recall outcomes into the aggregates the
 * parent sees: quoted parts, used KB ids, the SYSTEM verification verdict per
 * id, and the citations needed for round-mismatch (CONFLICT) detection.
 */
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import type { RoundCitation } from './finding-round-conflict.js';

/** One recalled entry: selected text + whether the LLM selected it / found it irrelevant. */
export interface RecalledPart {
  text: string;
  viaLlm: boolean;
  irrelevant?: boolean;
  /** SA4E-445 Bug #5 — system grep verdict for this entry (undefined = not checked). */
  verified?: boolean;
  /** SA4E-445 Bug #5 — citations extracted from this entry (round-conflict input). */
  refs?: string[];
}

/** Aggregates folded from every settled per-entry recall. */
export interface RecallAgg {
  parts: string[];
  usedIds: number[];
  verified: Record<number, boolean>;
  citations: RoundCitation[];
  allViaLlm: boolean;
}

/**
 * Fold ONE settled entry into the aggregates. Rejected entries become gaps;
 * irrelevant entries are quoted but not "used".
 */
function foldOne(
  agg: RecallAgg,
  s: PromiseSettledResult<RecalledPart>,
  row: WorkerFindingIndexEntry,
  gaps: string[],
): void {
  if (s.status === 'rejected') { gaps.push(`#${row.kbId}: recall failed (${String(s.reason)})`); return; }
  agg.allViaLlm &&= s.value.viaLlm;
  if (!s.value.text) return;
  agg.parts.push(s.value.text);
  if (!s.value.irrelevant) {
    agg.usedIds.push(row.kbId!);
    if (s.value.verified !== undefined) agg.verified[row.kbId!] = s.value.verified;
  }
  if (s.value.refs?.length) agg.citations.push({ scope: row.scope, role: row.role, round: row.round, refs: s.value.refs });
}

/**
 * Fold settled per-entry results into the aggregates the parent sees.
 * @param settled - Per-entry recall outcomes (in index order)
 * @param rows - Index rows the request targeted (same order)
 * @param gaps - Mutated: rejected entries are appended as gaps
 */
export function foldResults(
  settled: PromiseSettledResult<RecalledPart>[],
  rows: WorkerFindingIndexEntry[],
  gaps: string[],
): RecallAgg {
  const agg: RecallAgg = { parts: [], usedIds: [], verified: {}, citations: [], allViaLlm: true };
  settled.forEach((s, i) => foldOne(agg, s, rows[i]!, gaps));
  return agg;
}
