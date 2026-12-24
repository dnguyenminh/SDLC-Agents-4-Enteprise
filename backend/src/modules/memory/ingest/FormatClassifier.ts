/**
 * FormatClassifier — phân loại file theo extension để quyết định luồng ingest.
 * (Design R5/R6) markdown/text → Direct Ingest; còn lại → binary (qua ConvertToolResolver).
 */
import * as path from 'path';

export type IngestFormat = 'markdown' | 'text' | 'diagram' | 'binary';

export interface ClassifyInput {
  filePath: string;
  ext?: string;   // optional; nếu không có sẽ suy ra từ filePath
  mime?: string;
}

const MARKDOWN_EXTS = new Set(['.md', '.markdown']);
const TEXT_EXTS = new Set(['.txt', '.csv', '.json', '.xml', '.yaml', '.yml', '.log']);

/** SA4E-473: draw.io files are described from their XML (no model, no converter). */
export const DRAWIO_EXT = '.drawio';

/** SA4E-473: media type per supported multimodal extension — anything else is refused (AC-G.7). */
export const MULTIMODAL_MEDIA_TYPES: Readonly<Record<string, string>> = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.doc': 'application/msword', '.ppt': 'application/vnd.ms-powerpoint', '.xls': 'application/vnd.ms-excel',
  '.odt': 'application/vnd.oasis.opendocument.text', '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet', '.rtf': 'application/rtf',
  '.drawio': 'application/vnd.jgraph.mxfile',
};

/** Trả về extension lowercase có dấu chấm, ví dụ '.docx'. */
export function normalizeExt(filePath: string, ext?: string): string {
  const raw = ext ?? path.extname(filePath);
  return raw.toLowerCase();
}

export function classifyFormat(input: ClassifyInput): IngestFormat {
  const ext = normalizeExt(input.filePath, input.ext);
  if (MARKDOWN_EXTS.has(ext)) { return 'markdown'; }
  if (TEXT_EXTS.has(ext)) { return 'text'; }
  if (ext === DRAWIO_EXT) { return 'diagram'; }
  if (input.mime && input.mime.startsWith('text/')) { return 'text'; }
  return 'binary';
}
