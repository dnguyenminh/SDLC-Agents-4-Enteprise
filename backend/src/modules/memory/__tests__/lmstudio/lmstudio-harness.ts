/**
 * SA4E-459 real-LLM evidence harness. Builds a real LLMService against the LM Studio endpoint named by
 * `LMSTUDIO_URL` (config/env only, never hardcoded), records every call (prompt, reply, latency, tokens),
 * runs a scenario N times and writes honest pass-rate evidence. Used only by the gated *.lmstudio.it tests.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LLMService } from '../../llm/LLMService.js';
import type { LLMMessage } from '../../llm/types.js';
import { LmUnreachableError, type LlmCall, type RunResult, type ScenarioReport, type ScenarioStep } from './lmstudio-models.js';

/** Gate: the tests run only when LMSTUDIO_URL (e.g. http://localhost:1234/v1) is set. */
export const LMSTUDIO_URL = process.env.LMSTUDIO_URL ?? '';
export const lmEnabled = LMSTUDIO_URL !== '';
export const TEXT_MODEL = process.env.LMSTUDIO_TEXT_MODEL || 'qwen-text';
export const VLM_MODEL = process.env.LMSTUDIO_VLM_MODEL || 'qwen-vl';
/** Runs per scenario (the task requires at least 3). */
export const RUNS = Number(process.env.LMSTUDIO_RUNS || 3);
/** Minimum pass rate the gated test enforces; the real rate is always written to the evidence. */
export const MIN_PASS_RATE = 2 / 3;

/** Fail loudly (never fake a result) when the LM Studio endpoint is not reachable. */
export async function assertReachable(): Promise<void> {
  try {
    const res = await fetch(`${LMSTUDIO_URL}/models`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    throw new LmUnreachableError(`LM Studio unreachable at ${LMSTUDIO_URL}: ${(err as Error).message}`);
  }
}

/** A real LLMService (provider lmstudio) whose calls are recorded into `calls`. */
export function makeRecordingLlm(model = TEXT_MODEL, calls: LlmCall[] = []): { llm: LLMService; calls: LlmCall[] } {
  const llm = new LLMService({ provider: 'lmstudio', baseUrl: LMSTUDIO_URL, model, maxTokens: 1024, temperature: 0.2 });
  const original = llm.complete.bind(llm);
  llm.complete = async (messages: LLMMessage[], override) => {
    const started = Date.now();
    const res = await original(messages, override);
    calls.push({
      model, latencyMs: Date.now() - started, tokensUsed: res.tokensUsed ?? null,
      // images are summarised (size only) so evidence files stay small and secret-free
      prompt: messages.map((m) => ({ role: m.role, content: m.content, images: m.images?.map((i) => `${i.length} b64 chars`) })),
      reply: res.content,
    });
    return res;
  };
  return { llm, calls };
}

/** Run a scenario `runs` times; a thrown error fails that run and is recorded (LM Studio loss aborts). */
export async function runScenario(name: string, step: ScenarioStep, runs = RUNS): Promise<ScenarioReport> {
  const results: RunResult[] = [];
  for (let run = 1; run <= runs; run++) {
    await assertReachable();
    const calls: LlmCall[] = [];
    const started = Date.now();
    try {
      const out = await step(run, calls);
      results.push({ run, pass: Object.values(out.checks).every(Boolean), checks: out.checks, detail: out.detail, llmCalls: calls, totalMs: Date.now() - started });
    } catch (err) {
      if (err instanceof LmUnreachableError) throw err;
      results.push({ run, pass: false, checks: {}, detail: null, error: (err as Error).message, llmCalls: calls, totalMs: Date.now() - started });
    }
  }
  const passed = results.filter((r) => r.pass).length;
  return { scenario: name, model: TEXT_MODEL, baseUrlHost: new URL(LMSTUDIO_URL).host, runs, passed, passRate: passed / runs, results };
}

/** Write `documents/<ticket>/evidence/<file>.json` when LMSTUDIO_EVIDENCE_ROOT (repo root) is set. */
export function writeEvidence(ticket: string, file: string, reports: ScenarioReport[]): string | null {
  const root = process.env.LMSTUDIO_EVIDENCE_ROOT;
  if (!root) return null;
  const dir = path.join(root, ticket.startsWith('documents') ? ticket : path.join('documents', ticket), 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, file);
  const body = { generatedAt: new Date().toISOString(), provider: 'lmstudio', reports };
  fs.writeFileSync(target, JSON.stringify(body, null, 2), 'utf8');
  return target;
}
