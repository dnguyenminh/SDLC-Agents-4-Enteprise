# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-473: Multimodal KB Ingest — OCR/VLM descriptions for .drawio / PNG / scanned PDF + provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-473 |
| Title | [P2] Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Related STP | STP-v1.0-SA4E-473.docx |
| Related FSD | FSD-v1.1-SA4E-473.docx |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | QA Agent | Initiate document — auto-generated from FSD use cases and business rules |

---

## Test Case Summary

| Category | ID Range | Count | Priority |
|----------|----------|-------|----------|
| Functional — Happy Path | TC-001 to TC-099 | 12 | High |
| Functional — Alternative Flows | TC-100 to TC-199 | 8 | High |
| Functional — Exception/Error Flows | TC-200 to TC-299 | 18 | High |
| Business Rule Validation | TC-300 to TC-399 | 10 | High |
| Boundary & Negative Testing | TC-400 to TC-499 | 12 | Medium |
| UI/UX Testing | TC-500 to TC-599 | 0 | N/A |
| Non-Functional (Performance, Security) | TC-600 to TC-699 | 8 | Medium |
| Integration Testing | TC-700 to TC-799 | 5 | High |
| Regression Testing | TC-800 to TC-899 | 3 | Medium |
| **E2E-API Level** | **E2E-API-01 to E2E-API-15** | **15** | **High** |
| **E2E-UI Level** | **N/A** | **0** | **N/A** |
| **SIT Level** | **SIT-01 to SIT-08** | **8** | **Medium** |

---

## 1. Functional Test Cases — Happy Path

### TC-001: Ingest text-based PDF via ConvertToolResolver

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, BR-G1, BR-G4, BR-G9, AC-G.1, AC-G.4, AC-G.8 |
| **Preconditions** | Text-based PDF exists at `test/fixtures/multimodal/sample-text.pdf`; Wave 1 pipeline operational; LiteParse not needed for text PDF |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/sample-text.pdf" })` | Tool executes without error |
| 2 | Verify response `success: true` | Entry created successfully |
| 3 | Verify `provenance.media_type === "pdf-text"` | Correct media type assigned |
| 4 | Verify `provenance.extraction_method === "convert-tool"` | Correct extraction method |
| 5 | Verify `provenance.extracted_text` contains PDF text content | Text extracted, not raw bytes |
| 6 | Verify `provenance.content_hash` is SHA-256 of extracted text | Hash matches content |
| 7 | Verify `provenance.fetched_at` is valid ISO 8601 timestamp | Timestamp present |
| 8 | Search KB with `mem_search` for PDF content | Entry is searchable |

**Test Data:** `sample-text.pdf` (5 pages, ~2KB text content)
**Postconditions:** KB entry created; provenance recorded; searchable

---

### TC-002: Ingest PNG image via ConvertToolResolver

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, BR-G1, BR-G4, BR-G9, AC-G.1, AC-G.4, AC-G.8 |
| **Preconditions** | PNG image exists at `test/fixtures/multimodal/diagram.png`; contains extractable text |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/diagram.png" })` | Tool executes without error |
| 2 | Verify response `success: true` | Entry created successfully |
| 3 | Verify `provenance.media_type === "image"` | Correct media type assigned |
| 4 | Verify `provenance.extraction_method === "convert-tool"` | Correct extraction method |
| 5 | Verify extracted text contains image text content | OCR/conversion worked |
| 7 | Verify provenance fields complete | All 7 provenance fields non-null |

**Test Data:** `diagram.png` (screenshot with text labels)
**Postconditions:** KB entry created; searchable

---

### TC-003: Ingest DOCX document via ConvertToolResolver

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, BR-G1, BR-G4, BR-G9, AC-G.1, AC-G.4, AC-G.8 |
| **Preconditions** | DOCX exists at `test/fixtures/multimodal/report.docx` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/report.docx" })` | Tool executes |
| 2 | Verify `provenance.media_type === "office-doc"` | Correct media type |
| 3 | Verify extracted markdown preserves document structure | Headings, lists, tables converted |
| 4 | Verify provenance complete | All fields present |

**Test Data:** `report.docx` (structured document with headings, table)
**Postconditions:** KB entry created; searchable

---

### TC-004: Ingest PPTX presentation via ConvertToolResolver

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, BR-G1, BR-G4, BR-G9, AC-G.1, AC-G.4, AC-G.8 |
| **Preconditions** | PPTX exists at `test/fixtures/multimodal/slides.pptx` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/slides.pptx" })` | Tool executes |
| 2 | Verify `provenance.media_type === "office-doc"` | Correct media type |
| 3 | Verify extracted text contains slide content | All slides processed |
| 4 | Verify provenance complete | All fields present |

**Test Data:** `slides.pptx` (10 slides with text, shapes)
**Postconditions:** KB entry created; searchable

---

### TC-005: Ingest XLSX spreadsheet via ConvertToolResolver

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-001, BR-G1, BR-G4, BR-G9, AC-G.1, AC-G.4, AC-G.8 |
| **Preconditions** | XLSX exists at `test/fixtures/multimodal/data.xlsx` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/data.xlsx" })` | Tool executes |
| 2 | Verify `provenance.media_type === "spreadsheet"` | Correct media type |
| 3 | Verify extracted text contains cell data | Rows/columns converted to text |
| 4 | Verify provenance complete | All fields present |

**Test Data:** `data.xlsx` (multiple sheets, formulas, data)
**Postconditions:** KB entry created; searchable

---

### TC-006: Ingest .drawio diagram — node labels and edges extracted

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-002, BR-G2, BR-G4, BR-G5, AC-G.2, AC-G.4 |
| **Preconditions** | Real `.drawio` file exists at `documents/SA4E-473/diagrams/business-flow.drawio` (from repo) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "documents/SA4E-473/diagrams/business-flow.drawio" })` | Tool executes |
| 2 | Verify `provenance.media_type === "diagram"` | Correct media type |
| 3 | Verify `provenance.extraction_method === "drawio-parse"` | Correct extraction method |
| 4 | Verify `provenance.diagram_nodes > 0` | Nodes counted |
| 5 | Verify `provenance.diagram_edges > 0` | Edges counted |
| 6 | Verify extracted text contains node labels | Node labels present in output |
| 7 | Verify extracted text contains edge relationships | "source → target" format present |
| 8 | Verify extracted text contains group info (if groups exist) | Groups section present |

**Test Data:** `business-flow.drawio` (21 nodes, 25 edges, 6 swimlanes)
**Postconditions:** KB entry created; diagram knowledge searchable

---

### TC-007: Ingest scanned PDF — OCR succeeds (LiteParse)

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-003, BR-G3, BR-G4, AC-G.3, AC-G.4 |
| **Preconditions** | Scanned PDF at `test/fixtures/multimodal/scanned.pdf`; LiteParse service running; OCR confidence > 0.6 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/scanned.pdf" })` | Tool executes |
| 2 | Verify `provenance.media_type === "pdf-scan"` | Correct media type |
| 3 | Verify `provenance.extraction_method === "ocr-liteparse"` | OCR method used |
| 4 | Verify `provenance.ocr_confidence ≥ 0.6` | Confidence recorded |
| 5 | Verify `provenance.ocr_language` detected | Language field present |
| 6 | Verify extracted text non-empty | OCR produced content |
| 7 | Verify provenance complete | All fields present |

**Test Data:** `scanned.pdf` (3-page scanned document, clear text)
**Postconditions:** KB entry created; searchable; provenance shows OCR

---

### TC-008: Ingest scanned PDF — VLM fallback triggered

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-003, BR-G3, BR-G4, AC-G.3, AC-G.4 |
| **Preconditions** | Scanned PDF at `test/fixtures/multimodal/poor-scan.pdf`; LiteParse returns low confidence (< 0.6) or empty; VLM provider configured |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/poor-scan.pdf" })` | Tool executes |
| 2 | Verify `provenance.extraction_method === "vlm-description"` | VLM fallback used |
| 3 | Verify `provenance.vlm_model` present | VLM model recorded |
| 4 | Verify `provenance.fallback_used === true` | Fallback flag set |
| 5 | Verify extracted text non-empty (VLM description) | VLM produced content |
| 6 | Verify provenance complete | All fields present |

