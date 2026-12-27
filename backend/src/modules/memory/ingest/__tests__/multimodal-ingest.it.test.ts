/**
 * SA4E-473 — multimodal ingest through `mem_ingest_file` (handleIngestFile): formats, extracted text (never bytes),
 * provenance, idempotency. T-ACG.1 / T-ACG.2 / T-ACG.3 / T-ACG.4 / T-ACG.8. Real repo .drawio and real fixture files;
 * only the OCR/convert tool and the LLM are scripted (the real tools are exercised in multimodal-real-ocr.it.test.ts).
 */
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { handleIngestFile } from '../../dispatchers/crud.js';
import { ConvertToolResolver } from '../ConvertToolResolver.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { sha256Hex } from '../../chunking/ChunkMetadata.js';
import { describeDrawio } from '../multimodal/DrawioDescriber.js';
import { ProvenanceSchema } from '../multimodal/models/MultimodalTypes.js';
import { FakeConvertGateway, REPO_ROOT, count, entriesOf, installFakeEmbedding, makeIngestEnv, provenanceOf, stage, type IngestEnv } from './multimodal.fixtures.js';

const SCOPE = { userId: 'u-mm', projectId: 'proj-mm' };
const DRAWIO = path.join(REPO_ROOT, 'documents/F1-memory-kb/diagrams/architecture.drawio');
let env: IngestEnv;
beforeEach(async () => { setKbRagForTest({}); installFakeEmbedding(); env = await makeIngestEnv(); });
afterEach(async () => { await env.close(); });
afterAll(() => setKbRagForTest(null));

const ingest = async (file: string, gateway?: FakeConvertGateway, extra: Record<string, unknown> = {}) =>
  JSON.parse(await handleIngestFile(env.engine, SCOPE, env.ws, { file_path: file, ...extra }, gateway && new ConvertToolResolver(gateway)));

describe('SA4E-473 — .drawio (T-ACG.1-drawio / T-ACG.2-drawio-repo-files)', () => {
  it('a real repo .drawio becomes a description (labels + relations), not XML', async () => {
    const file = path.join(env.ws, 'architecture.drawio');
    fs.copyFileSync(DRAWIO, file);
    const res = await ingest(file);
    expect(res).toMatchObject({ status: 'ingested', entries: 1 });
    const [row] = await entriesOf(env.db, file);
    expect(row.content).toBe(describeDrawio(fs.readFileSync(DRAWIO, 'utf8')));
    expect(row.content).not.toContain('<mxGraphModel');
    expect(row.content).toContain('## Nodes');
    expect(row.content).toContain('-->');
  });

  it('T-ACG.4-provenance-fields: source, media type, method, fetched_at, content_hash are all set', async () => {
    const file = path.join(env.ws, 'architecture.drawio');
    fs.copyFileSync(DRAWIO, file);
    await ingest(file);
    const prov = await provenanceOf(env.db, file);
    expect(ProvenanceSchema.safeParse(prov).success).toBe(true);
    expect(prov).toMatchObject({ source: file, mediaType: 'application/vnd.jgraph.mxfile', extractionMethod: 'drawio-xml' });
    expect(Number.isNaN(Date.parse(prov!.fetchedAt))).toBe(false);
    const [row] = await entriesOf(env.db, file);
    expect(prov!.contentHash).toBe(sha256Hex(describeDrawio(fs.readFileSync(DRAWIO, 'utf8'))));
    expect(row.tags).toContain('extraction:drawio-xml');
  });

  it('T-ACG.8-chunk-from-text: chunks are built from the description (trusted ⇒ chunk + vector rows)', async () => {
    const file = path.join(env.ws, 'architecture.drawio');
    fs.copyFileSync(DRAWIO, file);
    const res = await ingest(file);
    expect(res.chunk_status).toBeUndefined();
    const chunks = await env.db.allAsync<{ body: string }>('SELECT body FROM knowledge_chunk');
    expect(chunks.length).toBeGreaterThan(0);
    for (const c of chunks) expect(c.body).not.toContain('<mxCell');
    expect(await count(env.db, 'knowledge_chunk_vector')).toBe(chunks.length);
  });

  it('inline drawio XML (content) is described too, never stored raw', async () => {
    const xml = fs.readFileSync(DRAWIO, 'utf8');
    await ingest('inline.drawio', undefined, { content: xml });
    const [row] = await env.db.allAsync<Record<string, any>>("SELECT * FROM knowledge_entries WHERE source LIKE '%inline.drawio'");
    expect(row.content).toContain('## Nodes');
    expect(row.content).not.toContain('<mxGraphModel');
  });

  it('a corrupt .drawio is rejected with a reason and creates 0 entries (T-ACG.7)', async () => {
    const file = path.join(env.ws, 'bad.drawio');
    fs.writeFileSync(file, '<html>nope</html>');
    const res = await ingest(file);
    expect(res).toMatchObject({ status: 'rejected', code: 'INVALID_DRAWIO', entries: 0 });
    expect(await count(env.db, 'knowledge_entries')).toBe(0);
  });
});

