/**
 * EBV — Decomposer (deterministic, NO LLM). Splits a report into F1..Fn by
 * structure (headings / table rows / bold finding titles) and extracts each
 * finding's citations. Same input ⇒ same output (golden-testable); no nested
 * hallucination. Blocks without a citation and not finding-like are dropped
 * (scope / methodology prose), never turned into fake findings.
 */
import { extractCitations } from './finding-verify.js';
import type { FindingState } from './evidence-ledger.js';

export const MAX_FINDINGS = 12;
const MAX_CLAIM_CHARS = 200;

const HEADING_RE = /^#{1,6}\s+/;
const TABLE_ROW_RE = /^\|.*\|\s*$/;
const BULLET_TITLE_RE = /^\s*(?:[-*]|\d+\.)\s+.*\*\*[^*]+\*\*/;
const BOLD_FINDING_RE = /^\*\*Finding\b/i;

/** Split report text into candidate blocks at structural boundaries. */
function splitBlocks(text: string): string[] {
  const blocks: string[] = [];
  let cur: string[] = [];
  const flush = (): void => { if (cur.join('').trim()) blocks.push(cur.join('\n')); cur = []; };
  for (const line of text.split(/\r?\n/)) {
    const boundary = HEADING_RE.test(line) || TABLE_ROW_RE.test(line) || BULLET_TITLE_RE.test(line) || BOLD_FINDING_RE.test(line);
    if (boundary && cur.join('').trim()) flush();
    cur.push(line);
  }
  flush();
  return blocks;
}

/** First meaningful line of a block, markdown-stripped and length-capped. */
function claimOf(block: string): string {
  const line = block.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  return line.replace(/^#{1,6}\s+/, '').replace(/\*\*/g, '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_CLAIM_CHARS);
}

/** Build one FindingState (deduped citations, pending). */
function makeFinding(id: number, claim: string, citations: string[]): FindingState {
  return {
    id: `F${id}`,
    claim,
    citations: [...new Set(citations)],
    status: 'pending',
    boundEntryIds: [],
    missingRefs: [],
    nudgeCount: 0,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Decompose a report into findings (bounded).
 * @param report - Full report text (≤16000; larger → Index+Recall path)
 */
export function decompose(report: string): FindingState[] {
  const out: FindingState[] = [];
  for (const block of splitBlocks(report)) {
    const { files, symbols } = extractCitations(block);
    const citations = [...files, ...symbols];
    const trimmed = block.trim();
    const numericRow = TABLE_ROW_RE.test(trimmed) && /^\|\s*\d+\s*\|/.test(trimmed);
    const findingLike = BOLD_FINDING_RE.test(trimmed) || numericRow;
    if (citations.length === 0 && !findingLike) continue;
    out.push(makeFinding(out.length + 1, claimOf(block), citations));
    if (out.length >= MAX_FINDINGS) break;
  }
  return out;
}