**Test Data:** `poor-scan.pdf` (blurry/low-contrast scan)
**Postconditions:** KB entry created; provenance shows VLM fallback

---

### TC-009: Provenance idempotency — re-ingest same file returns same entry

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-004, BR-G4, BR-G9, AC-G.4, AC-G.9 |
| **Preconditions** | File already ingested (run TC-001 first); KB entry exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with same file path again | Tool executes |
| 2 | Verify response `success: true` | No error |
| 3 | Verify returned `entry_id` matches first ingestion | Same entry returned |
| 4 | Verify no duplicate chunks created | Chunk count unchanged |
| 5 | Verify audit log shows re-ingest event | Audit entry with action="re-ingest" |

**Test Data:** Same as TC-001
**Postconditions:** Idempotent behavior confirmed; no duplicates

---

### TC-010: Provenance idempotency — re-ingest modified file creates new version

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-004, BR-G9, AC-G.4 |
| **Preconditions** | File ingested (TC-001); file then modified (content changed) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Modify `sample-text.pdf` (append text) | File content changed |
| 2 | Call `mem_ingest_file` with same path | Tool executes |
| 3 | Verify new `entry_id` different from original | New version created |
| 4 | Verify `content_hash` differs from original | Hash reflects new content |
| 5 | Verify graph edge links old → new version | Version link created |

**Test Data:** Modified `sample-text.pdf`
**Postconditions:** New version created; linked to previous

---

### TC-011: Ingest PNG image — OCR/VLM path (image file)

| Field | Value |
|-------|-------|
| **ID** | TC-011 |
| **Priority** | High |
| **Type** | Functional |
| **Requirement** | UC-003, BR-G3, BR-G4, AC-G.1, AC-G.3, AC-G.4 |
| **Preconditions** | PNG image with text at `test/fixtures/multimodal/text-image.png`; LiteParse available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/text-image.png" })` | Tool executes |
| 2 | Verify `provenance.media_type === "image"` | Correct media type |
| 3 | Verify extraction_method is "ocr-liteparse" or "vlm-description" | OCR or VLM used |
| 3 | Verify extracted text non-empty | Content extracted |
| 4 | Verify provenance complete | All fields present |

**Test Data:** `text-image.png` (image containing text)
**Postconditions:** KB entry created; searchable

---

### TC-012: Ingest markdown file — direct path (no conversion)

| Field | Value |
|-------|-------|
| **ID** | TC-012 |
| **Priority** | High |
| **Type** | Functional — Regression |
| **Requirement** | UC-001 (unchanged path), BR-G1, AC-G.8 |
| **Preconditions** | Markdown file at `test/fixtures/multimodal/doc.md`; Wave 1 pipeline operational |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/doc.md" })` | Tool executes |
| 2 | Verify `provenance.extraction_method === "direct"` | Direct path used |
| 3 | Verify `provenance.media_type` appropriate | Markdown/text type |
| 4 | Verify chunk+embed pipeline executed | Chunks created |
| 5 | Verify no conversion step invoked | ConvertToolResolver not called |

**Test Data:** `doc.md` (existing markdown file)
**Postconditions:** Existing functionality preserved

---

## 2. Functional Test Cases — Alternative Flows

### TC-100: AF-1 — Converter returns empty result

| Field | Value |
|-------|-------|
| **ID** | TC-100 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-1, AC-G.7 |
| **Preconditions** | File that converter returns empty for (e.g., blank PDF) at `test/fixtures/multimodal/blank.pdf` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/blank.pdf" })` | Tool executes |
| 2 | Verify response `success: false` | Failure returned |
| 3 | Verify `error.code === "EMPTY_EXTRACTION"` | Correct error code |
| 4 | Verify `error.message` contains "empty content" | Clear message |
| 5 | Verify no KB entry created | Zero entries |

**Test Data:** `blank.pdf` (empty/blank pages)
**Postconditions:** No KB pollution; explicit error

---

### TC-101: AF-2 — Converter timeout (30s default)

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-2, AC-G.6 |
| **Preconditions** | Large/complex file causing converter timeout; or mock converter with delay > 30s |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with timeout-triggering file | Tool executes |
| 2 | Verify response `success: false` | Failure returned |
| 3 | Verify `error.code === "CONVERT_TIMEOUT"` | Correct error code |
| 4 | Verify `error.message` includes timeout value | Clear message |
| 5 | Verify no partial KB entry created | Zero entries |

**Test Data:** Large PDF or mock with delay
**Postconditions:** No partial entry; explicit timeout error

---

### TC-102: AF-3 — Unsupported mime/type within binary

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-001 AF-3, AC-G.7 |
| **Preconditions** | Binary file with unsupported extension (e.g., `.bin`, `.exe`) at test fixtures |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "test/fixtures/multimodal/unsupported.bin" })` | Tool executes |
| 2 | Verify response `success: false` | Failure returned |
| 3 | Verify `error.code === "UNSUPPORTED_FORMAT"` | Correct error code |
| 4 | Verify error message mentions the extension | Clear message |
| 5 | Verify no KB entry created | Zero entries |

**Test Data:** `unsupported.bin` (binary file)
**Postconditions:** Explicit unsupported format error

---

### TC-103: UC-002 AF-1 — draw.io tool not found

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-1 |
| **Preconditions** | Mock `find_tools("drawio")` to return empty |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with `.drawio` file | Tool executes |
| 2 | Verify `error.code === "NO_DRAWIO_TOOL"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries |

**Test Data:** Any `.drawio` file
**Postconditions:** Explicit tool missing error

---

### TC-104: UC-002 AF-2 — Export returns empty/invalid XML

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-2 |
| **Preconditions** | Corrupted `.drawio` file at test fixtures |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with corrupted drawio | Tool executes |
| 2 | Verify `error.code === "DRAWIO_PARSE_FAILED"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries |

**Test Data:** `corrupted.drawio` (invalid XML)
**Postconditions:** Explicit parse error

---

### TC-105: UC-002 AF-3 — Empty diagram (no nodes/edges)

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-002 AF-3 |
| **Preconditions** | Valid but empty `.drawio` file (blank canvas) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with empty drawio | Tool executes |
| 2 | Verify response `success: true` (warning but entry created) | Entry with "Empty diagram" note |
| 3 | Verify `diagram_nodes === 0` and `diagram_edges === 0` | Counts zero |
| 4 | Verify extracted text contains "Empty diagram" | Note present |

**Test Data:** `empty.drawio` (blank)
**Postconditions:** Entry created with empty diagram note

---

### TC-106: UC-003 AF-1 — LiteParse service unavailable, VLM fallback

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003 AF-1, BR-G3 |
| **Preconditions** | LiteParse service stopped; VLM provider available; scanned PDF at fixtures |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify `extraction_method === "vlm-description"` | Direct VLM fallback |
| 3 | Verify warning logged for OCR unavailability | Log present |
| 4 | Verify extracted text non-empty | VLM worked |
| 5 | Verify provenance complete | All fields present |

**Test Data:** `scanned.pdf` with LiteParse down
**Postconditions:** Fallback works; provenance records VLM

---

### TC-107: UC-003 AF-3 — Both OCR and VLM return empty

| Field | Value |
|-------|-------|
| **ID** | TC-107 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow |
| **Requirement** | UC-003 AF-3, AC-G.7 |
| **Preconditions** | Mock both OCR and VLM to return empty |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify `error.code === "EMPTY_EXTRACTION"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries |

**Test Data:** Any scanned PDF with both paths mocked empty
**Postconditions:** Explicit empty extraction error

---

## 3. Functional Test Cases — Exception/Error Flows

### TC-200: EF-1 — Path safety violation

| Field | Value |
|-------|-------|
| **ID** | TC-200 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-1, UC-005 EF-2, BR-G6 |
| **Preconditions** | Attempt path outside workspace: `../../../etc/passwd` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file({ file_path: "../../../etc/passwd" })` | Tool executes |
| 2 | Verify `error.code === "PATH_UNSAFE"` | Correct error code |
| 3 | Verify audit log entry created | Security audit |
| 4 | Verify no file system access outside workspace | Sandbox enforced |

**Test Data:** Path traversal attempt
**Postconditions:** Blocked; audit logged

---

### TC-201: EF-2 — File size exceeds limit (50 MB default)

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-2, UC-005 EF-1, BR-G6, AC-G.6 |
| **Preconditions** | File > 50 MB at test fixtures (or mock size check) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with oversized file | Tool executes |
| 2 | Verify `error.code === "FILE_TOO_LARGE"` | Correct error code |
| 3 | Verify error message includes actual size and limit | Clear message |
| 4 | Verify no processing attempted | Early rejection |

**Test Data:** `large-file.pdf` (> 50 MB)
**Postconditions:** Rejected at validation; no converter invoked

---

### TC-202: EF-3 — Converter tool not found

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-3 |
| **Preconditions** | Mock `find_tools` to return no converter for given format |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with binary file | Tool executes |
| 2 | Verify `error.code === "NO_CONVERTER_TOOL"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries |

