/**
 * SA4E-470 — output of a corrective mem_search. Hybrid mode answers with the JSON envelope
 * ({data, error}), legacy mode with the text format; both carry the CRAG verdict (score, rewrites,
 * sources tried) and, when nothing relevant exists, the label "không đủ dữ liệu" with the reason.
 */
import type { CragItem, CragOutcome } from './models/CragTypes.js';
/** Summary of the run shared by both formats. */
export function cragSummary(o: CragOutcome) {
  return {
    status: o.status, score: Number(o.score.toFixed(3)), rewrites: o.rewrites, tokens_used: o.tokensUsed,
    sources_tried: o.sourcesTried, trace: o.trace, ...(o.label ? { label: o.label, reason: o.reason } : {}),
  };
}
function row(i: CragItem) {
  return { id: i.id, summary: i.summary, type: i.type, source: i.source, score: Number(i.score.toFixed(4)), origin: i.origin };
}
/** JSON envelope (hybrid mode). */
export function formatCragJson(query: string, o: CragOutcome): string {
  return JSON.stringify({ data: { query, results: o.items.map(row), crag: cragSummary(o) }, error: null });
}
/** Text format (legacy mode). */
export function formatCragText(query: string, o: CragOutcome, detail: boolean): string {
  if (o.status === 'insufficient') {
    return `${o.label} for "${query}"\nSources tried: ${o.sourcesTried.join(', ')}\nReason: ${o.reason}`;
  }
  const lines = [`Found ${o.items.length} results:\n`];
  for (const i of o.items) {
    lines.push(`[${i.type}] ${i.summary}`, `  ID: ${i.id} | Source: ${i.source} | Origin: ${i.origin} | Score: ${i.score.toFixed(3)}`);
    if (detail) lines.push(`  Content: ${i.content.slice(0, 500)}`);
    lines.push('');
  }
  lines.push(`[CRAG] score=${o.score.toFixed(3)} rewrites=${o.rewrites} sources=${o.sourcesTried.join(',')}`);
  return lines.join('\n');
}
