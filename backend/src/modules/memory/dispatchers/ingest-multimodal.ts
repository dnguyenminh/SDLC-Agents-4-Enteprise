/**
 * SA4E-473 — the multimodal branch of `mem_ingest_file`: binary + draw.io files become extracted TEXT
 * (never bytes) with provenance, or an explicit refusal (0 entries). Called by `readFileContent`.
 */
import { MultimodalIngestService } from '../ingest/multimodal/MultimodalIngestService.js';
import { PdftoppmRasterizer } from '../ingest/PdfRasterizer.js';
import { getVlmClient } from '../ingest/multimodal/multimodal-runtime.js';
import { getKbRag } from '../../../config/kb-rag/kb-rag-store.js';
import type { ConvertToolResolver } from '../ingest/ConvertToolResolver.js';
import type { Provenance, MultimodalStatus } from '../ingest/multimodal/models/MultimodalTypes.js';

/** What the caller sent / what is on disk for one multimodal file. */
export interface MultimodalSource { filePath: string; ext: string; diskPath?: string; contentBase64?: string }

/** The extraction of one file: text + provenance, or the JSON response of the refusal. */
export type MultimodalOutcome =
  | { ok: true; text: string; provenance: Provenance }
  | { ok: false; response: string };

/** Run the multimodal extraction with the limits of the kbRag settings. */
export async function readMultimodal(src: MultimodalSource, resolver?: ConvertToolResolver): Promise<MultimodalOutcome> {
  const cfg = getKbRag();
  const svc = new MultimodalIngestService(resolver, getVlmClient(), {
    maxBytes: cfg.multimodalMaxBytes, convertTimeoutMs: cfg.multimodalConvertTimeoutMs,
    ocrMinChars: cfg.multimodalOcrMinChars, vlmEnabled: cfg.multimodalVlmEnabled,
  }, new PdftoppmRasterizer()); // scanned PDF pages -> VLM when OCR is empty (FSD S3)
  const res = await svc.prepare({
    sourcePath: src.filePath, ext: src.ext, diskPath: src.diskPath,
    bytes: src.contentBase64 ? Buffer.from(src.contentBase64, 'base64') : undefined,
  });
  if (res.ok) return { ok: true, text: res.text, provenance: res.provenance };
  return { ok: false, response: refusal(src.filePath, res.status, res.reason, res.convertReason) };
}

/** Legacy convert failures keep the `unconvertible` shape; every new refusal is `rejected` + a code. */
function refusal(file: string, code: MultimodalStatus, reason: string, convertReason?: string): string {
  if (convertReason) return JSON.stringify({ status: 'unconvertible', file, reason: convertReason, code, detail: reason });
  return JSON.stringify({ status: 'rejected', file, code, reason, entries: 0 });
}
