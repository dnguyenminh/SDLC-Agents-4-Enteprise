/**
 * SA4E-473 FSD S3 / BR-G3 — a scanned PDF whose OCR is empty falls back to the VLM page by page (the page
 * images come from a PdfRasterizer seam). Without a rasterizer the old explicit EXTRACTION_EMPTY stays.
 */
import { describe, it, expect, vi } from 'vitest';
import * as path from 'path';
import { OcrVlmExtractor } from '../multimodal/OcrVlmExtractor.js';
import { ConvertToolResolver } from '../ConvertToolResolver.js';
import type { PdfRasterizer } from '../PdfRasterizer.js';
import type { VlmClient } from '../multimodal/vlm.js';
import type { MultimodalLimits } from '../multimodal/models/MultimodalTypes.js';
import { FakeConvertGateway, FIXTURES } from './multimodal.fixtures.js';

const LIMITS: MultimodalLimits = { maxBytes: 1e7, convertTimeoutMs: 1000, ocrMinChars: 20, vlmEnabled: true };
const PDF = { filePath: path.join(FIXTURES, 'scan-sample.pdf'), ext: '.pdf', mediaType: 'application/pdf' };
const emptyOcr = () => new ConvertToolResolver(new FakeConvertGateway(() => ''));
const pages = (n: number): PdfRasterizer => ({ rasterize: vi.fn(async () => Array.from({ length: n }, (_, i) => Buffer.from(`page${i + 1}`))) });
const vlmEcho = (): VlmClient & { describe: ReturnType<typeof vi.fn> } => ({ describe: vi.fn(async (img: Buffer) => `text of ${img.toString()}`) }) as never;

describe('OcrVlmExtractor — scanned PDF pages through the VLM', () => {
  it('OCR empty + rasterizer + VLM => one VLM call per page, joined, method vlm', async () => {
    const vlm = vlmEcho();
    const out = await new OcrVlmExtractor(emptyOcr(), vlm, pages(2)).extract(PDF, LIMITS);
    expect(out).toMatchObject({ ok: true, method: 'vlm' });
    expect((out as { text: string }).text).toBe('text of page1\n\ntext of page2');
    expect(vlm.describe).toHaveBeenCalledTimes(2);
    expect(vlm.describe.mock.calls[0][1]).toBe('image/png');
  });

  it('a rasterizer failure is reported as EXTRACTION_FAILED, never turned into text', async () => {
    const broken: PdfRasterizer = { rasterize: async () => { throw new Error('pdftoppm missing'); } };
    const out = await new OcrVlmExtractor(emptyOcr(), vlmEcho(), broken).extract(PDF, LIMITS);
    expect(out).toMatchObject({ ok: false, status: 'EXTRACTION_FAILED' });
  });

  it('no page produced any text => EXTRACTION_EMPTY', async () => {
    const silent: VlmClient = { describe: async () => '' };
    const out = await new OcrVlmExtractor(emptyOcr(), silent, pages(2)).extract(PDF, LIMITS);
    expect(out).toMatchObject({ ok: false, status: 'EXTRACTION_EMPTY' });
  });

  it('VLM disabled => the PDF is not rasterized and stays EXTRACTION_EMPTY', async () => {
    const raster = pages(1);
    const out = await new OcrVlmExtractor(emptyOcr(), vlmEcho(), raster).extract(PDF, { ...LIMITS, vlmEnabled: false });
    expect(out).toMatchObject({ ok: false, status: 'EXTRACTION_EMPTY' });
    expect(raster.rasterize).not.toHaveBeenCalled();
  });
});
