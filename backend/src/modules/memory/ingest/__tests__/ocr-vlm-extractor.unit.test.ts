/**
 * SA4E-473 AC-G.3 / AC-G.6 / AC-G.7 — OcrVlmExtractor: OCR first, VLM only when OCR is empty/insufficient,
 * the method recorded, an explicit status (never invented text) when nothing is configured.
 */
import { describe, it, expect, vi } from 'vitest';
import * as path from 'path';
import { OcrVlmExtractor } from '../multimodal/OcrVlmExtractor.js';
import { ConvertToolResolver } from '../ConvertToolResolver.js';
import type { VlmClient } from '../multimodal/vlm.js';
import type { MultimodalLimits } from '../multimodal/models/MultimodalTypes.js';
import { FakeConvertGateway, FIXTURES } from './multimodal.fixtures.js';

const LIMITS: MultimodalLimits = { maxBytes: 1e7, convertTimeoutMs: 1000, ocrMinChars: 20, vlmEnabled: true };
const PNG = { filePath: path.join(FIXTURES, 'scan-sample.png'), ext: '.png', mediaType: 'image/png' };
const PDF = { filePath: path.join(FIXTURES, 'scan-sample.pdf'), ext: '.pdf', mediaType: 'application/pdf' };
const DOCX = { filePath: path.join(FIXTURES, 'sample.docx'), ext: '.docx', mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const vlm = (text: string): VlmClient => ({ describe: vi.fn(async () => text) });
const resolver = (answer: string, available = true) => new ConvertToolResolver(new FakeConvertGateway(() => answer, available));

describe('OcrVlmExtractor', () => {
  it('OCR first: enough text ⇒ method ocr, the VLM is never called', async () => {
    const client = vlm('should not be used');
    const out = await new OcrVlmExtractor(resolver('Invoice 2026-0042 total 1500000 VND'), client).extract(PNG, LIMITS);
    expect(out).toMatchObject({ ok: true, method: 'ocr', tool: 'liteparse_convert' });
    expect(client.describe).not.toHaveBeenCalled();
  });

  it('OCR empty on an image ⇒ VLM fallback, method vlm', async () => {
    const client = vlm('A scanned invoice, total 1500000');
    const out = await new OcrVlmExtractor(resolver(''), client).extract(PNG, LIMITS);
    expect(out).toMatchObject({ ok: true, method: 'vlm', text: 'A scanned invoice, total 1500000' });
    expect(client.describe).toHaveBeenCalledOnce();
  });

  it('OCR below ocrMinChars counts as insufficient ⇒ VLM', async () => {
    const out = await new OcrVlmExtractor(resolver('x y'), vlm('real description of the image')).extract(PNG, LIMITS);
    expect(out).toMatchObject({ ok: true, method: 'vlm' });
  });

  it('no OCR tool and no VLM ⇒ OCR_VLM_NOT_CONFIGURED, no text', async () => {
    const out = await new OcrVlmExtractor(resolver('', false), undefined).extract(PNG, LIMITS);
    expect(out).toMatchObject({ ok: false, status: 'OCR_VLM_NOT_CONFIGURED' });
  });

  it('VLM disabled in the settings ⇒ not used even when a provider exists', async () => {
    const client = vlm('x');
    const out = await new OcrVlmExtractor(resolver('', false), client).extract(PNG, { ...LIMITS, vlmEnabled: false });
    expect(out).toMatchObject({ ok: false, status: 'OCR_VLM_NOT_CONFIGURED' });
    expect(client.describe).not.toHaveBeenCalled();
  });

  it('a scanned PDF with empty OCR has no VLM path (needs an image) ⇒ explicit EXTRACTION_EMPTY', async () => {
    const out = await new OcrVlmExtractor(resolver(''), vlm('x')).extract(PDF, LIMITS);
    expect(out).toMatchObject({ ok: false, status: 'EXTRACTION_EMPTY' });
  });

  it('the VLM reporting no content ⇒ EXTRACTION_EMPTY (0 entries)', async () => {
    const out = await new OcrVlmExtractor(resolver(''), vlm('')).extract(PNG, LIMITS);
    expect(out).toMatchObject({ ok: false, status: 'EXTRACTION_EMPTY' });
  });

  it('a VLM provider failure is reported (EXTRACTION_FAILED), never turned into text', async () => {
    const broken: VlmClient = { describe: async () => { throw new Error('provider down'); } };
    const out = await new OcrVlmExtractor(resolver(''), broken).extract(PNG, LIMITS);
    expect(out).toMatchObject({ ok: false, status: 'EXTRACTION_FAILED' });
  });

  it('a convert call over the deadline ⇒ CONVERT_TIMEOUT (legacy reason timeout)', async () => {
    const slow = new ConvertToolResolver(new FakeConvertGateway(() => new Promise(() => undefined)));
    const out = await new OcrVlmExtractor(slow, vlm('x')).extract(PNG, { ...LIMITS, convertTimeoutMs: 30 });
    expect(out).toMatchObject({ ok: false, status: 'CONVERT_TIMEOUT', convertReason: 'timeout' });
  });

  it('documents (docx) use the converter text as is (method convert-tool); a missing tool keeps the legacy no-tool reason', async () => {
    expect(await new OcrVlmExtractor(resolver('# Quarterly plan'), undefined).extract(DOCX, LIMITS))
      .toMatchObject({ ok: true, method: 'convert-tool', text: '# Quarterly plan' });
    expect(await new OcrVlmExtractor(resolver('', false), undefined).extract(DOCX, LIMITS))
      .toMatchObject({ ok: false, convertReason: 'no-tool' });
  });
});