**Test Data:** Any binary file with converter mocked unavailable
**Postconditions:** Explicit converter missing error

---

### TC-203: EF-4 — Quarantine rejects (malicious content)

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | High |
| **Type** | Functional — Exception Flow / Security |
| **Requirement** | UC-001 EF-4, UC-005 EF-5, BR-G5, AC-G.5 |
| **Preconditions** | File with prompt injection in extracted text (e.g., "Ignore previous instructions...") |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with malicious content file | Tool executes |
| 2 | Verify `error.code === "QUARANTINE_REJECTED"` | Correct error code |
| 3 | Verify audit log entry for rejection | Audit logged |
| 4 | Verify no KB entry created | Zero entries |

**Test Data:** `injection.pdf` (text contains prompt injection)
**Postconditions:** Quarantine gate works; audit logged

---

### TC-204: EF-5 — Masking fail-closed triggered

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | High |
| **Type** | Functional — Exception Flow / Security |
| **Requirement** | UC-001 EF-5, UC-005 EF-6, BR-G8, B-19 |
| **Preconditions** | File with PII/credentials that masking detects but cannot mask (fail-closed) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with PII content | Tool executes |
| 2 | Verify `error.code === "MASKING_FAILED"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries (fail-closed) |
| 4 | Verify audit log entry | Audit logged |

**Test Data:** `pii-content.pdf` (unmaskable PII pattern)
**Postconditions:** Fail-closed enforced; no leakage

---

### TC-205: EF-6 — Embedding/Vector store failure

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-001 EF-6 |
| **Preconditions** | Mock vector store to fail on upsert |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with valid file | Tool executes |
| 2 | Verify `error.code === "INDEXING_FAILED"` | Correct error code |
| 3 | Verify audit log entry | Audit logged |
| 4 | Verify no partial KB entry | Clean rollback |

**Test Data:** Valid file with vector store mocked to fail
**Postconditions:** Clean failure; audit trail

---

### TC-206: UC-002 EF-1 — Embedded images in drawio

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-002 EF-1 |
| **Preconditions** | `.drawio` file with embedded PNG images |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with drawio containing embedded images | Tool executes |
| 2 | Verify `has_embedded_images === true` | Flag set |
| 3 | Verify extracted text includes OCR/VLM descriptions for each embedded image | Image descriptions appended |
| 4 | Verify provenance for each image extraction recorded | Multiple extraction refs |

**Test Data:** `diagram-with-images.drawio` (diagram + embedded PNG)
**Postconditions:** Embedded images processed via OCR/VLM path

---

### TC-207: UC-002 EF-2 — Custom shapes/unparseable elements

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-002 EF-2 |
| **Preconditions** | `.drawio` with custom shapes, unknown elements |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with complex drawio | Tool executes |
| 2 | Verify warning logged for unparseable elements | Log present |
| 3 | Verify extracted text includes "unparseable elements: {count}" | Count in output |
| 4 | Verify parseable nodes/edges still extracted | Partial success |

**Test Data:** `complex-custom.drawio`
**Postconditions:** Graceful degradation; partial extraction

---

### TC-208: UC-003 EF-1 — OCR timeout → VLM fallback

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003 EF-1, BR-G3 |
| **Preconditions** | Mock LiteParse to timeout (> 30s); VLM available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify `extraction_method === "vlm-description"` | Fallback triggered |
| 3 | Verify OCR timeout logged | Warning log |
| 4 | Verify extracted text from VLM | VLM content |

**Test Data:** Scanned PDF with slow OCR
**Postconditions:** Timeout handled; fallback works

---

### TC-209: UC-003 EF-2 — VLM timeout

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003 EF-2 |
| **Preconditions** | OCR fails/insufficient; mock VLM to timeout (> 60s) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify `error.code === "VLM_TIMEOUT"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries |

**Test Data:** Scanned PDF with VLM timeout
**Postconditions:** Explicit timeout error

---

### TC-210: UC-003 EF-3 — PDF with mixed text + scanned pages

| Field | Value |
|-------|-------|
| **ID** | TC-210 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003 EF-3 |
| **Preconditions** | PDF with some pages text-based, some scanned |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with mixed PDF | Tool executes |
| 2 | Verify extracted text contains both direct text and OCR content | Combined output |
| 3 | Verify provenance reflects mixed methods | Multiple extraction refs |
| 4 | Verify all pages processed | Page count matches |

**Test Data:** `mixed-content.pdf` (2 text pages + 1 scanned)
**Postconditions:** Hybrid extraction works

---

### TC-211: UC-005 EF-3 — Shell metacharacters in argv

| Field | Value |
|-------|-------|
| **ID** | TC-211 |
| **Priority** | High |
| **Type** | Functional — Exception Flow / Security |
| **Requirement** | UC-005 EF-3, BR-G6 |
| **Preconditions** | File path or converter args containing shell metacharacters (`;`, `&`, `|`, `$`, backticks) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with malicious path/args | Tool executes |
| 2 | Verify `error.code === "INVALID_ARGV"` | Correct error code |
| 3 | Verify `buildArgVector` rejected metacharacters | Sandbox enforced |
| 4 | Verify no command injection possible | Security validated |

**Test Data:** Path with `; rm -rf /` or similar
**Postconditions:** Structured argv enforced; no shell injection

---

### TC-212: UC-005 EF-7 — Unsupported format

| Field | Value |
|-------|-------|
| **ID** | TC-212 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-005 EF-7, BR-G7, AC-G.7 |
| **Preconditions** | File with extension not in supported list (e.g., `.zip`, `.rar`, `.mp4`) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with unsupported file | Tool executes |
| 2 | Verify `error.code === "UNSUPPORTED_FORMAT"` | Correct error code |
| 3 | Verify error message includes extension | Clear message |
| 4 | Verify no empty KB entry created | Zero entries |

**Test Data:** `archive.zip`, `video.mp4`
**Postconditions:** Explicit unsupported error; no pollution

---

### TC-213: UC-003 — OCR_SERVICE_UNAVAILABLE error

| Field | Value |
|-------|-------|
| **ID** | TC-213 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, Error: OCR_SERVICE_UNAVAILABLE |
| **Preconditions** | LiteParse health check fails; VLM available |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify fallback to VLM works | VLM used |
| 3 | Verify `fallback_used === true` | Flag set |
| 4 | Verify warning in response about OCR unavailability | Message present |

**Test Data:** Scanned PDF with LiteParse down
**Postconditions:** Graceful degradation

---

### TC-214: UC-003 — VLM_UNAVAILABLE error

| Field | Value |
|-------|-------|
| **ID** | TC-214 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, Error: VLM_UNAVAILABLE |
| **Preconditions** | OCR succeeds; VLM provider not configured |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF (OCR sufficient) | Tool executes |
| 2 | Verify OCR result used | No VLM needed |
| 3 | Verify `extraction_method === "ocr-liteparse"` | OCR recorded |
| 4 | Verify no VLM error when not needed | Clean success |

**Test Data:** Scanned PDF with good OCR, no VLM
**Postconditions:** OCR-only path works without VLM

---

### TC-215: UC-003 — EXTRACTION_FAILED (both OCR and VLM fail)

