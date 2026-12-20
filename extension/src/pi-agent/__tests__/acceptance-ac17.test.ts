/**
 * SA4E-427 — AC-17: runtime tokenizer counting under the runtime budget
 * (16K Doc §19 + §4).
 *
 * DEV-FIX-2 (TA-REVIEW-B §10): no hard-coded token numbers. The prompt AND the
 * tool schemas are both pushed through the same tokenize path, and the counts
 * are DERIVED from the text. The default run uses a deterministic tokenizer
 * stand-in behind `fetch` (the HTTP boundary is the only thing faked); set
 * SA4E_LLAMA_BASE_URL (e.g. http://127.0.0.1:8080/v1) to run the same
 * assertions against a REAL llama-server.
 *
 * Scope limit (see runtime-tokenizer.ts RUNTIME_COUNTED_SCOPE): the production
 * session gate counts context files + workspace prompt with the real tokenizer;
 * tool schemas still reach the gate as an estimate. This test therefore proves
 * the counting path and the budget arithmetic for both quantities, not that
 * `create-host` feeds measured schema tokens.
 */
import { describe, it, expect } from 'vitest';
import { measureStaticAssembly } from '../budget-gate';
import { runSessionBudgetGate } from '../session-budget-gate';
import { resolveContextBudget } from '../context-budget-resolver';
import { tryRuntimeTokenCount } from '../runtime-tokenizer';
import { estimateToolSchemaTokens, type LoadoutTool } from '../tool-schema-tokens';

const LIVE_BASE_URL = process.env.SA4E_LLAMA_BASE_URL;

/** Representative tool definitions (shape of the 4 core agent tools). */
const TOOLS: LoadoutTool[] = [
  { name: 'search_symbols', description: 'Hybrid BM25+vector symbol search in the pinned snapshot.',
    schema: { type: 'object', properties: { query: { type: 'string', maxLength: 500 }, limit: { type: 'number' } }, required: ['query'] } },
  { name: 'get_file_skeleton', description: 'Progressive-disclosure skeleton of one workspace file.',
    schema: { type: 'object', properties: { file_path: { type: 'string' }, max_depth: { type: 'number' } }, required: ['file_path'] } },
  { name: 'read_code_block', description: 'Read one code block by file + line range from the pinned snapshot.',
    schema: { type: 'object', properties: { file_path: { type: 'string' }, start_line: { type: 'number' }, end_line: { type: 'number' } } } },
  { name: 'query_call_graph', description: 'Bounded graph expansion from one symbol within the pinned snapshot.',
    schema: { type: 'object', properties: { symbol_id: { type: 'string' }, max_depth: { type: 'number' } } } },
];

/** Deterministic stand-in for llama-server `/tokenize`: tokens derived from the request text. */
function fakeTokenizeFetch(requests: Array<{ url: string; content: string }>): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    const content = (JSON.parse(init.body as string) as { content: string }).content;
    requests.push({ url, content });
    const tokens = content.match(/\w+|[^\s\w]/g) ?? [];
    return { ok: true, json: async () => ({ tokens: tokens.map((_, i) => i) }) };
  }) as unknown as typeof fetch;
}

/** Tokenizer contract: llama.cpp root /tokenize (never /v1), text-derived counts, schemas really sent. */
function assertTokenizerContract(
  requests: Array<{ url: string; content: string }>, promptText: string, schemaText: string,
  promptTokens: number, toolSchemaTokens: number,
) {
  if (!LIVE_BASE_URL) {
    // derived from the text, not a constant, and sent to the llama.cpp root /tokenize
    expect(promptTokens).toBe((promptText.match(/\w+|[^\s\w]/g) ?? []).length);
    expect(toolSchemaTokens).toBe((schemaText.match(/\w+|[^\s\w]/g) ?? []).length);
    expect(requests.map((r) => r.url)).toEqual(['http://127.0.0.1:8080/tokenize', 'http://127.0.0.1:8080/tokenize']);
    expect(requests[1].content).toBe(schemaText); // schemas really went through the tokenizer
  }
  // real count differs from chars/4 estimate, otherwise "real counting" proves nothing
  const estimate = TOOLS.reduce((sum, t) => sum + estimateToolSchemaTokens(t), 0);
  expect(toolSchemaTokens).not.toBe(estimate);
}

/** Static assembly + budget gate decision with the real tokenizer counts. */
function assertBudgetGate(promptText: string, promptTokens: number, toolSchemaTokens: number) {
  const basePromptTokens = measureStaticAssembly({ contextFiles: [], compress: false, workspacePrompt: '', toolSchemaTokens: 0 }).staticTokens;
  const budget = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 32768 });
  const result = runSessionBudgetGate(budget, {
    loadFiles: () => [{ content: promptText }], workspacePrompt: 'p',
    toolSchemaTokens, minToolSchemaTokens: 10, shouldCompress: false, runtimeStaticCount: promptTokens,
  });
  expect(result.outcome.staticTokens).toBe(promptTokens + basePromptTokens + toolSchemaTokens);
  expect(result.outcome.staticTokens).toBeLessThanOrEqual(budget.staticBudget);
  expect(result.outcome.escalations).toHaveLength(0);
  expect(result.outcome.decision).toBe('ALLOW');
}

describe('SA4E-427 AC-17 runtime tokenizer budget', () => {
  it('AC-17: prompt and tool schemas are counted through the tokenize endpoint and drive the budget decision', async () => {
    const requests: Array<{ url: string; content: string }> = [];
    const fetchFn = LIVE_BASE_URL ? undefined : fakeTokenizeFetch(requests);
    const baseUrl = LIVE_BASE_URL ?? 'http://127.0.0.1:8080/v1';
    const promptText = 'Workspace prompt: refactor AuthService.login() and keep the retry loop; context files follow.';
    const schemaText = JSON.stringify(TOOLS);
    const promptTokens = await tryRuntimeTokenCount(promptText, { baseUrl, fetchFn });
    const toolSchemaTokens = await tryRuntimeTokenCount(schemaText, { baseUrl, fetchFn });
    expect(promptTokens).toBeGreaterThan(0);
    expect(toolSchemaTokens).toBeGreaterThan(0);
    assertTokenizerContract(requests, promptText, schemaText, promptTokens!, toolSchemaTokens!);
    assertBudgetGate(promptText, promptTokens!, toolSchemaTokens!);
  });

  it('AC-17: a schema set that really exceeds the budget escalates (decision follows the measured count)', async () => {
    const requests: Array<{ url: string; content: string }> = [];
    const huge = JSON.stringify(Array.from({ length: 400 }, (_, i) => ({ ...TOOLS[i % 4], name: `tool_${i}` })));
    const count = await tryRuntimeTokenCount(huge, { baseUrl: LIVE_BASE_URL ?? 'http://s/v1', fetchFn: LIVE_BASE_URL ? undefined : fakeTokenizeFetch(requests) });
    const budget = resolveContextBudget({ modelId: 'qwen', nCtxDetected: 8192 });
    const result = runSessionBudgetGate(budget, {
      loadFiles: () => [{ content: 'x' }], workspacePrompt: 'p',
      toolSchemaTokens: count!, minToolSchemaTokens: 50, shouldCompress: false, runtimeStaticCount: 10,
    });
    expect(count!).toBeGreaterThan(budget.staticBudget);
    expect(result.outcome.escalations).toContain('min-loadout');
  });
});
