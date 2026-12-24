/**
 * SA4E-473 E2E with a FAKE LLM (T-ACG.3-pdf-scan-vlm-fallback): the real MemoryToolDispatcher + the real LLMService
 * (ollama adapter) pointed at a local fake Ollama server. OCR is empty ⇒ the image goes to the "VLM" as a base64 image;
 * the answer becomes the entry text with method `vlm`. A dead provider ⇒ explicit failure, 0 entries.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import { MemoryToolDispatcher } from '../../dispatchers/dispatcher.js';
import { ConvertToolResolver } from '../ConvertToolResolver.js';
import { LLMService } from '../../llm/LLMService.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { setMultimodalLlm, setMultimodalResolver } from '../multimodal/multimodal-runtime.js';
import { FakeConvertGateway, FIXTURES, count, installFakeEmbedding, makeIngestEnv, provenanceOf, stage, entriesOf, type IngestEnv } from './multimodal.fixtures.js';

const VLM_ANSWER = 'Invoice 2026-0042. Total amount 1500000 VND. Approved by Finance.';
let env: IngestEnv;
let server: http.Server;
let baseUrl = '';
const requests: Array<{ model: string; messages: Array<{ role: string; content: string; images?: string[] }> }> = [];

beforeEach(async () => {
  setKbRagForTest({}); installFakeEmbedding(); requests.length = 0;
  env = await makeIngestEnv();
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url === '/api/chat') requests.push(JSON.parse(body));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(req.url === '/api/chat' ? { message: { content: VLM_ANSWER }, eval_count: 7 } : { models: [] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await env.close();
  setMultimodalLlm(undefined); setMultimodalResolver(undefined);
});
afterAll(() => setKbRagForTest(null));

function dispatcher(llmBaseUrl: string, ocrAnswer = ''): MemoryToolDispatcher {
  const d = new MemoryToolDispatcher(env.engine, env.ws);
  d.setScopeContext({ userId: 'u-e2e', projectId: 'proj-e2e' } as never);
  d.setConvertResolver(new ConvertToolResolver(new FakeConvertGateway(() => ocrAnswer)));
  d.setLlmService(new LLMService({ provider: 'ollama', baseUrl: llmBaseUrl, model: 'fake-vlm' }));
  return d;
}

describe('E2E — image with empty OCR goes to the configured VLM provider (fake)', () => {
  it('the VLM answer is the entry text; the image travels as base64; provenance says vlm', async () => {
    const file = stage(env, 'scan-sample.png');
    const res = JSON.parse((await dispatcher(baseUrl).dispatch('mem_ingest_file', { file_path: file }))!);
    expect(res).toMatchObject({ status: 'ingested', entries: 1 });
    expect(requests).toHaveLength(1);
    const sent = requests[0].messages.find((m) => m.images)!;
    expect(Buffer.from(sent.images![0], 'base64').equals(fs.readFileSync(path.join(FIXTURES, 'scan-sample.png')))).toBe(true);
    expect((await entriesOf(env.db, file))[0].content).toBe(VLM_ANSWER);
    expect(await provenanceOf(env.db, file)).toMatchObject({ extractionMethod: 'vlm', mediaType: 'image/png' });
  });

  it('OCR with enough text wins: the VLM is never called', async () => {
    const file = stage(env, 'scan-sample.png');
    await dispatcher(baseUrl, 'Real OCR text with plenty of characters in it').dispatch('mem_ingest_file', { file_path: file });
    expect(requests).toHaveLength(0);
    expect(await provenanceOf(env.db, file)).toMatchObject({ extractionMethod: 'ocr' });
  });

  it('a provider that is down is an explicit failure with 0 entries (no invented text)', async () => {
    const res = JSON.parse((await dispatcher('http://127.0.0.1:1').dispatch('mem_ingest_file', { file_path: stage(env, 'scan-sample.png') }))!);
    expect(res).toMatchObject({ status: 'rejected', code: 'EXTRACTION_FAILED', entries: 0 });
    expect(await count(env.db, 'knowledge_entries')).toBe(0);
  });

  it('the VLM setting off ⇒ the provider is not called; OCR found nothing ⇒ explicit EXTRACTION_EMPTY, 0 entries', async () => {
    setKbRagForTest({ multimodalVlmEnabled: 'false' });
    const res = JSON.parse((await dispatcher(baseUrl).dispatch('mem_ingest_file', { file_path: stage(env, 'scan-sample.png') }))!);
    expect(res).toMatchObject({ status: 'rejected', code: 'EXTRACTION_EMPTY', entries: 0 });
    expect(requests).toHaveLength(0);
  });
});