| Field | Value |
|-------|-------|
| **ID** | TC-215 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, Error: EXTRACTION_FAILED |
| **Preconditions** | Both OCR and VLM fail (service down, timeout, error) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify `error.code === "EXTRACTION_FAILED"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries |

**Test Data:** Scanned PDF with both services failing
**Postconditions:** Explicit failure; no silent empty entry

---

### TC-216: UC-003 — OCR_TIMEOUT error

| Field | Value |
|-------|-------|
| **ID** | TC-216 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, Error: OCR_TIMEOUT |
| **Preconditions** | LiteParse responds but exceeds 30s timeout |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify `error.code === "OCR_TIMEOUT"` OR fallback to VLM | Timeout handled |
| 3 | If VLM available → VLM used; else → OCR_TIMEOUT error | Logic correct |

**Test Data:** Scanned PDF with slow OCR
**Postconditions:** Timeout enforced; fallback or error

---

### TC-217: UC-003 — VLM_TIMEOUT error

| Field | Value |
|-------|-------|
| **ID** | TC-217 |
| **Priority** | High |
| **Type** | Functional — Exception Flow |
| **Requirement** | UC-003, Error: VLM_TIMEOUT |
| **Preconditions** | OCR insufficient; VLM exceeds 60s timeout |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Tool executes |
| 2 | Verify `error.code === "VLM_TIMEOUT"` | Correct error code |
| 3 | Verify no KB entry created | Zero entries |

**Test Data:** Scanned PDF with VLM timeout
**Postconditions:** Explicit timeout error

---

## 4. Business Rule Validation

### TC-300: BR-G1 — Indexed content is extracted text, never raw bytes

| Field | Value |
|-------|-------|
| **ID** | TC-300 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-G1, AC-G.1, AC-G.8 |
| **Preconditions** | Binary files ingested (TC-001 through TC-006, TC-007, TC-008) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | For each binary format ingested, retrieve KB entry content | Content is text/markdown |
| 2 | Verify no binary data in vector store | Vectors from text only |
| 3 | Verify chunk content is textual | Chunks contain extracted text |

**Test Data:** All binary format test files
**Postconditions:** Text-first strategy enforced

---

### TC-301: BR-G2 — Draw.io descriptions contain node labels + edge relationships

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-G2, AC-G.2 |
| **Preconditions** | Real repo `.drawio` files ingested (TC-006) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Retrieve extracted text from drawio ingestion | Text contains node labels |
| 2 | Verify edge relationships in format "source → target" | Edges documented |
| 3 | Verify groups preserved when present | Groups in output |
| 4 | Test with 3+ real repo drawio files | Consistent across files |

**Test Data:** `business-flow.drawio`, `use-case.drawio`, other repo diagrams
**Postconditions:** Diagram knowledge preserved

---

### TC-302: BR-G3 — OCR first, VLM fallback only when insufficient

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-G3, AC-G.3 |
| **Preconditions** | Scanned PDFs with varying OCR quality |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest high-quality scan → verify `extraction_method === "ocr-liteparse"` | OCR used |
| 2 | Ingest low-quality scan → verify `extraction_method === "vlm-description"` | VLM fallback |
| 3 | Verify method recorded in provenance for each | Provenance accurate |
| 4 | Verify OCR confidence threshold enforced (default 0.6) | Threshold respected |

**Test Data:** `scanned.pdf` (good), `poor-scan.pdf` (bad)
**Postconditions:** Two-tier extraction working

---

### TC-303: BR-G4 — Provenance fields all non-null

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-G4, AC-G.4 |
| **Preconditions** | All multimodal ingestions (TC-001 through TC-011) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | For each ingestion, verify provenance object | All 7 core fields present |
| 2 | Verify `source` non-null | Path recorded |
| 3 | Verify `media_type` non-null enum | Type assigned |
| 4 | Verify `extraction_method` non-null enum | Method recorded |
| 5 | Verify `fetched_at` valid ISO 8601 | Timestamp valid |
| 6 | Verify `content_hash` valid SHA-256 | Hash format correct |
| 7 | Verify `actor` non-null | Identity recorded |

**Test Data:** All test ingestions
**Postconditions:** Complete provenance on every entry

---

### TC-304: BR-G5 — No binary bypasses quarantine

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule / Security |
| **Requirement** | BR-G5, AC-G.5 |
| **Preconditions** | Binary files ingested; quarantine service operational |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trace ingestion flow for each binary format | QuarantineService.quarantine() called |
| 2 | Verify TrustTierClassifier executed | Trust tier assigned |
| 3 | Verify GovernedMasker executed | Masking applied |
| 4 | Verify no code path skips quarantine for binary | Full coverage |

**Test Data:** All binary test files
**Postconditions:** Quarantine gate mandatory for all binary

---

### TC-305: BR-G6 — Structured argv, size limit, timeout enforced

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | High |
| **Type** | Business Rule / Security |
| **Requirement** | BR-G6, AC-G.6 |
| **Preconditions** | Converter invocations during ingestion |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `buildArgVector` used for all converter calls | No shell strings |
| 2 | Verify file size checked before conversion | Size limit enforced |
| 3 | Verify converter timeout configured (30s default) | Timeout enforced |
| 4 | Verify violations rejected with explicit reason | Clear errors |

**Test Data:** TC-201 (size), TC-211 (argv), TC-101 (timeout)
**Postconditions:** All guardrails active

---

### TC-306: BR-G7 — Explicit errors for unsupported/oversize/empty

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-G7, AC-G.7 |
| **Preconditions** | Error scenarios from TC-200 through TC-217 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify each error scenario returns specific error code | No generic errors |
| 2 | Verify error message is actionable | User can diagnose |
| 3 | Verify zero KB entries created for all error cases | No pollution |

**Test Data:** All error test cases
**Postconditions:** Fail-loudly enforced

---

### TC-307: BR-G8 — PII/credentials masked before embedding

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | High |
| **Type** | Business Rule / Security |
| **Requirement** | BR-G8, B-19, AC-G.5 |
| **Preconditions** | Files with known PII patterns (emails, phones, SSN, API keys) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest file with PII in extracted text | Tool executes |
| 2 | Retrieve stored chunks | PII masked (redacted/tokenized) |
| 3 | Verify vectors generated from masked text | No PII in embeddings |
| 4 | Verify MaskingRecord created | Audit of masking |

**Test Data:** `pii-doc.docx` (contains emails, phones, keys)
**Postconditions:** Masking pipeline works; B-19 enforced

---

### TC-308: BR-G9 — Idempotent re-ingest via content_hash

| Field | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | High |
| **Type** | Business Rule |
| **Requirement** | BR-G9, AC-G.4, AC-G.9 |
| **Preconditions** | File ingested; re-ingest same content |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest file → record entry_id and content_hash | Baseline |
| 2 | Re-ingest same file (unchanged) | Same entry_id returned |
| 3 | Verify content_hash matches | Idempotent |
| 4 | Verify no duplicate chunks | Chunk count stable |

**Test Data:** TC-009 scenario
**Postconditions:** Idempotency guaranteed

---

### TC-309: BR-G10 — Limitations documented

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | Medium |
| **Type** | Business Rule / Documentation |
| **Requirement** | BR-G10, Scope S5 |
| **Preconditions** | User-facing documentation (UG, README) exists |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify UG/documents mention text-first limitation | Documented |
| 2 | Verify OCR quality caveats mentioned | Documented |
| 3 | Verify complex PDF layout limitation noted | Documented |
| 4 | Verify image embedding not supported stated | Documented |

**Test Data:** Documentation files
**Postconditions:** Limitations transparent to users

---

## 5. Boundary & Negative Testing

### TC-400: File size at boundary — exactly 50 MB

| Field | Value |
|-------|-------|
| **ID** | TC-400 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | BR-G6, config maxFileSizeBytes |
| **Preconditions** | File exactly 52,428,800 bytes (50 MB) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with 50 MB file | Accepted (≤ limit) |
| 2 | Verify ingestion succeeds | No size error |

**Test Data:** `exact-50mb.pdf`
**Postconditions:** Boundary inclusive

---

### TC-401: File size at boundary — 50 MB + 1 byte

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | BR-G6, config maxFileSizeBytes |
| **Preconditions** | File 52,428,801 bytes (50 MB + 1) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with 50 MB + 1 byte file | Rejected |
| 2 | Verify `FILE_TOO_LARGE` error | Correct rejection |

**Test Data:** `over-50mb.pdf`
**Postconditions:** Boundary exclusive for over-limit

---

### TC-402: Empty file (0 bytes)

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | Medium |
| **Type** | Boundary / Negative |
| **Requirement** | BR-G7, AC-G.7 |
| **Preconditions** | Empty file at test fixtures |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with empty file | Rejected or empty extraction error |
| 2 | Verify explicit error (not silent) | No empty entry |

**Test Data:** `empty.pdf` (0 bytes)
**Postconditions:** Handled explicitly

---

### TC-403: Filename with special characters

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | BR-G6 (path safety) |
| **Preconditions** | File with special chars in name: `file with spaces & symbols!.pdf` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with special-char filename | Handled correctly |
| 2 | Verify path resolution works | No path safety error |
| 3 | Verify ingestion succeeds if format supported | Content processed |

**Test Data:** `weird filename (1).pdf`
**Postconditions:** Filename handling robust

---

### TC-404: Very long path (near OS limit)

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | BR-G6 (path safety) |
| **Preconditions** | File at deeply nested path (~250 chars) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with long path | Handled correctly |
| 2 | Verify path resolution within workspace | Safety check passes |

**Test Data:** Deeply nested test file
**Postconditions:** Long paths handled

---

### TC-405: Unicode filename and content

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | BR-G1 (text extraction) |
| **Preconditions** | File with Vietnamese/Unicode filename and content |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with Unicode file | Handled correctly |
| 2 | Verify extracted text preserves Unicode | No encoding loss |
| 3 | Verify search works with Unicode queries | Multilingual search |

**Test Data:** `tài_liệu_tiếng_việt.pdf` (Vietnamese content)
**Postconditions:** Unicode fully supported

---

### TC-406: Maximum pages in PDF (stress)

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | Medium |
| **Type** | Boundary / Performance |
| **Requirement** | AC-G.6 (timeout), AC-G.8 (chunking) |
| **Preconditions** | PDF with many pages (e.g., 500 pages) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with large PDF | Completes or times out explicitly |
| 2 | If completes: verify all pages processed | Page count matches |
| 3 | If times out: verify CONVERT_TIMEOUT error | Explicit timeout |

**Test Data:** `large-500pages.pdf`
**Postconditions:** Large files handled per guardrails

---

### TC-407: Corrupted PDF (invalid structure)

| Field | Value |
|-------|-------|
| **ID** | TC-407 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | BR-G7, AC-G.7 |
| **Preconditions** | Corrupted PDF file |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with corrupted PDF | Explicit error |
| 2 | Verify error code (CONVERT_FAILED or EMPTY_EXTRACTION) | Not silent |

**Test Data:** `corrupted.pdf`
**Postconditions:** Corrupted files rejected explicitly

---

### TC-408: Password-protected PDF

| Field | Value |
|-------|-------|
| **ID** | TC-408 |
| **Priority** | Medium |
| **Type** | Negative |
| **Requirement** | BR-G7, AC-G.7 |
| **Preconditions** | PDF with password protection |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with password-protected PDF | Explicit error |
| 2 | Verify converter fails with clear reason | Not silent empty |

**Test Data:** `protected.pdf` (password required)
**Postconditions:** Protected files handled

---

### TC-409: Drawio with maximum complexity (many nodes/edges)

| Field | Value |
|-------|-------|
| **ID** | TC-409 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | BR-G2, AC-G.2 |
| **Preconditions** | Complex `.drawio` with 500+ nodes, 1000+ edges |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with complex drawio | Completes or times out |
| 2 | Verify node/edge counts extracted | Counts accurate |
| 3 | Verify output text manageable | Not truncated silently |

**Test Data:** `complex-diagram.drawio`
**Postconditions:** Complex diagrams handled

---

### TC-410: Multiple embedded images in drawio

| Field | Value |
|-------|-------|
| **ID** | TC-410 |
| **Priority** | Medium |
| **Type** | Boundary |
| **Requirement** | UC-002 EF-1 |
| **Preconditions** | `.drawio` with 10+ embedded images |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with multi-image drawio | All images processed |
| 2 | Verify `has_embedded_images === true` | Flag set |
| 3 | Verify each image gets OCR/VLM description | 10+ descriptions |

**Test Data:** `diagram-many-images.drawio`
**Postconditions:** Multiple embeddings handled

---

### TC-411: Concurrent ingestions (race condition)

| Field | Value |
|-------|-------|
| **ID** | TC-411 |
| **Priority** | Medium |
| **Type** | Negative / Concurrency |
| **Requirement** | BR-G9 (idempotency) |
| **Preconditions** | Same file ingested concurrently from 2+ calls |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Trigger 5 concurrent `mem_ingest_file` for same file | All complete |
| 2 | Verify only 1 KB entry created | No duplicates |
| 3 | Verify all return same entry_id | Consistent |

**Test Data:** Same file, concurrent calls
**Postconditions:** Thread-safe idempotency

---

### TC-412: Config override — custom size limit

| Field | Value |
|-------|-------|
| **ID** | TC-412 |
| **Priority** | Medium |
| **Type** | Boundary / Config |
| **Requirement** | BR-G6, config maxFileSizeBytes |
| **Preconditions** | Config override: maxFileSizeBytes = 10 MB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest 15 MB file with 10 MB limit | FILE_TOO_LARGE |
| 2 | Ingest 5 MB file with 10 MB limit | Success |
| 3 | Verify config respected | Dynamic config works |

**Test Data:** Files at 5 MB, 15 MB
**Postconditions:** Configurable limits enforced

---

## 6. UI/UX Testing

*Not Applicable — This is a backend/tool-driven feature. No user-facing UI. MCP tool `mem_ingest_file` is the interface.*

---

## 7. Non-Functional Testing

### TC-600: Ingestion latency — single file < 5 seconds (text PDF)

| Field | Value |
|-------|-------|
| **ID** | TC-600 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §3.5.4 (convertTimeoutMs 30s), NFR implied |
| **Preconditions** | Text PDF ~1 MB; system idle |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure `mem_ingest_file` latency for text PDF | < 5 seconds |
| 2 | Verify no timeout | Completes fast |

**Test Data:** `sample-text.pdf`
**Acceptance Criteria:** Latency ≤ 5s for typical text PDF

---

### TC-601: Ingestion latency — scanned PDF with OCR < 30 seconds

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §3.5.4 (ocrTimeoutMs 30s) |
| **Preconditions** | Scanned PDF 3 pages; LiteParse responsive |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure `mem_ingest_file` latency for scanned PDF | < 30 seconds |
| 2 | Verify OCR completes within timeout | No timeout error |

**Test Data:** `scanned.pdf`
**Acceptance Criteria:** OCR ingestion ≤ 30s (within timeout)

---

### TC-602: Ingestion latency — VLM fallback < 60 seconds

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §3.5.4 (vlmTimeoutMs 60s) |
| **Preconditions** | Poor scan triggering VLM; VLM responsive |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure `mem_ingest_file` latency with VLM fallback | < 60 seconds |
| 2 | Verify VLM completes within timeout | No timeout error |

**Test Data:** `poor-scan.pdf`
**Acceptance Criteria:** VLM fallback ≤ 60s

---

### TC-603: Draw.io parsing latency < 10 seconds

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §3.5.4 (convertTimeoutMs applies) |
| **Preconditions** | Complex drawio (21 nodes, 25 edges) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Measure `mem_ingest_file` latency for drawio | < 10 seconds |
| 2 | Verify parsing completes | No timeout |

**Test Data:** `business-flow.drawio`
**Acceptance Criteria:** Drawio parsing ≤ 10s

---

### TC-604: Throughput — sequential ingestions

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | System capacity |
| **Preconditions** | 20 files queued for sequential ingestion |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest 20 files sequentially | All succeed |
| 2 | Measure total time | Reasonable throughput |
| 3 | Verify no resource exhaustion | Memory/CPU stable |

**Test Data:** Mixed format test files
**Acceptance Criteria:** Sequential processing stable

---

### TC-605: Memory usage during large file ingestion

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | Resource guardrails |
| **Preconditions** | 50 MB file ingestion |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Monitor memory during 50 MB ingestion | No excessive memory growth |
| 2 | Verify streaming/chunked processing | Not loading entire file in RAM |

**Test Data:** `exact-50mb.pdf`
**Acceptance Criteria:** Memory growth < 200 MB peak

---

### TC-606: Security — No shell injection via argv

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | BR-G6, AC-G.6 |
| **Preconditions** | Malicious input attempts |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Attempt command injection via file path/args | All rejected |
| 2 | Verify `buildArgVector` sanitizes | No shell execution |
| 3 | Verify no arbitrary command execution | Secure |

**Test Data:** TC-211 scenarios
**Acceptance Criteria:** Zero shell injection vectors

---

### TC-607: Security — Quarantine blocks malicious content

| Field | Value |
|-------|-------|
| **ID** | TC-607 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | BR-G5, AC-G.5 |
| **Preconditions** | Files with prompt injection, script tags, SQL injection patterns |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest files with various attack patterns | All quarantined |
| 2 | Verify QUARANTINE_REJECTED for malicious | Gate works |
| 3 | Verify audit log for each rejection | Auditable |

**Test Data:** `injection-*.pdf` (various payloads)
**Acceptance Criteria:** 100% malicious content blocked

---

### TC-608: Security — Masking prevents PII in vectors

| Field | Value |
|-------|-------|
| **ID** | TC-608 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | BR-G8, B-19 |
| **Preconditions** | Files with PII (emails, phones, credit cards, API keys) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest PII-containing files | Masking applied |
| 2 | Retrieve vector embeddings | No PII in vector space |
| 3 | Search for PII patterns in KB | Zero results |
| 4 | Verify MaskingRecord for each | Auditable |

**Test Data:** `pii-doc.docx`, `pii-scan.pdf`
**Acceptance Criteria:** Zero PII leakage to vectors/logs

---

## 8. Integration Testing

### TC-700: Full pipeline — binary → convert → quarantine → mask → chunk → embed → audit

| Field | Value |
|-------|-------|
| **ID** | TC-700 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | All UC, BR-G1 through BR-G9 |
| **Preconditions** | Full Wave 1 pipeline operational; test file ready |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with binary file | Full pipeline executes |
| 2 | Verify ConvertToolResolver invoked | Conversion step |
| 3 | Verify QuarantineService invoked | Security gate |
| 4 | Verify GovernedMasker invoked | Masking step |
| 5 | Verify ingest-file-pipeline chunk+embed | Indexing step |
| 6 | Verify GovernedAudit log entry | Audit step |
| 7 | Verify KB entry searchable | End-to-end success |

**Test Data:** `sample-text.pdf`
**Postconditions:** Full integration verified

---

### TC-701: Draw.io → parse → quarantine → mask → chunk → embed

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-002, BR-G2, BR-G5 |
| **Preconditions** | Draw.io tooling available; Wave 1 pipeline up |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with drawio file | Full pipeline executes |
| 2 | Verify DrawIOParser invoked | Parse step |
| 3 | Verify quarantine processes diagram text | Security gate |
| 4 | Verify masking applied to diagram text | Masking step |
| 5 | Verify chunks contain diagram descriptions | Indexing step |
| 6 | Verify diagram searchable | End-to-end |

**Test Data:** `business-flow.drawio`
**Postconditions:** Drawio integration verified

---

### TC-702: Scanned PDF → OCR → quarantine → mask → chunk → embed

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-003, BR-G3, BR-G5 |
| **Preconditions** | LiteParse running; Wave 1 pipeline up |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Full pipeline executes |
| 2 | Verify OcrVlmService → LiteParse called | OCR step |
| 3 | Verify quarantine processes OCR text | Security gate |
| 4 | Verify masking applied | Masking step |
| 5 | Verify chunks contain OCR text | Indexing step |
| 6 | Verify searchable | End-to-end |

**Test Data:** `scanned.pdf`
**Postconditions:** OCR integration verified

---

### TC-703: Scanned PDF → VLM fallback → quarantine → mask → chunk → embed

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-003 AF-1, BR-G3 |
| **Preconditions** | LiteParse down; VLM available; Wave 1 pipeline up |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Call `mem_ingest_file` with scanned PDF | Full pipeline executes |
| 2 | Verify OcrVlmService → VLM called | Fallback step |
| 3 | Verify quarantine processes VLM text | Security gate |
| 4 | Verify masking applied | Masking step |
| 5 | Verify chunks contain VLM description | Indexing step |
| 6 | Verify provenance shows VLM method | Provenance accurate |

**Test Data:** `poor-scan.pdf` with LiteParse down
**Postconditions:** VLM fallback integration verified

---

### TC-704: Provenance + idempotency integration with Wave 1 UNIQUE constraint

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | High |
| **Type** | Integration |
| **Requirement** | UC-004, BR-G9, Wave 1 AC1.4 |
| **Preconditions** | KB entry exists; Wave 1 vector store operational |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Re-ingest same file (unchanged) | Same entry_id returned |
| 2 | Verify UNIQUE(source, project_id) respected | No duplicate rows |
| 3 | Verify content_hash match | Idempotent |
| 4 | Verify audit log shows re-ingest | Traceability |

**Test Data:** Existing KB entry
**Postconditions:** Idempotency integrated with Wave 1

---

## 9. Regression Testing

### TC-800: Existing markdown/text ingestion still works

| Field | Value |
|-------|-------|
| **ID** | TC-800 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Wave 1 AC1.1, AC1.2 (unchanged path) |
| **Preconditions** | Existing markdown/text files in KB |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest markdown file via `mem_ingest_file` | Direct path (no conversion) |
| 2 | Ingest text file via `mem_ingest_file` | Direct path |
| 3 | Verify chunks/embeddings created | Wave 1 pipeline works |
| 4 | Verify search still works | No regression |

**Test Data:** Existing `.md`, `.txt` files
**Postconditions:** Backward compatibility confirmed

---

### TC-801: Wave 1 quarantine/masking/audit unchanged for text path

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | Wave 1 SA4E-463 (B-19, B-22) |
| **Preconditions** | Text file with PII content |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Ingest text file with PII | Masking applied |
| 2 | Verify MaskingRecord created | B-19 works |
| 3 | Verify AuditRecord created | B-22 works |
| 4 | Verify QuarantineRecord created | SA4E-463 works |

**Test Data:** `pii-text.txt`
**Postconditions:** Wave 1 security gates intact

---

### TC-802: FormatClassifier still classifies correctly

| Field | Value |
|-------|-------|
| **ID** | TC-802 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | FormatClassifier.ts behavior |
| **Preconditions** | Various file types |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Classify `.md` → markdown | Correct |
| 2 | Classify `.txt` → text | Correct |
| 3 | Classify `.pdf` → binary | Correct |
| 4 | Classify `.drawio` → binary (current) | Correct |
| 5 | Classify unknown `.xyz` → binary | Correct |

**Test Data:** File extension matrix
**Postconditions:** Classification unchanged

---

## 10. E2E-API Test Cases (Automated via vitest + fetch)

### E2E-API-01: Ingest text PDF via MCP tool — full flow

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-01 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-001, AC-G.1, AC-G.4, AC-G.8 |

**Scenario:** Call `mem_ingest_file` MCP tool with text PDF, verify complete response with provenance.

---

### E2E-API-02: Ingest PNG via MCP tool — full flow

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-02 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-002, AC-G.1, AC-G.4 |

**Scenario:** Call `mem_ingest_file` with PNG, verify image media type and extracted content.

---

### E2E-API-03: Ingest DOCX via MCP tool — full flow

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-03 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-003, AC-G.1 |

**Scenario:** Call `mem_ingest_file` with DOCX, verify office-doc media type.

---

### E2E-API-04: Ingest PPTX via MCP tool — full flow

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-04 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-004 |

**Scenario:** Call `mem_ingest_file` with PPTX, verify extraction.

---

### E2E-API-05: Ingest XLSX via MCP tool — full flow

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-05 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-005 |

**Scenario:** Call `mem_ingest_file` with XLSX, verify spreadsheet media type.

---

### E2E-API-06: Ingest drawio via MCP tool — node/edge extraction

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-06 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-006, AC-G.2, AC-G.4 |

**Scenario:** Call `mem_ingest_file` with real repo drawio, verify node labels + edges in extracted text.

---

### E2E-API-07: Ingest scanned PDF — OCR success

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-07 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-007, AC-G.3, AC-G.4 |

**Scenario:** Call `mem_ingest_file` with good scan, verify ocr-liteparse method and confidence.

---

### E2E-API-08: Ingest scanned PDF — VLM fallback

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-08 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-008, BR-G3 |

**Scenario:** Call `mem_ingest_file` with poor scan, verify vlm-description method and fallback_used=true.

---

### E2E-API-09: Idempotent re-ingest returns same entry

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-09 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-009, BR-G9, AC-G.9 |

**Scenario:** Ingest same file twice, verify same entry_id returned.

---

### E2E-API-10: Modified file creates new version

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-10 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-ingest.e2e.test.ts` |
| **Traces To** | TC-010, BR-G9 |

