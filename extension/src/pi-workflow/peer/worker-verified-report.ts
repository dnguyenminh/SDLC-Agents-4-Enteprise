/**
 * SA4E-445 AA1 — the CLEAN report built from the HOST-VERIFIED findings.
 *
 * WHY THIS EXISTS
 * The worker synthesis turn can end with `textLen = 0` (the model burned the
 * whole output budget on `<think>`). The old fallback (`applyThinkingFallback`)
 * then shipped the RAW internal monologue as the "final report" — including
 * hallucinated code and repetition collapses.
 *
 * The host already owns a BETTER source of truth: the `submit_finding` records
 * (`verified-findings.json`). Every record passed the deterministic disk check
 * (the quote really exists at the cited lines). When at least one such record
 * exists, the report is rebuilt from it — no speculation, no reconstruction.
 *
 * The order is: Z3 (verified findings) → Y3 (sanitized thinking) → nothing.
 */
import type { VerifiedFindingRecord } from './models/structured-finding.js';

/** One report line of a verified finding. */
function findingLine(f: VerifiedFindingRecord): string {
  const where = `${f.file_path}:${f.start_line}-${f.end_line}`;
  const symbol = f.symbol ? ` (${f.symbol})` : '';
  return `- ${where}${symbol} — [${f.severity}] ${f.symptom} — root cause: ${f.root_cause} (${f.id})`;
}

/** The header of a report built from verified findings. */
const VERIFIED_REPORT_HEADER =
  'Quote-matched findings (pending verifier):';

/**
 * The report of the ACCEPTED host-verified findings.
 *
 * SA4E-445 PHẦN 18 (`JJ32`): the header says QUOTE-MATCHED — the quote was
 * matched against the real source on disk, the CLAIM is still unchecked (a
 * verifier round decides that).
 *
 * @returns '' when there is no verified finding (the caller falls back).
 */
export function verifiedFindingsReport(findings: readonly VerifiedFindingRecord[]): string {
  if (findings.length === 0) return '';
  const lines = findings.map(findingLine);
  return [
    VERIFIED_REPORT_HEADER,
    ...lines,
    `FINDINGS: ${findings.length}`,
  ].join('\n');
}

/**
 * True when the text looks like the RAW internal monologue (not a report).
 *
 * The thinking buffer is the ONLY source of that text, so a report that starts
 * with the same prefix is the monologue — it must never reach the coordinator.
 */
export function isRawThinkingText(text: string, lastThinking?: string): boolean {
  const t = (text ?? '').trim();
  if (t.length === 0) return true;
  if (t.includes('<think>') || t.includes('</think>')) return true;
  const thinking = (lastThinking ?? '').trim();
  if (thinking.length < 40) return false;
  return t.startsWith(thinking.slice(0, Math.min(120, thinking.length)));
}
