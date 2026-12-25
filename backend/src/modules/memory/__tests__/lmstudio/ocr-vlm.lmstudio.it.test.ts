/**
 * SA4E-473 AC-G.3 — REAL VLM (LM Studio qwen-vl) ingest of a real PNG and a real scanned-PDF page through the
 * real MemoryToolDispatcher + LLMService. OCR is "not available" (empty convert result) so the VLM path is forced;
 * nothing is scripted on the model side. Skipped unless LMSTUDIO_URL is set. Ground truth: scan-sample.png says
 * "Invoice number 2026-0042 / Total amount 1500000 VND / Approved by Finance department".
 */
import { describe, it, expect, afterAll, beforeAll, afterEach } from 'vitest';
import { MemoryToolDispatcher } from '../../dispatchers/dispatcher.js';
import { ConvertToolResolver } from '../../ingest/ConvertToolResolver.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { getOcrProviderStatus, setMultimodalLlm, setMultimodalResolver } from '../../ingest/multimodal/multimodal-runtime.js';
import { FakeConvertGateway, entriesOf, installFakeEmbedding, makeIngestEnv, provenanceOf, stage } from '../../ingest/__tests__/multimodal.fixtures.js';
import { MIN_PASS_RATE, VLM_MODEL, assertReachable, lmEnabled, makeRecordingLlm, runScenario, writeEvidence } from './lmstudio-harness.js';
import type { ScenarioReport, ScenarioStep } from './lmstudio-models.js';

const reports: ScenarioReport[] = [];
let statusSeen: unknown = null;

/** Ingest `fixture` through the dispatcher with the real VLM and report what was stored. */
function ingestScenario(fixture: string): ScenarioStep {
  return async (_run, calls) => {
    setKbRagForTest({}); installFakeEmbedding();
    const env = await makeIngestEnv();
    try {
      const { llm } = makeRecordingLlm(VLM_MODEL, calls);
      const resolver = new ConvertToolResolver(new FakeConvertGateway(() => ''));
      setMultimodalLlm(llm); setMultimodalResolver(resolver);
      statusSeen = await getOcrProviderStatus();
      const d = new MemoryToolDispatcher(env.engine, env.ws);
      d.setScopeContext({ userId: 'lm-evidence', projectId: 'proj-lm' } as never);
      d.setConvertResolver(resolver); d.setLlmService(llm);
      const file = stage(env, fixture);
      const res = JSON.parse((await d.dispatch('mem_ingest_file', { file_path: file }))!);
      const [row] = await entriesOf(env.db, file);
      const text: string = row?.content ?? '';
      const checks = {
        providerConfigured: (statusSeen as { state: string }).state === 'ready' && (statusSeen as { vlm: boolean }).vlm === true,
        ingestedOneEntry: res.status === 'ingested' && res.entries === 1,
        methodVlm: (await provenanceOf(env.db, file))?.extractionMethod === 'vlm',
        readsInvoiceNumber: /2026-?0042/.test(text), readsAmount: /1[ ,.]?500[ ,.]?000/.test(text), readsApproval: /finance/i.test(text),
      };
      return { checks, detail: { response: res, providerStatus: statusSeen, storedText: text } };
    } finally {
      await env.close();
    }
  };
}

describe.skipIf(!lmEnabled)('SA4E-473 real VLM ingest (qwen-vl via LM Studio)', () => {
  beforeAll(async () => { await assertReachable(); });
  afterEach(() => { setMultimodalLlm(undefined); setMultimodalResolver(undefined); });
  it.each([['vlm-real-png', 'scan-sample.png'], ['vlm-real-scanned-pdf-pages', 'scan-sample.pdf']] as const)(
    '%s passes in at least 2 of 3 runs', async (name, fixture) => {
      const report = await runScenario(name, ingestScenario(fixture));
      reports.push(report);
      expect(report.passRate).toBeGreaterThanOrEqual(MIN_PASS_RATE);
    }, 1_200_000);
  afterAll(() => {
    setKbRagForTest(null);
    if (reports.length > 0) writeEvidence('SA4E-473', 'lmstudio-vlm-evidence.json', reports);
  });
});