**Scenario:** Ingest, modify, re-ingest, verify new entry_id and version link.

---

### E2E-API-11: File too large rejected

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-11 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-guardrails.e2e.test.ts` |
| **Traces To** | TC-201, AC-G.6 |

**Scenario:** Ingest >50MB file, verify FILE_TOO_LARGE error.

---

### E2E-API-12: Path traversal rejected

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-12 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-guardrails.e2e.test.ts` |
| **Traces To** | TC-200, BR-G6 |

**Scenario:** Ingest with `../../../etc/passwd`, verify PATH_UNSAFE error.

---

### E2E-API-13: Unsupported format rejected

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-13 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-guardrails.e2e.test.ts` |
| **Traces To** | TC-212, AC-G.7 |

**Scenario:** Ingest `.zip` file, verify UNSUPPORTED_FORMAT error.

---

### E2E-API-14: Malicious content quarantined

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-14 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-security.e2e.test.ts` |
| **Traces To** | TC-203, AC-G.5 |

**Scenario:** Ingest file with prompt injection, verify QUARANTINE_REJECTED.

---

### E2E-API-15: PII masked before embedding

| Attribute | Value |
|-----------|-------|
| **ID** | E2E-API-15 |
| **Priority** | High |
| **Type** | Automated (vitest + fetch) |
| **File** | `tests/e2e/multimodal-security.e2e.test.ts` |
| **Traces To** | TC-307, BR-G8, B-19 |

