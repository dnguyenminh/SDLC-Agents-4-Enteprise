/**
 * SA4E-445 V3/W2 — deterministic query-aware section selector for recall.
 *
 * Splits the body into sections (by heading / finding boundary), scores each
 * section by query-term hits, and assembles the highest-scoring sections up to
 * `cap` chars. Never cuts off findings #2..#N the way `body.slice(0, cap)`
 * does (which always returns only the first 3 500 chars = Finding #1).
 */
import { stripCrossValidationBlock } from './worker-report-shape.js';

/** Split a body into sections at headings / numbered findings / bullet citations. */
function splitSections(body: string): string[] {
  return body.split(/\n(?=#{1,4}\s|\*\*(?:Finding|\d+[.)]\s)|Finding\s+#?\d|\d+[.)]\s+\*\*|-\s+\*\*[^*\n]+:\d+|---\s*\n)/i);
}

/** Score each section by query-term hits, best first (ties keep document order). */
function scoreSections(blocks: string[], terms: string[]): Array<{ idx: number; block: string }> {
  const rest = blocks.map((b, idx) => {
    const lower = b.toLowerCase();
    return { idx, block: b, hits: terms.reduce((acc, t) => acc + (lower.includes(t) ? 1 : 0), 0) };
  });
  rest.sort((a, b) => (b.hits - a.hits) || (a.idx - b.idx));
  return rest;
}

/** Take the highest-scoring sections up to `cap` chars (header already counted). */
function takeSections(rest: Array<{ idx: number; block: string }>, cap: number, used: number): string[] {
  const picked: string[] = [];
  let spent = used;
  for (const item of rest) {
    if (spent >= cap) break;
    const avail = cap - spent - 2;
    if (avail <= 80) break;
    picked.push(item.block.slice(0, avail));
    spent += Math.min(item.block.length, avail) + 2;
  }
  return picked;
}

export function selectByQuerySections(rawBody: string, query: string, cap: number): string {
  const body = stripCrossValidationBlock(rawBody ?? '').trim() || (rawBody ?? '').trim();
  if (body.length <= cap) return body;
  const terms = (query ?? '').toLowerCase().split(/[^a-z0-9_./-]+/).filter((t) => t.length >= 2);
  const blocks = splitSections(body);
  if (blocks.length <= 1) return body.slice(0, cap);
  const header = blocks[0]!.slice(0, Math.min(600, Math.floor(cap * 0.2)));
  const picked = takeSections(scoreSections(blocks.slice(1), terms), cap, header.length);
  return [header, ...picked].join('\n\n').slice(0, cap);
}