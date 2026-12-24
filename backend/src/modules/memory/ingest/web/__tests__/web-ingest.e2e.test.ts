/**
 * SA4E-478 E2E (T-AC1.8-DEDICATED-02/05 end to end): the MCP tool `mem_ingest_url` through the real MemoryToolDispatcher
 * and the REAL WebFetcher (pinned connect, redirects, limits) against a local http.createServer. Only the DNS names and the
 * loopback exception are injected (test policy); the governed ingest, quarantine and audit are the production code.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { MemoryToolDispatcher } from '../../../dispatchers/dispatcher.js';
import { MEMORY_TOOL_DEFINITIONS } from '../../../definitions/index.js';
import { WebFetcher } from '../WebFetcher.js';
import { resetMassInsertDetector } from '../MassInsertDetector.js';
import { setKbRagForTest } from '../../../../../config/kb-rag/kb-rag-store.js';
import { count, entriesOf, installFakeEmbedding, makeIngestEnv, provenanceOf, type IngestEnv } from '../../__tests__/multimodal.fixtures.js';
import { html, startServer, testPolicy, type TestServer } from './web.fixtures.js';

let env: IngestEnv;
let srv: TestServer;
beforeEach(async () => {
  installFakeEmbedding(); resetMassInsertDetector(); env = await makeIngestEnv();
  srv = await startServer((req, res) => {
    if (req.url === '/moved') { res.writeHead(301, { location: '/final' }); res.end(); return; }
    if (req.url === '/big') { html(res, 'z'.repeat(5000), 'text/plain'); return; }
    if (req.url === '/bin') { html(res, 'x', 'application/pdf'); return; }
    html(res, '<h1>Runbook</h1><p>Restart the worker after a deploy.</p>');
  });
  setKbRagForTest({ webIngestEnabled: 'true', webIngestAllowlist: 'fixture.test', webIngestMaxBytes: '1024', webIngestRetries: '0', webIngestTimeoutMs: '2000' });
});
afterEach(async () => { await srv.close(); await env.close(); });
afterAll(() => setKbRagForTest(null));

function dispatcher(): MemoryToolDispatcher {
  const d = new MemoryToolDispatcher(env.engine, env.ws);
  d.setScopeContext({ userId: 'u-e2e', projectId: 'proj-e2e' } as never);
  d.setWebFetcher(new WebFetcher(testPolicy(srv.port)));
  return d;
}
const call = async (d: MemoryToolDispatcher, path: string, extra: Record<string, unknown> = {}) =>
  JSON.parse((await d.dispatch('mem_ingest_url', { url: `http://fixture.test:${srv.port}${path}`, actor: 'bob', ...extra }))!);

describe('mem_ingest_url (MCP tool)', () => {
  it('is registered in the memory tool definitions with a required url', () => {
    const def = MEMORY_TOOL_DEFINITIONS.find((t) => t.name === 'mem_ingest_url') as { inputSchema: { required: string[] } };
    expect(def.inputSchema.required).toEqual(['url']);
  });

  it('fetches, converts, ingests with provenance (via a redirect), then re-ingest is UNCHANGED', async () => {
    const d = dispatcher();
    const first = await call(d, '/moved');
    expect(first).toMatchObject({ status: 'INGESTED', entries: 1, held: true });
    const source = `http://fixture.test:${srv.port}/moved`;
    const [row] = await entriesOf(env.db, source);
    expect(row.content).toContain('# Runbook');
    expect(await provenanceOf(env.db, source)).toMatchObject({ url: source, finalUrl: `http://fixture.test:${srv.port}/final`, trustTier: 'web', actor: 'bob' });
    expect(await call(d, '/moved')).toMatchObject({ status: 'UNCHANGED', entries: 0 });
    expect(await entriesOf(env.db, source)).toHaveLength(1);
  });

  it('size, content-type and domain limits are explicit refusals with 0 entries', async () => {
    const d = dispatcher();
    expect(await call(d, '/big')).toMatchObject({ status: 'TOO_LARGE', entries: 0 });
    expect(await call(d, '/bin')).toMatchObject({ status: 'CONTENT_TYPE_NOT_ALLOWED', entries: 0 });
    const out = JSON.parse((await d.dispatch('mem_ingest_url', { url: `http://other.test:${srv.port}/x` }))!);
    expect(out).toMatchObject({ status: 'DOMAIN_NOT_ALLOWED', entries: 0 });
    expect(await count(env.db, 'knowledge_entries')).toBe(0);
  });

  it('a missing url is a validation result, not a crash', async () => {
    expect(JSON.parse((await dispatcher().dispatch('mem_ingest_url', {}))!)).toMatchObject({ status: 'INVALID_URL', entries: 0 });
  });
});
