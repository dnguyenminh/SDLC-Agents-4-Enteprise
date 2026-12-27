/**
 * `miniRRF` — Reciprocal Rank Fusion over two ranked lists — extracted
 * VERBATIM from `curated-helpers.ts` (SA4E-461 size gate BR-18/AC7).
 * No behavior change: k = 60, dedup key `name:file`, unweighted.
 * (Distinct from the weighted `RRFMerger` in rrf-merger.ts — do not merge.)
 */

/** Merge two ranked lists with Reciprocal Rank Fusion (k = 60). */
export function miniRRF(listA: any[], listB: any[]): any[] {
  const k = 60;
  const scores = new Map<string, { score: number; item: any }>();

  for (let i = 0; i < listA.length; i++) {
    const key = listA[i].name + ':' + (listA[i].file || '');
    scores.set(key, { score: 1 / (k + i), item: listA[i] });
  }

  for (let i = 0; i < listB.length; i++) {
    const key = listB[i].name + ':' + (listB[i].file || '');
    if (scores.has(key)) {
      scores.get(key)!.score += 1 / (k + i);
    } else {
      scores.set(key, { score: 1 / (k + i), item: listB[i] });
    }
  }

  return Array.from(scores.values())
    .sort((a, b) => b.score - a.score)
    .map(e => e.item);
}