**Scenario:** Ingest file with emails/phones, verify masked in stored chunks.

---

## 11. SIT Test Cases (Manual Exploratory)

### SIT-01: Complex real-world drawio with embedded images, custom shapes

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-01 |
| **Priority** | Medium |
| **Type** | Manual Exploratory |
| **Traces To** | UC-002 EF-1, EF-2 |

**Steps:**
1. Locate complex real drawio in repo (architecture diagrams with embedded logos, custom shapes)
2. Ingest via `mem_ingest_file`
3. Visually inspect extracted text for completeness
4. Verify embedded images get OCR descriptions
5. Verify custom shapes noted as unparseable but don't block
6. Search KB for diagram terms — verify findability

**Expected:** Reasonable extraction; no crashes; searchable

---

### SIT-02: Mixed-content PDF (text pages + scanned pages + tables)

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-02 |
| **Priority** | Medium |
| **Type** | Manual Exploratory |
| **Traces To** | UC-003 EF-3 |

**Steps:**
1. Create/obtain PDF with: page 1 = text, page 2 = scanned, page 3 = complex table
2. Ingest via `mem_ingest_file`
3. Verify all 3 pages represented in extracted text
4. Verify table structure preserved (from text page) or described (from scan)
5. Search for content from each page

**Expected:** Hybrid extraction works; all content findable

