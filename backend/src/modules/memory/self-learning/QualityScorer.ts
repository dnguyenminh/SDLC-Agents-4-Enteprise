/**
 * SA4E-474 (AC-H.2) — pure quality scoring: five dimensions computed from real signals, weighted
 * into an integer total in [0, 100]. No constants: different signals give different dimensions.
 */
import type { QualityDimensions, QualitySignals } from './models/SelfLearning.js';

/** Dimension weights (sum 100) — citations and outcomes weigh most, they are the learning signal. */
const WEIGHTS = { citation: 30, outcome: 25, usage: 20, recency: 15, substance: 10 } as const;
const CITATION_SATURATION = 5; // 5 distinct citations = full citation score
const USAGE_SATURATION = 10; // 10 reads = full usage score
const RECENCY_HALF_LIFE_DAYS = 90; // matches the slow KB decay: half score after ~3 months
const SUBSTANCE_FULL_CHARS = 400; // an entry of 400+ chars is a full-substance entry

const pct = (ratio: number): number => Math.round(Math.max(0, Math.min(1, ratio)) * 100);

/** Laplace-smoothed success rate (same formula as OutcomeService.getFactorForEntry). */
function outcomeScore(s: QualitySignals): number {
  return pct((s.successes + 1) / (s.outcomes + 2));
}

/** Citation score: distinct citers count double, so cross-agent use beats repeats. */
function citationScore(s: QualitySignals): number {
  const weighted = s.citations * 0.5 + s.distinctCitedBy * 0.5;
  return pct(weighted / CITATION_SATURATION);
}

/** Compute every dimension from the signals. */
export function computeDimensions(s: QualitySignals): QualityDimensions {
  return {
    citation: citationScore(s),
    outcome: outcomeScore(s),
    usage: pct(s.accessCount / USAGE_SATURATION),
    recency: pct(Math.pow(0.5, Math.max(0, s.ageDays) / RECENCY_HALF_LIFE_DAYS)),
    substance: pct(s.contentChars / SUBSTANCE_FULL_CHARS),
  };
}

/** Weighted integer total in [0, 100]. */
export function totalScore(d: QualityDimensions): number {
  const sum = (Object.keys(WEIGHTS) as Array<keyof typeof WEIGHTS>)
    .reduce((acc, key) => acc + d[key] * WEIGHTS[key], 0);
  return Math.round(sum / 100);
}
