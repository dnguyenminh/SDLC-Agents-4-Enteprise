/**
 * Extracts inline base64 images (`data:image/<fmt>;base64,...`) from markdown/HTML
 * text during `mem_ingest_file` BEFORE chunking and PostgreSQL `tsvector` indexing.
 * Reuses the existing `readMultimodal` (MultimodalIngestService + VLM/OCR) pipeline
 * so image content becomes searchable text; falls back to a compact placeholder
 * so multi-megabyte base64 payloads never blow up a chunk past the 1 MB tsvector limit.
 */
import type { ConvertToolResolver } from '../ingest/ConvertToolResolver.js';
import { readMultimodal } from './ingest-multimodal.js';

const MD_INLINE_IMG_RE = /!\[([^\]]*)\]\(data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)\)/gi;
const HTML_INLINE_IMG_RE = /<img\b[^>]*?\bsrc=["']data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)["'][^>]*?>/gi;
const MAX_INLINE_IMAGES_PER_FILE = 20;

export type MultimodalReader = (
  src: { filePath: string; ext: string; contentBase64: string },
  resolver?: ConvertToolResolver,
) => Promise<{ ok: true; text: string } | { ok: false; response: string }>;

export interface InlineImageExtractResult {
  text: string;
  imagesFound: number;
  imagesDescribed: number;
  imagesStripped: number;
}

function normalizeExt(fmt: string): string {
  const lower = fmt.toLowerCase();
  return lower === 'jpeg' ? '.jpg' : `.${lower}`;
}

function approxKb(base64: string): number {
  const compact = base64.replace(/\s+/g, '');
  return Math.max(1, Math.round((compact.length * 3) / 4 / 1024));
}

function extractAlt(tag: string): string {
  const m = tag.match(/\balt=["']([^"']*)["']/i);
  return m ? m[1].trim() : '';
}

async function replaceOneImage(
  sourcePath: string,
  index: number,
  alt: string,
  fmt: string,
  rawBase64: string,
  reader: MultimodalReader,
  resolver?: ConvertToolResolver,
): Promise<{ replacement: string; described: boolean }> {
  const ext = normalizeExt(fmt);
  const label = alt || `${ext.slice(1)} image`;
  const kb = approxKb(rawBase64);
  if (index <= MAX_INLINE_IMAGES_PER_FILE) {
    try {
      const cleanB64 = rawBase64.replace(/\s+/g, '');
      const outcome = await reader(
        { filePath: `${sourcePath}#image-${index}${ext}`, ext, contentBase64: cleanB64 },
        resolver,
      );
      if (outcome.ok && outcome.text.trim()) {
        return { replacement: `[Image ${index}: ${label} — ${outcome.text.trim()}]`, described: true };
      }
    } catch { /* fall through to compact placeholder — never keep raw base64 */ }
  }
  return { replacement: `[Image ${index}: ${label} (base64 omitted, ~${kb} KB)]`, described: false };
}

/**
 * Replaces every inline base64 image in `text` with extracted text (via `readMultimodal`)
 * or a compact placeholder. Zero-overhead fast path when no `data:image/` URI exists.
 */
export async function extractInlineBase64Images(
  text: string,
  sourcePath: string,
  resolver?: ConvertToolResolver,
  reader: MultimodalReader = readMultimodal,
): Promise<InlineImageExtractResult> {
  if (!text || !text.includes('data:image/')) {
    return { text, imagesFound: 0, imagesDescribed: 0, imagesStripped: 0 };
  }
  let imagesFound = 0;
  let imagesDescribed = 0;
  let imagesStripped = 0;

  // Process markdown image syntax first.
  const mdMatches = [...text.matchAll(MD_INLINE_IMG_RE)];
  let out = text;
  for (const m of mdMatches) {
    imagesFound += 1;
    const { replacement, described } = await replaceOneImage(
      sourcePath, imagesFound, (m[1] || '').trim(), m[2], m[3], reader, resolver,
    );
    if (described) imagesDescribed += 1;
    else imagesStripped += 1;
    out = out.replace(m[0], replacement);
  }

  // Then handle HTML <img> tags with data:image/ URIs.
  const htmlMatches = [...out.matchAll(HTML_INLINE_IMG_RE)];
  for (const m of htmlMatches) {
    imagesFound += 1;
    const { replacement, described } = await replaceOneImage(
      sourcePath, imagesFound, extractAlt(m[0]), m[1], m[2], reader, resolver,
    );
    if (described) imagesDescribed += 1;
    else imagesStripped += 1;
    out = out.replace(m[0], replacement);
  }

  return { text: out, imagesFound, imagesDescribed, imagesStripped };
}
