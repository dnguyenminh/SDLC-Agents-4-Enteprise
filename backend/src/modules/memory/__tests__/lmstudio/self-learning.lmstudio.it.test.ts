/**
 * SA4E-474 AC-H.1..H.3/H.6 — the self-learning loop fed by REAL LM Studio answers (not scripted ones):
 * real cited answers -> citations rows -> quality_scores -> kb_promotion_queue PENDING; flag off writes nothing.
 * Skipped unless LMSTUDIO_URL is set. SQLite in-memory only (no shared database touched).
 */
import { describe, it, expect, afterAll, afterEach } from 'vitest';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { GenerationService } from '../../generation/GenerationService.js';
import { PROJECT, segment } from '../../generation/__tests__/gen-fixtures.js';
import { getSelfLearningStats } from '../../self-learning/SelfLearningStats.js';
import { makeLearningDb, seedOldEntry } from '../../self-learning/__tests__/self-learning.fixtures.js';
import { MIN_PASS_RATE, assertReachable, lmEnabled, makeRecordingLlm, runScenario, writeEvidence } from './lmstudio-harness.js';
import type { ScenarioReport, ScenarioStep } from './lmstudio-models.js';

const QUESTIONS = ['What is the generation cache TTL?', 'How many seconds does the generation cache keep an answer?', 'Tell me the TTL of the generation cache.'];

/** Ask the three questions through the real model with self-learning on or off; returns the counters. */
async function learn(enabled: boolean, calls: Parameters<ScenarioStep>[1]) {
  setKbRagForTest({ selfLearningEnabled: enabled ? 'true' : 'false' });
  const db = await makeLearningDb();
  const entryId = await seedOldEntry(db);
  const { llm } = makeRecordingLlm(undefined, calls);
  const svc = new GenerationService({ db, llm });
  const answers = [];
  for (const q of QUESTIONS) answers.push(await svc.generate({ query: q, projectId: PROJECT, actor: 'lm-evidence', segments: [segment(entryId)] }));
  const stats = await getSelfLearningStats(db);
  const pending = await db.allAsync<{ status: string; entry_id: number }>('SELECT status, entry_id FROM kb_promotion_queue');
  return { entryId, answers, stats, pending };
}

const flagOn: ScenarioStep = async (_run, calls) => {
  const { entryId, answers, stats, pending } = await learn(true, calls);
  const cited = answers.filter((a) => (a.citations ?? []).length > 0).length;
  const checks = {
    // paraphrased answers lose their citation (verbatim-quote rule); self-learning needs >= 2 verified citations
    atLeastTwoCited: cited >= 2, citationRowsMatch: stats.citationsRecorded === cited,
    entryScored: stats.entriesScored === 1, queuedPending: pending.length === 1 && pending[0].status === 'PENDING' && pending[0].entry_id === entryId,
    noSelfLearningWarning: answers.every((a) => !(a.warnings ?? []).some((w) => w.startsWith('self-learning'))),
  };
  return { checks, detail: { cited, stats, pending, answers: answers.map((a) => ({ answer: a.answer, citations: a.citations?.length, warnings: a.warnings })) } };
};

const flagOff: ScenarioStep = async (_run, calls) => {
  const { stats, pending, answers } = await learn(false, calls);
  const checks = { answered: answers.every((a) => a.success), nothingScored: stats.entriesScored === 0, nothingQueued: pending.length === 0 };
  return { checks, detail: { stats, pending } };
};

const reports: ScenarioReport[] = [];
afterEach(() => setKbRagForTest(null));
describe.skipIf(!lmEnabled)('SA4E-474 self-learning with real LM Studio answers', () => {
  it('LM Studio is reachable', async () => { await assertReachable(); });
  it.each([['self-learning-flag-on-real-answers', flagOn], ['self-learning-flag-off-writes-nothing', flagOff]] as const)(
    '%s passes in at least 2 of 3 runs', async (name, step) => {
      const report = await runScenario(name, step);
      reports.push(report);
      expect(report.passRate).toBeGreaterThanOrEqual(MIN_PASS_RATE);
    }, 900_000);
  afterAll(() => { if (reports.length > 0) writeEvidence('SA4E-474', 'lmstudio-self-learning-evidence.json', reports); });
});
