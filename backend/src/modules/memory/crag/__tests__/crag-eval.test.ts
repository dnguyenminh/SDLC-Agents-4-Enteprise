/**
 * SA4E-470 AC-D.9 — the harness produces M-470.1..M-470.7 automatically (offline, deterministic embedder
 * here; the evidence report uses the cached ONNX embedder via npm run kb:crag:eval).
 */
import { describe, it, expect } from 'vitest';
import { runCragEval } from '../eval/run-crag-eval.js';
import { deterministicVector } from '../../engine/hybrid/__tests__/hybrid-test-fixtures.js';
import { DEFAULT_ACTIVE_MODEL } from '../../vector/provenance.js';
describe('SA4E-470 CRAG evaluation harness', () => {
  it('produces every M-470 measurement with the invariants held', async () => {
    const report = await runCragEval({ generateEmbeddingDetailed: async (t) => ({ vector: deterministicVector(t, 0), modelId: DEFAULT_ACTIVE_MODEL }) });
    const m = report.metrics as Record<string, any>;
    expect(report.questions).toBeGreaterThanOrEqual(30);
    expect(Object.keys(m).sort()).toEqual(['M-470.1_evaluation_coverage_pct', 'M-470.2_correct_rate_pct', 'M-470.3_silent_empty',
      'M-470.4_loop', 'M-470.5_added_latency_ms', 'M-470.6_fallback_observability_pct', 'M-470.7_cross_project_results']);
    expect(m['M-470.1_evaluation_coverage_pct']).toBe(100);
    expect(m['M-470.3_silent_empty']).toBe(0);
    expect(m['M-470.4_loop'].maxRewritesObserved).toBeLessThanOrEqual(m['M-470.4_loop'].configuredMax);
    expect(m['M-470.6_fallback_observability_pct']).toBe(100);
    expect(m['M-470.7_cross_project_results']).toBe(0);
    // Every insufficient answer carries its reason + sources (no silent empty, AC-D.3).
    expect(report.rows.filter((r) => r.status === 'insufficient').every((r) => r.hasReason)).toBe(true);
  }, 120_000);
});
