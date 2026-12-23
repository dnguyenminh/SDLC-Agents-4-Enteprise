/**
 * GenerationMetrics — in-memory §8.1 metrics collector (SA4E-462).
 * Counters + a bounded latency ring (p50/p95) + loop/citation averages and
 * the LLM error counter. Served by GET /api/v1/generate/metrics.
 */
import type { GenerationCache } from './GenerationCache.js';

export interface GenerationMetrics {
  requests_total: number; refusals: number; refusal_rate: number;
  latency_ms_p50: number; latency_ms_p95: number;
  loop_rounds_avg: number; citations_per_answer: number;
  llm_errors_total: number; cache: ReturnType<GenerationCache['stats']>;
}

const LATENCY_WINDOW = 500;

export class GenerationMetricsCollector {
  private readonly latencies: number[] = [];
  private readonly totals = { requests: 0, refusals: 0, llmErrors: 0, loopRounds: 0, citations: 0 };

  /** Account one completed pipeline run (accept or refuse). */
  record(latencyMs: number, loopRounds: number, citations: number, refused: boolean): void {
    this.totals.requests++;
    this.totals.loopRounds += Math.max(0, loopRounds);
    this.totals.citations += citations;
    if (refused) this.totals.refusals++;
    this.latencies.push(latencyMs);
    if (this.latencies.length > LATENCY_WINDOW) this.latencies.shift();
  }

  /** Account one LLM failure (§8.1 generation_llm_errors_total). */
  recordLlmError(): void { this.totals.llmErrors++; }

  /** The §8.1 metrics snapshot. */
  snapshot(cache: ReturnType<GenerationCache['stats']>): GenerationMetrics {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const pick = (q: number) =>
      sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
    const n = this.totals.requests;
    return {
      requests_total: n,
      refusals: this.totals.refusals,
      refusal_rate: n === 0 ? 0 : this.totals.refusals / n,
      latency_ms_p50: pick(0.5), latency_ms_p95: pick(0.95),
      loop_rounds_avg: n === 0 ? 0 : this.totals.loopRounds / n,
      citations_per_answer: n === 0 ? 0 : this.totals.citations / n,
      llm_errors_total: this.totals.llmErrors,
      cache,
    };
  }
}
