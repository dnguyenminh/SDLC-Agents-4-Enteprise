# SA4E-473 — AC → test map (Wave B3)

Run: `cd backend; npx vitest run src/modules/memory/ingest src/modules/memory/security src/modules/memory/chunking src/modules/memory/dispatchers src/server/routes/__tests__/admin.config-kbrag-b3.test.ts`

Code: `backend/src/modules/memory/ingest/multimodal/` (DrawioDescriber, drawio-render, OcrVlmExtractor, MultimodalIngestService, vlm, multimodal-runtime, models/MultimodalTypes), `dispatchers/ingest-multimodal.ts`, `dispatchers/ingest-file-pipeline.ts` (`ingestResolvedContent`), `dispatchers/ingest-provenance.ts`.

| AC | Test file → test | Level |
|---|---|---|
| G.1 formats | `multimodal-ingest.it.test.ts` → drawio / docx / pptx / xlsx / png + scanned pdf (real fixture files in `__tests__/fixtures/`, scripted converter) | IT |
| G.1/G.3 real OCR | `multimodal-real-ocr.it.test.ts` → real `tesseract` (+`pdftoppm` for the scan PDF), non-empty text, method ocr (skipped with reason where binaries are absent) | IT |
| G.2 drawio | `drawio-describer.unit.test.ts` → inline (plain, compressed, object wrappers, groups, HTML labels) + 60 real `documents/*/diagrams/*.drawio` | UT |
| G.3 OCR first, VLM fallback, method recorded | `ocr-vlm-extractor.unit.test.ts`; `multimodal-e2e-fake-llm.test.ts` (real MemoryToolDispatcher + LLMService + local fake Ollama; asserts the image is sent as base64) | UT/E2E |
| G.4 provenance | `multimodal-ingest.it.test.ts` → `ProvenanceSchema` on stored `structured_map.provenance` (source, mediaType, extractionMethod, fetchedAt, contentHash) | IT |
| G.5 quarantine / sanitize / no bypass | `multimodal-guardrails.it.test.ts` → injection ⇒ blocked quarantine row + 0 chunks; secret masked in entry and chunks; static no-bypass test | IT |
| G.6 size, timeout, structured argv | `multimodal-guardrails.it.test.ts` → FILE_TOO_LARGE (disk + inline bytes), CONVERT_TIMEOUT, args object, no `child_process` in sources | IT |
| G.7 explicit errors, 0 entries | `multimodal-guardrails.it.test.ts` → UNSUPPORTED_TYPE, EXTRACTION_EMPTY, FILE_NOT_FOUND, OCR_VLM_NOT_CONFIGURED; `INVALID_DRAWIO` in `multimodal-ingest.it.test.ts` | IT |
| G.8 chunk from text | `multimodal-ingest.it.test.ts` → chunks derive from the description, vectors = chunks | IT |
| G.9 per format | the rows above (one test per format) | IT |
| Parity | `multimodal-web.parity.test.ts` (SQLite always; PostgreSQL only with `TEST_PG_URL`, isolated schema) | parity |
| Config | `admin.config-kbrag-b3.test.ts` → 4 multimodal keys + `ocrProviderStatus` row | IT |

## Notes
- No OCR tool and no reachable LLM ⇒ `OCR_VLM_NOT_CONFIGURED` (HTTP-style legacy `unconvertible`/`no-tool` shape + `code`), 0 entries; the config screen shows the read-only row `kbRagStatus.ocrProviderStatus`.
- A scanned PDF has no VLM path (a PDF is not an image); with an empty OCR it ends in `EXTRACTION_EMPTY`.
- `content_base64` of a binary extension is now treated as BYTES (staged in a private temp file, converted, removed) instead of being decoded as UTF-8 text (that was an AC-G.8 violation).
- The PostgreSQL leg of the parity test was NOT run by the author (no `TEST_PG_URL` available in the session); run it on UAT with `TEST_PG_URL` set.