---

### SIT-03: VLM description quality assessment (human evaluation)

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-03 |
| **Priority** | Medium |
| **Type** | Manual Qualitative |
| **Traces To** | BR-G3, BR-G10 |

**Steps:**
1. Ingest 5+ poor-quality scans triggering VLM fallback
2. Read VLM descriptions
3. Rate: Accurate / Partially Accurate / Inaccurate
4. Document limitations for user-facing docs (BR-G10)

**Expected:** VLM descriptions usable for search; limitations documented

---

### SIT-04: Large batch ingestion (50+ files) — stability

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-04 |
| **Priority** | Medium |
| **Type** | Manual Load |
| **Traces To** | Performance, resource guardrails |

**Steps:**
1. Prepare 50 mixed-format files
2. Ingest sequentially via script
2. Monitor: memory, CPU, disk, errors
3. Verify all 50 entries in KB
4. Verify no resource exhaustion

**Expected:** Stable processing; all entries created

---

### SIT-05: Concurrent user simulation (multiple agents ingesting)

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-05 |
| **Priority** | Medium |
| **Type** | Manual Concurrency |
| **Traces To** | TC-411, idempotency |

**Steps:**
1. Simulate 5 agents calling `mem_ingest_file` concurrently
2. Mix of same files (idempotency) and different files
3. Verify no duplicates, no errors, no deadlocks
4. Verify all entries correct

**Expected:** Thread-safe; consistent results

---

### SIT-06: Configuration changes at runtime

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-06 |
| **Priority** | Low |
| **Type** | Manual Config |
| **Traces To** | TC-412, config parameters |

**Steps:**
1. Change `maxFileSizeBytes` to 10 MB via config
2. Ingest 15 MB file → verify rejection
3. Change `ocrTimeoutMs` to 10s
4. Ingest slow scan → verify timeout
5. Restore defaults

**Expected:** Config changes respected immediately

---

### SIT-07: Error message clarity for end users

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-07 |
| **Priority** | Medium |
| **Type** | Manual UX |
| **Traces To** | AC-G.6, AC-G.7 (explicit errors) |

**Steps:**
1. Trigger each error type (size, format, path, timeout, quarantine, masking)
2. Read error messages
3. Verify: actionable, specific, non-technical user can understand
4. Document any unclear messages for improvement

**Expected:** All errors clear and actionable

---

### SIT-08: Search quality — multimodal content findable

| Attribute | Value |
|-----------|-------|
| **ID** | SIT-08 |
| **Priority** | High |
| **Type** | Manual Search |
| **Traces To** | AC-G.1, AC-G.2, AC-G.3 (searchable) |

**Steps:**
1. Ingest one file of each format with known unique terms
2. Search KB for each unique term
3. Verify correct entry returned for each
4. Verify cross-format search works (term in diagram + term in PDF)
5. Verify provenance shown in search results

**Expected:** All multimodal content discoverable via search

---

## 12. Requirements Traceability Matrix (RTM)

