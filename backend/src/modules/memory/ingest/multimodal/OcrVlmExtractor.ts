/**
 * SA4E-473 AC-G.3 — OcrVlmExtractor: OCR first (the registered convert tool via ConvertToolResolver),
 * the VLM only when OCR is empty/insufficient and the file is an image. The method used is returned.
 * No provider ⇒ an explicit status, never invented text.
 */
import * as fs from 'fs';
import pino from 'pino';
import type { ConvertToolResolver, ConvertReason } from '../ConvertToolResolver.js';
import type { VlmClient } from './vlm.js';
import { MAX_VLM_PAGES, type PdfRasterizer } from '../PdfRasterizer.js';
import type { ExtractionMethod, MultimodalLimits, MultimodalStatus } from './models/MultimodalTypes.js';

const logger = pino({ name: 'ocr-vlm-extractor' });

/** One extraction request over a file on disk. */
export interface ExtractRequest { filePath: string; ext: string; mediaType: string }

export type ExtractOutcome =
  | { ok: true; text: string; method: ExtractionMethod; tool?: string }
  | { ok: false; status: MultimodalStatus; reason: string; convertReason?: ConvertReason };

/** Extensions whose text comes from OCR (pixels), the rest are structured documents. */
const OCR_EXTS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff']);

export class OcrVlmExtractor {
  constructor(private readonly resolver?: ConvertToolResolver, private readonly vlm?: VlmClient, private readonly rasterizer?: PdfRasterizer) {}

  /** Extract the text of one binary file. */
  async extract(req: ExtractRequest, limits: MultimodalLimits): Promise<ExtractOutcome> {
    const converted = this.resolver
      ? await this.resolver.resolve({ filePath: req.filePath, ext: req.ext, mime: req.mediaType }, limits.convertTimeoutMs)
      : ({ ok: false, reason: 'no-tool' } as const);
    if (!converted.ok && converted.reason === 'timeout') {
      return { ok: false, status: 'CONVERT_TIMEOUT', reason: `convert tool exceeded ${limits.convertTimeoutMs} ms`, convertReason: 'timeout' };
    }
    const isOcr = OCR_EXTS.has(req.ext);
    const text = converted.ok ? converted.markdown.trim() : '';
    const enough = isOcr ? text.length >= limits.ocrMinChars : text.length > 0;
    if (converted.ok && enough) return { ok: true, text, method: isOcr ? 'ocr' : 'convert-tool', tool: converted.toolName };
    if (!isOcr) return this.refuseDocument(converted);
    return this.fallbackToVlm(req, limits, converted.ok ? 'empty-result' : converted.reason);
  }

  /** A structured document that did not convert: legacy `unconvertible` reasons are kept. */
  private refuseDocument(converted: { ok: boolean; reason?: ConvertReason; detail?: string }): ExtractOutcome {
    const reason = converted.ok ? 'empty-result' : (converted.reason ?? 'convert-failed');
    return { ok: false, status: reason === 'empty-result' ? 'EXTRACTION_EMPTY' : 'EXTRACTION_FAILED', reason: `convert: ${reason}`, convertReason: reason };
  }

  /** OCR gave nothing usable: VLM for images, an explicit status otherwise. */
  private async fallbackToVlm(req: ExtractRequest, limits: MultimodalLimits, ocrReason: ConvertReason): Promise<ExtractOutcome> {
    if (req.ext === '.pdf' && this.rasterizer && limits.vlmEnabled && this.vlm) return this.describePdfPages(req, limits);
    const isImage = req.mediaType.startsWith('image/');
    if (!isImage || !limits.vlmEnabled || !this.vlm) return this.noProvider(ocrReason, isImage, limits.vlmEnabled);
    const text = await this.describeSafely(await fs.promises.readFile(req.filePath), req);
    if (text === null) return { ok: false, status: 'EXTRACTION_FAILED', reason: 'the VLM provider failed (see the server log); nothing was extracted' };
    if (text.length === 0) return { ok: false, status: 'EXTRACTION_EMPTY', reason: 'OCR was empty and the VLM found no content' };
    return { ok: true, text, method: 'vlm' };
  }

  /** Scanned PDF, OCR empty: render the first pages and let the VLM read each one (FSD S3, BR-G3). */
  private async describePdfPages(req: ExtractRequest, limits: MultimodalLimits): Promise<ExtractOutcome> {
    let images: Buffer[];
    try {
      images = await this.rasterizer!.rasterize(req.filePath, MAX_VLM_PAGES, limits.convertTimeoutMs);
    } catch (err) {
      logger.error({ err }, '[multimodal] PDF page rendering failed — the file is not ingested');
      return { ok: false, status: 'EXTRACTION_FAILED', reason: 'the scanned PDF pages could not be rendered for the VLM (see the server log)' };
    }
    const texts: string[] = [];
    for (const image of images) {
      const text = await this.describeSafely(image, req, 'image/png');
      if (text === null) return { ok: false, status: 'EXTRACTION_FAILED', reason: 'the VLM provider failed on a PDF page (see the server log); nothing was extracted' };
      if (text) texts.push(text);
    }
    if (texts.length === 0) return { ok: false, status: 'EXTRACTION_EMPTY', reason: 'OCR was empty and the VLM found no content on the PDF pages' };
    return { ok: true, text: texts.join('\n\n'), method: 'vlm' };
  }  /** The VLM call; a provider failure is logged and reported (never swallowed, never turned into text). */
  private async describeSafely(image: Buffer, req: ExtractRequest, mediaType = req.mediaType): Promise<string | null> {
    try {
      return (await this.vlm!.describe(image, mediaType)).trim();
    } catch (err) {
      logger.error({ err, ext: req.ext }, '[multimodal] VLM provider failed — the file is not ingested');
      return null;
    }
  }

  /** The explicit "cannot do it" status: no OCR tool AND no VLM, or OCR ran and found nothing. */
  private noProvider(ocrReason: ConvertReason, isImage: boolean, vlmEnabled: boolean): ExtractOutcome {
    if (ocrReason === 'no-tool') {
      return { ok: false, status: 'OCR_VLM_NOT_CONFIGURED', convertReason: 'no-tool', reason: 'no OCR convert tool is registered' + (isImage && vlmEnabled ? ' and no LLM/VLM provider is configured' : ' (the VLM fallback is not available for this file)') };
    }
    return { ok: false, status: 'EXTRACTION_EMPTY', reason: `OCR produced no usable text (${ocrReason}) and no VLM fallback is available` };
  }
}
