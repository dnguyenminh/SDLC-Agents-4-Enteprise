/**
 * SA4E-473 FSD S3 / BR-G3 — renders the first pages of a scanned PDF to PNG so the VLM can read them when OCR
 * found nothing. Structured argv only (no shell); the temp directory is always removed.
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { promisify } from 'util';

const run = promisify(execFile);
/** Pages sent to the VLM per PDF: bounds cost/latency of one ingest (a scan is read page by page). */
export const MAX_VLM_PAGES = 3;
/** Render resolution: 150 dpi keeps small print legible without huge base64 payloads. */
const RENDER_DPI = '150';

/** Renders PDF pages to PNG buffers. */
export interface PdfRasterizer {
  /** @throws when the renderer is missing or fails — the caller reports it, nothing is invented */
  rasterize(pdfPath: string, maxPages: number, timeoutMs: number): Promise<Buffer[]>;
}

/** `pdftoppm` (poppler) backed rasterizer. */
export class PdftoppmRasterizer implements PdfRasterizer {
  async rasterize(pdfPath: string, maxPages: number, timeoutMs: number): Promise<Buffer[]> {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kb-pdf-pages-'));
    try {
      await run('pdftoppm', ['-r', RENDER_DPI, '-png', '-l', String(maxPages), pdfPath, path.join(dir, 'page')], { timeout: timeoutMs });
      const pages = (await fs.promises.readdir(dir)).filter((f) => f.endsWith('.png')).sort();
      return await Promise.all(pages.map((p) => fs.promises.readFile(path.join(dir, p))));
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  }
}
