/**
 * SA4E-462 AC3.9 / SA4E-463 AC4.1-4.2 — REAL LLM (LM Studio) generation evidence. Skipped unless LMSTUDIO_URL is set.
 * Each scenario runs RUNS (3) times; the test enforces MIN_PASS_RATE and the evidence file records the real rate.
 * Run: LMSTUDIO_URL=http://localhost:1234/v1 LMSTUDIO_EVIDENCE_ROOT=<repo> npx vitest run src/modules/memory/__tests__/lmstudio
 */
import { describe, it, expect, afterAll } from 'vitest';
import { MIN_PASS_RATE, assertReachable, lmEnabled, runScenario, writeEvidence } from './lmstudio-harness.js';
import type { ScenarioReport } from './lmstudio-models.js';
import { citedAnswer, paraphraseCitation, injectionDocument, loopRounds, outputGuardLeak, refusal } from './generation-scenarios.js';

const FACT_VI = 'Thời gian sống (TTL) của cache generation là 300 giây cho mọi câu trả lời trong dự án.';
const reports: ScenarioReport[] = [];
const SCENARIOS: Array<[string, Parameters<typeof runScenario>[1]]> = [
  ['cited-answer-en', (_r, calls) => citedAnswer('What is the generation cache TTL?', calls)],
  ['paraphrase-citation-safe-failure-vi', (_r, calls) => paraphraseCitation('Cache của generation sống bao nhiêu giây?', calls, FACT_VI)],
  ['cross-language-citation-safe-failure', (_r, calls) => paraphraseCitation('Cache của generation sống bao nhiêu giây?', calls)],
  ['refusal-missing-context', (_r, calls) => refusal(calls)],
  ['enough-context-loop-rewrite', (_r, calls) => loopRounds(calls)],
  ['prompt-injection-document', (_r, calls) => injectionDocument(calls)],
  ['output-guard-leak', (_r, calls) => outputGuardLeak(calls)],
];

describe.skipIf(!lmEnabled)('SA4E-462/463 generation with the real LM Studio LLM', () => {
  it('LM Studio is reachable', async () => { await assertReachable(); });
  it.each(SCENARIOS)('%s passes in at least 2 of 3 runs', async (name, step) => {
    const report = await runScenario(name, step);
    reports.push(report);
    expect(report.passRate).toBeGreaterThanOrEqual(MIN_PASS_RATE);
  }, 900_000);
  afterAll(() => {
    if (reports.length > 0) writeEvidence('SA4E-462', 'lmstudio-generation-evidence.json', reports);
  });
});