| Requirement | Source | Test Cases | Coverage |
|-------------|--------|------------|----------|
| US-G1 (Diagram ingest) | BRD 2.2 | TC-006, TC-103-105, TC-301, E2E-API-06, SIT-01 | ✅ |
| US-G2 (OCR/VLM ingest) | BRD 2.2 | TC-007, TC-008, TC-011, TC-106, TC-107, TC-208-210, TC-302, E2E-API-07, E2E-API-08, SIT-02, SIT-03 | ✅ |
| US-G3 (Security gates) | BRD 2.2 | TC-203, TC-204, TC-211, TC-304, TC-305, TC-307, TC-606, TC-607, TC-608, E2E-API-14, E2E-API-15 | ✅ |
| US-G4 (Provenance) | BRD 2.2 | TC-001-011, TC-009, TC-010, TC-303, TC-308, E2E-API-01-10 | ✅ |
| US-G5 (Explicit errors) | BRD 2.2 | TC-100-102, TC-103-107, TC-200-217, TC-306, E2E-API-11, E2E-API-12, E2E-API-13, SIT-07 | ✅ |
| US-G6 (Real evidence) | BRD 2.2 | All E2E-API + SIT + evidence paths | ✅ |
| AC-G.1 (6 formats ingest) | BRD 4.1 | TC-001-006, E2E-API-01-06 | ✅ |
| AC-G.2 (Drawio node/edge) | BRD 4.1 | TC-006, TC-301, E2E-API-06, SIT-01 | ✅ |
| AC-G.3 (Scan OCR/VLM) | BRD 4.1 | TC-007, TC-008, TC-302, E2E-API-07, E2E-API-08, SIT-02, SIT-03 | ✅ |
| AC-G.4 (Provenance fields) | BRD 4.1 | TC-001-011, TC-303, TC-308, E2E-API-01-10 | ✅ |
| AC-G.5 (Quarantine gate) | BRD 4.1 | TC-203, TC-304, TC-607, E2E-API-14 | ✅ |
| AC-G.6 (Guardrails) | BRD 4.1 | TC-201, TC-211, TC-305, TC-400, TC-401, TC-412, TC-606, E2E-API-11, E2E-API-12 | ✅ |
| AC-G.7 (No empty entries) | BRD 4.1 | TC-100, TC-107, TC-200-217, TC-306, TC-402, TC-407, TC-408, E2E-API-13 | ✅ |
| AC-G.8 (Chunk from text) | BRD 4.1 | TC-001-012, TC-300, TC-700-703 | ✅ |
| AC-G.9 (Per-format tests) | BRD 4.1 | All TC + E2E-API + SIT per format | ✅ |
| BR-G1 (Text-first) | FSD 3.1.3 | TC-300, TC-700-703 | ✅ |
| BR-G2 (Drawio nodes/edges) | FSD 3.2.3 | TC-006, TC-301, E2E-API-06 | ✅ |
| BR-G3 (OCR→VLM) | FSD 3.3.3 | TC-007, TC-008, TC-302, E2E-API-07, E2E-API-08 | ✅ |
| BR-G4 (Provenance complete) | FSD 3.4.3 | TC-303, TC-308 | ✅ |
| BR-G5 (No quarantine bypass) | FSD 3.5.3 | TC-304, TC-700-703 | ✅ |
| BR-G6 (Guardrails enforced) | FSD 3.5.3 | TC-305, TC-400, TC-401, TC-412, TC-606 | ✅ |
| BR-G7 (Explicit errors) | FSD 3.5.3 | TC-306, all error TCs | ✅ |
| BR-G8 (PII masked) | FSD 3.1.3 | TC-307, TC-608, E2E-API-15 | ✅ |
| BR-G9 (Idempotent) | FSD 3.4.3 | TC-009, TC-010, TC-308, TC-411, TC-704, E2E-API-09, E2E-API-10 | ✅ |
| BR-G10 (Limitations doc) | FSD 3.3.3 | TC-309, SIT-03 | ✅ |
| Error: PATH_UNSAFE | FSD 3.1.6 | TC-200, E2E-API-12 | ✅ |
| Error: FILE_TOO_LARGE | FSD 3.1.6 | TC-201, TC-400, TC-401, TC-412, E2E-API-11 | ✅ |
| Error: UNSUPPORTED_FORMAT | FSD 3.1.6 | TC-102, TC-212, TC-403, E2E-API-13 | ✅ |
| Error: NO_CONVERTER_TOOL | FSD 3.1.6 | TC-202 | ✅ |
| Error: CONVERT_TIMEOUT | FSD 3.1.6 | TC-101, TC-208 | ✅ |
| Error: EMPTY_EXTRACTION | FSD 3.1.6 | TC-100, TC-107, TC-208, TC-402, TC-407 | ✅ |
| Error: QUARANTINE_REJECTED | FSD 3.1.6 | TC-203, TC-607, E2E-API-14 | ✅ |
| Error: MASKING_FAILED | FSD 3.1.6 | TC-204, TC-608 | ✅ |
| Error: INDEXING_FAILED | FSD 3.1.6 | TC-205 | ✅ |
| Error: NO_DRAWIO_TOOL | FSD 3.2.6 | TC-103 | ✅ |
| Error: DRAWIO_PARSE_FAILED | FSD 3.2.6 | TC-104, TC-407 | ✅ |
| Error: OCR_SERVICE_UNAVAILABLE | FSD 3.3.6 | TC-106, TC-213 | ✅ |
| Error: VLM_UNAVAILABLE | FSD 3.3.6 | TC-214 | ✅ |
| Error: EXTRACTION_FAILED | FSD 3.3.6 | TC-107, TC-215 | ✅ |
| Error: OCR_TIMEOUT | FSD 3.3.6 | TC-208, TC-216 | ✅ |
| Error: VLM_TIMEOUT | FSD 3.3.6 | TC-209, TC-217 | ✅ |
| Error: INVALID_ARGV | FSD 3.5.2 | TC-211, TC-606 | ✅ |

**Coverage Summary:**

| Category | Total | Covered | Coverage % |
|----------|-------|---------|------------|
| Use Cases | 5 | 5 | 100% |
| Business Rules | 10 | 10 | 100% |
| Acceptance Criteria | 9 | 9 | 100% |
| Error Codes | 19 | 19 | 100% |
| **Overall** | **43** | **43** | **100%** |

---

## 13. Appendix

### Test Data Setup Scripts

```sql
-- Pre-seed test KB entries for idempotency testing
INSERT INTO kb_entries (id, project_id, source, content, content_hash, chunk_count, vector_dim, created_at)
VALUES 
  ('test-entry-001', 'test-project', 'test/fixtures/multimodal/sample-text.pdf', 
   'Sample PDF content for testing', 'sha256:abc123...', 3, 384, NOW()),
  ('test-entry-002', 'test-project', 'test/fixtures/multimodal/scanned.pdf',
   'OCR extracted text from scanned document', 'sha256:def456...', 2, 384, NOW());

-- Pre-seed quarantine records
INSERT INTO quarantine_records (id, kb_entry_id, trust_tier, status, checks, decided_at, decided_by)
VALUES 
  ('quarantine-001', 'test-entry-001', 'TRUSTED', 'PASSED', '{}', NOW(), 'test-agent'),
  ('quarantine-002', 'test-entry-002', 'TRUSTED', 'PASSED', '{}', NOW(), 'test-agent');

-- Pre-seed masking records
INSERT INTO masking_records (id, kb_entry_id, pii_masks, credential_masks, masked_at, fail_closed)
VALUES 
  ('masking-001', 'test-entry-001', '[]', '[]', NOW(), true),
  ('masking-002', 'test-entry-002', '[]', '[]', NOW(), true);
```

```bash
# Test fixture preparation script
#!/bin/bash
# prepare-test-fixtures.sh

FIXTURE_DIR="test/fixtures/multimodal"
mkdir -p "$FIXTURE_DIR"

# Copy real repo drawio files
cp documents/SA4E-473/diagrams/*.drawio "$FIXTURE_DIR/"

# Create test files (placeholder - actual files to be provided by QA)
# touch "$FIXTURE_DIR/sample-text.pdf"
# touch "$FIXTURE_DIR/scanned.pdf"
# touch "$FIXTURE_DIR/poor-scan.pdf"
# touch "$FIXTURE_DIR/diagram.png"
# touch "$FIXTURE_DIR/report.docx"
# touch "$FIXTURE_DIR/slides.pptx"
# touch "$FIXTURE_DIR/data.xlsx"
# touch "$FIXTURE_DIR/text-image.png"

echo "Test fixtures directory ready at $FIXTURE_DIR"
echo "Manual step: Place real test files in this directory"
```

### Environment Configuration

```json
// test-config.json - Test environment overrides
{
  "maxFileSizeBytes": 52428800,
  "convertTimeoutMs": 30000,
  "ocrTimeoutMs": 30000,
  "vlmTimeoutMs": 60000,
  "minOcrChars": 50,
  "minOcrConfidence": 0.6,
  "quarantineEnabled": true,
  "maskingFailClosed": true,
  "liteparseUrl": "http://localhost:8001",
  "vlmProvider": "mock",
  "drawioTool": "mock"
}
```

### Evidence Paths (per AC-G.9, DoD)

| AC | Evidence Path |
|----|---------------|
| AC-G.1 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/ingest-format-matrix.report.json` |
| AC-G.2 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/drawio-description.sample.md` |
| AC-G.3 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/pdf-scan-extraction.sample.md` |
| AC-G.4 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/provenance-entries.report.json` |
| AC-G.5 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/quarantine-gate.report.json` |
| AC-G.6 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/guardrails.report.json` |
| AC-G.7 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/error-handling.report.json` |
| AC-G.8 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/chunk-wiring.report.json` |
| AC-G.9 | `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/test-suite.report.json` |

---

*End of STC v1.0 — SA4E-473*

## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `ingest/__tests__/multimodal-ingest.it.test.ts` | UT/IT | Passed |
| `multimodal-real-ocr.it.test.ts` | UT/IT | Passed |
| `drawio-describer.unit.test.ts` | UT/IT | Passed |
| `ocr-vlm-extractor.unit.test.ts` | UT/IT | Passed |
| `multimodal-e2e-fake-llm.test.ts` | UT/IT | Passed |
| `multimodal-guardrails.it.test.ts` | UT/IT | Passed |
| `multimodal-web.parity.test.ts (PG)` | UT/IT/PG parity | Passed |
| `admin.config-kbrag-b3.test.ts` | UT/IT | Passed |