describe('SA4E-473 — binaries via the OCR/convert tool (T-ACG.1-png/docx/pptx/xlsx, T-ACG.3)', () => {
  it.each([['sample.docx', '# Quarterly plan\nBudget review'], ['sample.pptx', '# Roadmap 2027'], ['sample.xlsx', '| item | cost |\n| storage | 120 |']])(
    '%s becomes the converter text with provenance, not bytes', async (name, markdown) => {
      const file = stage(env, name);
      const res = await ingest(file, new FakeConvertGateway(() => markdown));
      expect(res).toMatchObject({ status: 'ingested', entries: 1 });
      const [row] = await entriesOf(env.db, file);
      expect(row.content).toBe(markdown);
      expect((await provenanceOf(env.db, file))!.extractionMethod).toBe('convert-tool');
    });

  it('a PNG and a scanned PDF are OCR text with method ocr (T-ACG.3-pdf-scan-ocr)', async () => {
    for (const name of ['scan-sample.png', 'scan-sample.pdf']) {
      const file = stage(env, name);
      await ingest(file, new FakeConvertGateway(() => 'SA4E multimodal scan fixture. Total amount 1500000 VND'));
      expect(await provenanceOf(env.db, file)).toMatchObject({ extractionMethod: 'ocr', tool: 'liteparse_convert' });
      expect((await entriesOf(env.db, file))[0].content).toContain('Total amount 1500000');
    }
  });

  it('raw bytes are never indexed: inline PNG bytes (content_base64) are staged, converted, and the temp file is removed', async () => {
    const png = fs.readFileSync(path.join(__dirname, 'fixtures', 'scan-sample.png'));
    const seen: string[] = [];
    const gw = new FakeConvertGateway((args) => { seen.push(String(args.path)); return 'text from the staged png file'; });
    const res = await ingest('upload.png', gw, { content_base64: png.toString('base64') });
    expect(res.status).toBe('ingested');
    const [row] = await env.db.allAsync<Record<string, any>>("SELECT * FROM knowledge_entries WHERE source LIKE '%upload.png'");
    expect(row.content).toBe('text from the staged png file');
    expect(row.content).not.toContain('PNG');
    expect(fs.existsSync(seen[0])).toBe(false);
  });

  it('re-ingesting the same file is idempotent (BR-G9): 1 row, replaced content', async () => {
    const file = stage(env, 'sample.docx');
    await ingest(file, new FakeConvertGateway(() => 'first version'));
    await ingest(file, new FakeConvertGateway(() => 'second version'));
    const rows = await entriesOf(env.db, file);
    expect(rows).toHaveLength(1);
    expect(rows[0].content).toBe('second version');
  });
});
