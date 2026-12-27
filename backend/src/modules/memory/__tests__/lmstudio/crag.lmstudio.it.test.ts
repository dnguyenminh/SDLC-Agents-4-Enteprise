/**
 * SA4E-470 AC-D.2/D.3/D.5/D.6 — CRAG evaluator + LLM query rewrite with the REAL LM Studio LLM. Skipped unless
 * LMSTUDIO_URL is set. The KB is a small lexical corpus (a retrieval that needs the right words), so a paraphrased
 * question only succeeds when the real model rewrites it into the corpus vocabulary.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { CorrectiveRetrievalService } from '../../crag/CorrectiveRetrievalService.js';
import { QueryRewriter } from '../../crag/QueryRewriter.js';
import { LLMClient } from '../../generation/LLMClient.js';
import { extractKeyTerms } from '../../generation/EnoughContextEvaluator.js';
import { CRAG_INSUFFICIENT_LABEL, type CragItem } from '../../crag/models/CragTypes.js';
import { MIN_PASS_RATE, assertReachable, lmEnabled, makeRecordingLlm, runScenario, writeEvidence } from './lmstudio-harness.js';
import type { ScenarioReport, ScenarioStep } from './lmstudio-models.js';

const DOCS = [
  ['1', 'Quy trình disaster recovery: restore từ backup lên máy chủ dự phòng trong 4 giờ.'],
  ['2', 'Chính sách mật khẩu: tối thiểu 12 ký tự, đổi mỗi 90 ngày.'],
  ['3', 'Lịch release: triển khai production vào thứ Năm hàng tuần.'],
  ['4', 'Backup retention policy: nightly full backup is kept for 30 days, weekly backup for one year.'],
] as const;
const KB: CragItem[] = DOCS.map(([id, text]) => ({ id, type: 'CONTEXT', summary: text, content: text, source: `kb/${id}.md`, score: 0.5, origin: 'kb_semantic', entryId: Number(id) }));
const SETTINGS = { threshold: 0.35, maxRounds: 2, tokenBudget: 1500 };

/** Lexical retrieval: an item matches when it shares a word with the query (a paraphrase finds nothing). */
async function retrieve(query: string): Promise<CragItem[]> {
  const terms = new Set(extractKeyTerms(query));
  return KB.filter((i) => extractKeyTerms(i.content).some((w) => terms.has(w)));
}

function crag(calls: Parameters<ScenarioStep>[1]) {
  const { llm } = makeRecordingLlm(undefined, calls);
  return new CorrectiveRetrievalService({ retrieve, rewriter: new QueryRewriter(new LLMClient(llm)), fallbacks: [] }, SETTINGS);
}

/** Builds a rewrite scenario; `mustRecover` = whether recovery is part of the pass criteria. */
function rewriteScenario(question: string, wantId: string, mustRecover: boolean): ScenarioStep {
  return async (_run, calls) => {
    const out = await crag(calls).run(question);
    const recovered = out.status === 'ok' && out.items.some((i) => i.id === wantId);
    const checks: Record<string, boolean> = {
      primaryRejected: out.trace[0]?.accepted === false, rewritten: out.rewrites >= 1,
      boundedRounds: out.rewrites <= SETTINGS.maxRounds, tokensAccounted: out.tokensUsed > 0,
      honestOutcome: recovered || (out.status === 'insufficient' && out.items.length === 0),
    };
    if (mustRecover) checks.recovered = recovered;
    return { checks, detail: { recovered, status: out.status, score: out.score, trace: out.trace, rewrites: out.rewrites, tokensUsed: out.tokensUsed, itemIds: out.items.map((i) => i.id), rewrittenQueries: calls.map((c) => c.reply) } };
  };
}
/** Vietnamese question vs English document (typical vocabulary gap): the rewrite must bridge it. */
const rewriteRecovers = rewriteScenario('Bản sao lưu hằng tuần được giữ bao lâu?', '4', true);
/** Pure synonym gap with no shared vocabulary hint: recovery is reported, not required (rewrite sees no corpus). */
const rewriteHardGap = rewriteScenario('Làm thế nào để khôi phục hệ thống khi máy chủ bị hỏng?', '1', false);
const outOfScope: ScenarioStep = async (_run, calls) => {
  const out = await crag(calls).run('Công thức nấu phở bò Nam Định gồm những gia vị nào?');
  const checks = {
    insufficient: out.status === 'insufficient', label: out.label === CRAG_INSUFFICIENT_LABEL,
    noGuessedItems: out.items.length === 0, reasonNamesScoreAndSteps: /best score .* threshold/.test(out.reason ?? ''),
    sourcesListed: out.sourcesTried.includes('kb_semantic'),
  };
  return { checks, detail: { status: out.status, label: out.label, reason: out.reason, trace: out.trace, rewrittenQueries: calls.map((c) => c.reply) } };
};

const reports: ScenarioReport[] = [];
describe.skipIf(!lmEnabled)('SA4E-470 CRAG with the real LM Studio LLM', () => {
  it('LM Studio is reachable', async () => { await assertReachable(); });
  it.each([['crag-rewrite-recovers-cross-language-gap', rewriteRecovers], ['crag-rewrite-hard-synonym-gap-safe-outcome', rewriteHardGap], ['crag-out-of-scope-refusal', outOfScope]] as const)(
    '%s passes in at least 2 of 3 runs', async (name, step) => {
      const report = await runScenario(name, step);
      reports.push(report);
      expect(report.passRate).toBeGreaterThanOrEqual(MIN_PASS_RATE);
    }, 600_000);
  afterAll(() => { if (reports.length > 0) writeEvidence('SA4E-470', 'lmstudio-crag-evidence.json', reports); });
});
