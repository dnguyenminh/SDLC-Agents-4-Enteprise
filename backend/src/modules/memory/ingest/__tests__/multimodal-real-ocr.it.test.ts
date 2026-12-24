/**
 * SA4E-473 AC-G.3 / AC-G.9 — the REAL OCR path (T-ACG.3-pdf-scan-ocr): a real scanned PDF and a real PNG are read
 * by the real `tesseract` (+ `pdftoppm` for the PDF) behind the same ConvertToolResolver seam, through structured
 * argv. Skipped WITH a reason where the binaries are not installed (never a silent pass).
 */
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { handleIngestFile } from '../../dispatchers/crud.js';
import { ConvertToolResolver } from '../ConvertToolResolver.js';
import { setKbRagForTest } from '../../../../config/kb-rag/kb-rag-store.js';
import { TesseractGateway, installFakeEmbedding, makeIngestEnv, provenanceOf, realOcrAvailable, stage, entriesOf, type IngestEnv } from './multimodal.fixtures.js';

const REAL = realOcrAvailable();
if (!REAL) console.warn('[SA4E-473] real OCR test SKIPPED: tesseract/pdftoppm are not installed on this machine');
let env: IngestEnv;
beforeEach(async () => { setKbRagForTest({}); installFakeEmbedding(); env = await makeIngestEnv(); });
afterEach(async () => { await env.close(); });
afterAll(() => setKbRagForTest(null));

describe.skipIf(!REAL)('real OCR (tesseract + pdftoppm)', () => {
  it.each(['scan-sample.png', 'scan-sample.pdf'])('%s yields non-empty OCR text with method ocr', async (name) => {
    const file = stage(env, name);
    const res = JSON.parse(await handleIngestFile(env.engine, { userId: 'u', projectId: 'p' }, env.ws, { file_path: file }, new ConvertToolResolver(new TesseractGateway(), 120_000)));
    expect(res).toMatchObject({ status: 'ingested', entries: 1 });
    const [row] = await entriesOf(env.db, file);
    expect(row.content.length).toBeGreaterThan(20);
    expect(row.content).toMatch(/Total amount 1500000/);
    expect(row.content).toMatch(/Approved by Finance/);
    expect(await provenanceOf(env.db, file)).toMatchObject({ extractionMethod: 'ocr' });
  }, 120_000);
});
