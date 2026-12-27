/**
 * Semantic Domain Scorer — zero-regex lexical TF-IDF cosine scorer over
 * character n-grams with Unicode folding (VI + EN) and optional bounded
 * embedding scoring. Always fails open to `'general'` on low confidence.
 */
import { resolveBudgetPolicy, type BudgetPolicy } from './parametric-budget.js';
import type { ScorableDomain, ToolDomain } from '../pi-workflow/session-host/tool-domain-registry.js';

/** Score entry for a single domain candidate. */
export interface DomainScore {
  domain: ScorableDomain;
  score: number;
}

/** Result returned by domain scoring and decision gating. */
export interface DomainDecision {
  ranked: DomainScore[];
  selected: ToolDomain;
  margin: number;
  reason: string;
}

/** Optional async embedding provider function. */
export type EmbedFn = (text: string) => Promise<readonly number[]>;

/** Fold Unicode accents (`NFKD`), Vietnamese `Đ/đ`, lowercase, and collapse spaces. */
export function foldUnicode(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[Đđ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extract character n-gram counts from word-bounded tokens of folded text. */
function extractCharNgrams(text: string, minN: number, maxN: number): Map<string, number> {
  const counts = new Map<string, number>();
  const folded = foldUnicode(text);
  if (!folded) return counts;
  const tokens = folded.split(/[^a-z0-9]+/).filter(Boolean);
  const lo = Math.max(1, Math.floor(minN));
  const hi = Math.max(lo, Math.floor(maxN));
  for (const token of tokens) {
    const padded = ` ${token} `;
    for (let n = lo; n <= hi; n += 1) {
      if (padded.length < n) continue;
      for (let i = 0; i <= padded.length - n; i += 1) {
        const gram = padded.slice(i, i + n);
        counts.set(gram, (counts.get(gram) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/** L2-normalize a sparse vector in place and return it. */
function l2Normalize(vec: Map<string, number>): Map<string, number> {
  let sumSq = 0;
  for (const v of vec.values()) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  if (norm <= 0) return vec;
  for (const [k, v] of vec.entries()) vec.set(k, v / norm);
  return vec;
}

/**
 * Compute an L2-normalized log-TF / IDF sparse vector over character n-grams.
 * `log-TF = 1 + ln(tf)`, `IDF = ln((1 + |D|) / (1 + df)) + 1`.
 */
export function charNgramTfIdfVector(
  text: string,
  nRange: readonly [number, number],
  idf?: ReadonlyMap<string, number>,
): Map<string, number> {
  const counts = extractCharNgrams(text, nRange[0], nRange[1]);
  const vec = new Map<string, number>();
  for (const [gram, tf] of counts.entries()) {
    const weight = (1 + Math.log(tf)) * (idf?.get(gram) ?? 1);
    vec.set(gram, weight);
  }
  return l2Normalize(vec);
}

/** Cosine similarity for sparse maps or dense numeric arrays. */
export function cosineL2(
  a: ReadonlyMap<string, number> | readonly number[],
  b: ReadonlyMap<string, number> | readonly number[],
): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    const len = Math.min(a.length, b.length);
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < len; i += 1) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    const denom = Math.sqrt(na) * Math.sqrt(nb);
    return denom > 0 ? dot / denom : 0;
  }
  const mapA = a as ReadonlyMap<string, number>;
  const mapB = b as ReadonlyMap<string, number>;
  const [small, large] = mapA.size <= mapB.size ? [mapA, mapB] : [mapB, mapA];
  let dot = 0;
  for (const [k, v] of small.entries()) {
    const other = large.get(k);
    if (other !== undefined) dot += v * other;
  }
  return dot;
}

/** Apply parametric score/margin gate and fail open to `'general'`. */
function decideFromRanked(ranked: DomainScore[], policy: BudgetPolicy, passReason: string): DomainDecision {
  if (ranked.length === 0) return { ranked, selected: 'general', margin: 0, reason: 'no-candidates' };
  const top1 = ranked[0];
  const top2 = ranked[1]?.score ?? 0;
  const margin = top1.score > 0 ? (top1.score - top2) / Math.max(top1.score, 1e-6) : 0;
  if (top1.score >= policy.domainMinScore && margin >= policy.domainMarginRatio) {
    return { ranked, selected: top1.domain, margin, reason: passReason };
  }
  const reason = top1.score < policy.domainMinScore ? 'below-min-score' : 'below-margin';
  return { ranked, selected: 'general', margin, reason };
}

/** Score domains lexically via char n-gram TF-IDF cosine similarity. */
export function scoreDomainsLexical(
  query: string,
  prototypes: Readonly<Record<ScorableDomain, string>>,
  policy?: Partial<BudgetPolicy>,
): DomainDecision {
  const cfg = resolveBudgetPolicy(policy);
  if (!foldUnicode(query)) return { ranked: [], selected: 'general', margin: 0, reason: 'empty-query' };
  const entries = Object.entries(prototypes) as Array<[ScorableDomain, string]>;
  const nRange: readonly [number, number] = [cfg.domainNgramMin, cfg.domainNgramMax];
  const df = new Map<string, number>();
  for (const [, text] of entries) {
    const unique = new Set(extractCharNgrams(text, nRange[0], nRange[1]).keys());
    for (const gram of unique) df.set(gram, (df.get(gram) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  for (const [gram, count] of df.entries()) {
    idf.set(gram, Math.log((1 + entries.length) / (1 + count)) + 1);
  }
  const qVec = charNgramTfIdfVector(query, nRange, idf);
  const ranked: DomainScore[] = entries
    .map(([domain, text]) => ({ domain, score: cosineL2(qVec, charNgramTfIdfVector(text, nRange, idf)) }))
    .sort((x, y) => y.score - x.score);
  return decideFromRanked(ranked, cfg, 'lexical-gate-pass');
}

/** Run embedding scoring with bounded timeout; fail open to lexical on error/timeout. */
export async function scoreDomainsWithEmbedding(
  query: string,
  prototypes: Readonly<Record<ScorableDomain, string>>,
  embedFn: EmbedFn,
  timeoutMs?: number,
  policy?: Partial<BudgetPolicy>,
): Promise<DomainDecision> {
  const cfg = resolveBudgetPolicy(policy);
  const limitMs = timeoutMs !== undefined && timeoutMs > 0 ? timeoutMs : cfg.domainEmbedTimeoutMs;
  if (!foldUnicode(query)) return { ranked: [], selected: 'general', margin: 0, reason: 'empty-query' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const entries = Object.entries(prototypes) as Array<[ScorableDomain, string]>;
    const task = async (): Promise<DomainScore[]> => {
      const qVec = await embedFn(query);
      const vectors = await Promise.all(entries.map(([, text]) => embedFn(text)));
      return entries
        .map(([domain], idx) => ({ domain, score: cosineL2(qVec, vectors[idx]) }))
        .sort((x, y) => y.score - x.score);
    };
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('embed-timeout')), limitMs);
    });
    const ranked = await Promise.race([task(), timeout]);
    return decideFromRanked(ranked, cfg, 'embed-gate-pass');
  } catch (err) {
    const fallback = scoreDomainsLexical(query, prototypes, cfg);
    const label = err instanceof Error ? err.message : 'embed-error';
    return { ...fallback, reason: `embed-fallback:${label}:${fallback.reason}` };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
