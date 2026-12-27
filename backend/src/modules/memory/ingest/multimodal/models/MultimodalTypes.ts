/**
 * SA4E-473 — models of the multimodal ingest (BR-G1..G9): the extraction methods, the provenance
 * contract and the typed outcomes. Pure types + zod schemas, no behaviour.
 */
import { z } from 'zod';

/** How the indexed text was produced. */
export const EXTRACTION_METHODS = ['drawio-xml', 'convert-tool', 'ocr', 'vlm'] as const;
export type ExtractionMethod = (typeof EXTRACTION_METHODS)[number];

/** The provenance contract of one extracted entry (AC-G.4): every field is non-null. */
export const ProvenanceSchema = z.object({
  source: z.string().min(1),
  mediaType: z.string().min(1),
  extractionMethod: z.enum(EXTRACTION_METHODS),
  fetchedAt: z.string().min(1),
  contentHash: z.string().length(64),
  /** Convert/OCR tool that produced the text (when one did). */
  tool: z.string().optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

/** Explicit, machine-readable refusal codes (AC-G.6 / AC-G.7). */
export type MultimodalStatus =
  | 'UNSUPPORTED_TYPE' | 'FILE_TOO_LARGE' | 'FILE_NOT_FOUND' | 'CONVERT_TIMEOUT'
  | 'EXTRACTION_EMPTY' | 'OCR_VLM_NOT_CONFIGURED' | 'EXTRACTION_FAILED' | 'INVALID_DRAWIO';

/** A successful extraction: the text to index (never bytes) + its provenance. */
export interface MultimodalSuccess {
  ok: true;
  text: string;
  provenance: Provenance;
}

/** A refusal: nothing is ingested (0 entries). */
export interface MultimodalFailure {
  ok: false;
  status: MultimodalStatus;
  reason: string;
}
export type MultimodalResult = MultimodalSuccess | MultimodalFailure;

/** Limits applied to one extraction (from the kbRag settings). */
export interface MultimodalLimits {
  maxBytes: number;
  convertTimeoutMs: number;
  ocrMinChars: number;
  vlmEnabled: boolean;
}

/** Whether the OCR/VLM path can run — shown read-only in the admin config screen. */
export type OcrProviderStatus =
  | { state: 'ready'; ocr: boolean; vlm: boolean }
  | { state: 'OCR_VLM_NOT_CONFIGURED'; detail: string };
