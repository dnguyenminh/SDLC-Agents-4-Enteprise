/**
 * SA4E-472 AC-F.2/F.4/F.8 — the Self-RAG gate with a REAL LLM (LM Studio qwen-text) as the query-rewrite function.
 * The gate's retrieve/skip decision is a local heuristic by design (necessity-scorer.ts, no model); the real
 * LLM only serves the bounded retry. Skipped unless LMSTUDIO_URL is set. Evidence: documents/SA4E-472/evidence.
 */
import { describe, it, expect, vi, afterAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { RetrievalGraderNode } from '../rag-grader-nodes';
import { settings, result, RELEVANT, QUESTION } from './rag-grader.fixtures';
import { logger } from '../../../logger';

const URL_BASE = process.env.LMSTUDIO_URL ?? '';
const MODEL = process.env.LMSTUDIO_TEXT_MODEL || 'qwen-text';
const RUNS = Number(process.env.LMSTUDIO_RUNS || 3);
interface Call { latencyMs: number; tokensUsed: number | null; prompt: string; reply: string }
interface Run { run: number; pass: boolean; checks: Record<string, boolean>; detail: unknown; llmCalls: Call[]; error?: string }
const reports: Array<{ scenario: string; runs: number; passed: number; passRate: number; results: Run[] }> = [];

/** Real rewrite call (same prompt wording as the shared CRAG rewrite), recorded. */
function realRewrite(calls: Call[]) {
  return async (query: string): Promise<string> => {
    const prompt = `Viết lại câu hỏi sau thành một truy vấn tìm kiếm cụ thể hơn (chỉ trả lại truy vấn, không giải thích).\nCâu hỏi gốc: ${query}`;
    const started = Date.now();
    const res = await fetch(`${URL_BASE}/chat/completions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: prompt }], temperature: 0.2, max_tokens: 200, chat_template_kwargs: { enable_thinking: false } }),
    });
    if (!res.ok) throw new Error(`LM Studio HTTP ${res.status}`);
    const data = await res.json() as { choices: Array<{ message: { content: string } }>; usage?: { total_tokens: number } };
    const reply = data.choices[0].message.content.trim().split('\n')[0];
    calls.push({ latencyMs: Date.now() - started, tokensUsed: data.usage?.total_tokens ?? null, prompt, reply });
    return reply;
  };
}

async function assertReachable(): Promise<void> {
  const res = await fetch(`${URL_BASE}/models`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`LM Studio unreachable at ${URL_BASE}: HTTP ${res.status}`);
}

type Step = (calls: Call[]) => Promise<{ checks: Record<string, boolean>; detail: unknown }>;
async function scenario(name: string, step: Step): Promise<void> {
  const results: Run[] = [];
  for (let run = 1; run <= RUNS; run++) {
    await assertReachable(); // LM Studio loss aborts the run instead of recording invented output
    const calls: Call[] = [];
    try {
      const out = await step(calls);
      results.push({ run, pass: Object.values(out.checks).every(Boolean), checks: out.checks, detail: out.detail, llmCalls: calls });
    } catch (err) {
      results.push({ run, pass: false, checks: {}, detail: null, llmCalls: calls, error: (err as Error).message });
    }
  }
  const passed = results.filter((r) => r.pass).length;
  reports.push({ scenario: name, runs: RUNS, passed, passRate: passed / RUNS, results });
  expect(passed / RUNS).toBeGreaterThanOrEqual(2 / 3);
}

const noisy = (q: string) => result(q, [['noise.ts', 'banana smoothie recipe', 4]]);
const good = (q: string) => result(q, [['cache.ts', RELEVANT, 6]]);

describe.skipIf(!URL_BASE)('SA4E-472 Self-RAG gate with the real LM Studio LLM', () => {
  vi.spyOn(logger, 'info').mockImplementation(() => undefined);
  vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
  const timeout = 600_000;

  it('skip: a greeting does not retrieve (no model involved)', async () => scenario('gate-skip-greeting', async () => {
    const retrieve = vi.fn(async (q: string) => good(q));
    const out = await new RetrievalGraderNode({ retriever: { retrieve }, settings: settings() }).run({ query: 'Hi, thanks!' });
    return { checks: { skipped: out.decision === 'SKIP_RETRIEVE', retrieverNotCalled: retrieve.mock.calls.length === 0 }, detail: { decision: out.decision, record: out.record } };
  }), timeout);

  it('retrieve: a KB question retrieves and keeps the relevant segment', async () => scenario('gate-retrieve-kb-question', async () => {
    const retrieve = vi.fn(async (q: string) => good(q));
    const out = await new RetrievalGraderNode({ retriever: { retrieve }, settings: settings() }).run({ query: QUESTION });
    return { checks: { retrieved: out.decision === 'RETRIEVE', keptRelevant: out.result?.contextFiles[0]?.path === 'cache.ts' }, detail: { decision: out.decision, record: out.record } };
  }), timeout);

  it('retry: low first score -> REAL LLM rewrite -> relevant retrieval, bounded and logged', async () => scenario('gate-retry-real-llm-rewrite', async (calls) => {
    const retrieve = vi.fn(async (q: string) => (q === QUESTION ? noisy(q) : good(q)));
    const node = new RetrievalGraderNode({ retriever: { retrieve }, settings: settings({ maxRetryRounds: 2 }), rewrite: realRewrite(calls) });
    const out = await node.run({ query: QUESTION });
    const rec = out.record!;
    const checks = {
      retried: out.decision === 'RETRIEVE_THEN_RETRY', realLlmCalled: calls.length >= 1, boundedRounds: rec.retryCount <= 2,
      success: rec.stopReason === 'success', keptRelevant: out.result?.contextFiles.some((f) => f.path === 'cache.ts') === true,
      noQueryTextInLog: !JSON.stringify(rec).includes(QUESTION),
    };
    return { checks, detail: { decision: out.decision, record: rec, retrieveQueries: retrieve.mock.calls.map((c) => c[0]) } };
  }), timeout);

  afterAll(() => {
    const root = process.env.LMSTUDIO_EVIDENCE_ROOT;
    if (!root || reports.length === 0) return;
    const dir = path.join(root, 'documents', 'SA4E-472', 'evidence');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'lmstudio-self-rag-evidence.json'), JSON.stringify({ generatedAt: new Date().toISOString(), provider: 'lmstudio', model: MODEL, reports }, null, 2));
  });
});
