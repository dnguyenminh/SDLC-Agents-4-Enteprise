# Business Requirements Document (BRD)
## SDLC-Agents-4-Enterprise — SA4E-473: Multimodal KB Ingest — OCR/VLM descriptions for .drawio / PNG / scanned PDF + provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-473` (Story, id `14361`) |
| Title | [P2] Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance |
| Parent Epic | `SA4E-459` — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **5** (with `SA4E-472` + `SA4E-474`; D44: 1 wave = 1 document set) |
| Priority | Medium |
| Jira Status | To Do — assignee: none; reporter/creator: Duc Nguyen Minh; 0 comments, 0 attachments, 0 issue links, 0 subtasks (verified 2026-12-22) |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review |
| Structure | D44 single-ticket BRD per SM brief: §1 Executive Summary → §6 Risks & Mitigations (+ appendices) |
| Authoritative sources | Jira `SA4E-473` verbatim; code evidence re-verified on the current branch (2026-12-22); Wave 1 dossier (`documents/SA4E-460/`); `documents/KB-RAG-PIPELINE/STATUS.json` (Wave 5 registry) |
| Release constraints | Version remains `1.56.0`; production `sa4e_db` zero-write on vector/KB data until final User deploy approval; UAT-only writes |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | Create the BRD, business rules, objectives and AC traceability from Jira + verified code evidence |
| Peer Reviewer | SM / Release Owner – Scrum Master | Confirm wave scope, entry conditions, D44 dossier placement and sign-off |
| Business reviewer | Product Owner / Security reviewer | Confirm multimodal coverage and security gates meet business risk needs |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate from Jira `SA4E-473` (verbatim scope/AC/DoD), re-verified code evidence, Wave 1 dossier and the Wave 5 registry; D44 six-section structure per SM brief |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

## 1. Executive Summary

### 1.1 Purpose

SA4E-473 extends the code-intel Knowledge Base (KB) beyond markdown/text so that knowledge locked in **non-text artefacts** — draw.io diagrams (`.drawio`), images (`.png`) and scanned PDFs — becomes ingestible, embeddable, searchable and citable. It is the **Multimodal RAG** story of Epic `SA4E-459` (item 7 of the epic's 7-RAG-type assessment: currently 🔴 not present in the KB, while the code side is at Hybrid + Graph + Agentic level).

### 1.2 Problem Statement

- KB ingest (`mem_ingest_file`) effectively indexes only markdown/text content. `.drawio` diagrams, PNG images and scanned PDFs under `documents/**` are invisible to search.
- Architecture knowledge encoded in diagrams (node labels, edge relationships), content of scanned documents and information inside images cannot be retrieved — KB answers miss it, and agents either lack relevant knowledge or guess.
- The conversion infrastructure **already exists** (ConvertToolResolver for binary → markdown; LiteParse OCR service) but is **not connected to the KB ingest path**. This ticket is a *connect, do not rewrite* effort.

### 1.3 Verified Current State (code evidence re-verified on the current branch, 2026-12-22)

| # | Component | State | Evidence (verified) |
|---|-----------|-------|---------------------|
| 1 | `ConvertToolResolver` | EXISTS — classifies convert queries per extension: image OCR (png/jpg/jpeg/gif/bmp/webp/svg), xlsx, docx, pptx, pdf → markdown; 30 s default timeout; typed failure reasons (`no-tool`, `convert-failed`, `empty-result`, `schema-error`, `timeout`); structured args (`uri`/`path`/`filePath`) | `backend/src/modules/memory/ingest/ConvertToolResolver.ts:19,27-52,55-65,79-83` |
| 2 | `FormatClassifier` | EXISTS — `.md/.markdown` → markdown; `.txt/.csv/.json/.xml/.yaml/.yml/.log` + `text/*` mime → text; everything else → binary (→ ConvertToolResolver). Note: `.drawio` currently falls into `binary` with no dedicated converter yet | `backend/src/modules/memory/ingest/FormatClassifier.ts:15-30` |
| 3 | LiteParse OCR | EXISTS — FastAPI service (`LiteParseService`, OCR language mapping) used by the presentation pipeline; **not wired to the KB** | `backend/servers/fastapi/services/liteparse_service.py`; `backend/servers/fastapi/services/documents_loader.py` (DocumentsLoader + LiteParseService) |
| 4 | File-ingest pipeline | **REFACTORED by Wave 1 (SA4E-460)** — `crud-ingest-file.ts` is now a thin handler delegating to `ingest-file-pipeline.ts`: path resolve → read (with resolver) → insert → enrich (tag task + masked vector task, fail-closed) → finish (graph node, edges, governed audit B-22, chunk wiring via `ingestProjectFileChunks`) | `backend/src/modules/memory/dispatchers/crud-ingest-file.ts:16-28`; `ingest-file-pipeline.ts:50-63,94-121` |
| 5 | Path safety | EXISTS — `isPathSafe` / `isWithinRoot` / `resolveWithinWorkspace` + allowlisted roots | `backend/src/shared/path-safety.ts` |
| 6 | Sandbox / structured argv | EXISTS — `buildArgVector` rejects shell metacharacters (`SHELL_METACHARS_FORBIDDEN`) | `backend/src/engine/security/sandbox.ts:101-112` |
| 7 | Masking | EXISTS and **wired by Wave 1 (B-19 CLOSED)** — `PiiDetector`, `CredentialDetector`, `DetectorStrategy`; masked vector task is fail-closed | `backend/src/modules/memory/masking/detectors/`; `createMaskedVectorTask` (`ingest-entry-support.ts`) |
| 8 | Quarantine / trust | EXISTS from Wave 1 — `QuarantineService`, `TrustTierClassifier`, `GovernedMasker` (SA4E-463; B-19 / AC4.4 closed) | Wave 1 dossier `documents/SA4E-460/` (RUN-LOG B-19 CLOSED) |
| 9 | Chunk + embed pipeline | EXISTS from Wave 1 — per-chunk embedding, 384-dim ONNX model, chunk metadata; wired into file ingest via `ingestProjectFileChunks` | `ingest-file-pipeline.ts:116-119`; `chunk-ingest-wiring.ts` |
| 10 | Missing | No drawio→text conversion; no VLM description path; no URL/web ingest (owned by `SA4E-478`); no image embedding (CLIP/ColPali — deliberately out of scope) | Jira SA4E-473 "Chưa có" list; story `SA4E-478` (AC1.8 web ingest) |

> **Evidence drift note:** the Jira ticket's line references (e.g. `crud-ingest-file.ts:39-56`) predate the Wave 1 refactoring. All component claims were re-verified against the current branch; the table above supersedes the ticket's line numbers.

### 1.4 Strategic Decisions

| # | Decision | Rationale |
|---|----------|-----------|
| D1 | **Text-first**: OCR / VLM / drawio-XML→text produce textual descriptions that are chunked and embedded as text. No image embedding (CLIP/ColPali). | Local-first NFR; the existing 384-dim text model; image vectors would require a second vector space and reindex rules. Limitation documented (scope item S5). |
| D2 | **Connect, do not rewrite**: reuse ConvertToolResolver, LiteParse and the Wave 1 chunk/embed + quarantine/mask/audit machinery. | Project rule "no fragmented solutions" (IMPLEMENTATION_PLAN §2.2 reuse list); Wave 1 is functionally complete (SM-verified). |
| D3 | **Security gates inherited**: every multimodal artefact passes Wave 1 quarantine/sanitize (SA4E-463) + B-19 masking + B-22 audit. Binary files are untrusted content (AC-G.5). | Prevents prompt injection / data poisoning via OCR text or drawio XML labels. |
| D4 | **Provenance mandatory**: source, media type, extraction method, fetched_at and content_hash on every multimodal entry (AC-G.4). | Citation accuracy, auditability, idempotent re-ingest. |
| D5 | **Fail loudly**: unsupported type / oversize / empty extraction → explicit error; never a silent empty entry (AC-G.6, AC-G.7). | Avoids KB pollution and ambiguous "no knowledge found" outcomes. |

### 1.5 Wave Context and Entry Conditions

- **Wave 5** = `SA4E-472` (Self-RAG gate) + `SA4E-473` (this ticket) + `SA4E-474` (self-learning loop). Registry: `documents/KB-RAG-PIPELINE/STATUS.json` (wave 5, dependsOn `SA4E-460` + `SA4E-463`).
- **D44**: one document set per wave. This BRD is the `SA4E-473` portion, created at `documents/SA4E-473/` per SM instruction; final Wave 5 dossier consolidation follows the SM decision.
- **Entry conditions (hard gates):**
  1. `SA4E-460` (chunking + per-chunk embedding) — **functionally COMPLETE** (Wave 1, SM-verified PASS; Jira still In Progress pending close-out). Extracted text must be chunked by that pipeline, not raw bytes (AC-G.8).
  2. `SA4E-463` (quarantine + sanitize + masking + audit) — **functionally COMPLETE** (Wave 1; B-19, B-22 CLOSED). Binary paths must not bypass it (AC-G.5).
  3. SM confirms the Jira close-out of `SA4E-460`/`SA4E-463` before Wave 5 implementation starts (status hygiene, not a functional blocker).

### 1.6 High-Level Business Flow

![Business Flow](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

Flow in one line: request → path/size validation → format classification → conversion (ConvertToolResolver / drawio→text / LiteParse OCR / VLM fallback) → extracted text + provenance → Wave 1 quarantine/sanitize → B-19 masking → Wave 1 chunk + embed + index → KB entry + provenance + audit → searchable multimodal knowledge. Markdown/text keeps the unchanged direct path.

---

## 2. Business Objectives

### 2.1 Objectives (quantified)

| # | Objective | Quantified target | Source |
|---|-----------|-------------------|--------|
| O1 | All supported binary formats ingest into text-extracted entries | 6/6 formats (.pdf text + .pdf scan, .png, .docx, .pptx, .xlsx, .drawio) pass `mem_ingest_file` with non-empty extracted content | AC-G.1 |
| O2 | Diagram knowledge becomes searchable | 100 % of `.drawio` descriptions contain node labels + edge relationships; proven on real repo `.drawio` files | AC-G.2 |
| O3 | Scanned PDFs yield content | 100 % of real scanned-PDF test cases produce non-empty OCR/VLM text | AC-G.3 |
| O4 | Complete provenance | 100 % of multimodal entries carry source + media type + extraction method + fetched_at + content_hash | AC-G.4 |
| O5 | No security bypass | 0 binary ingest paths bypassing Wave 1 quarantine/sanitize; 0 raw secrets in vectors/logs (B-19) | AC-G.5 |
| O6 | Resource guardrails enforced | 100 % of oversize/timeout cases rejected with an explicit reason; 0 shell-string invocations | AC-G.6 |
| O7 | No silent failures | 0 empty entries created for unsupported content; 100 % of unsupported inputs return explicit errors | AC-G.7 |
| O8 | Text is the unit of indexing | 100 % of chunks/embeddings derive from extracted text, never raw bytes | AC-G.8 |
| O9 | Real evidence | Unit + integration test per format with real-run evidence under `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/` | AC-G.9; DoD |

### 2.2 User Stories

| # | User story | Priority | Source / AC |
|---|------------|----------|-------------|
| US-G1 | As a knowledge worker, I want diagram files (.drawio) ingested with node/edge descriptions so that architecture knowledge encoded in diagrams becomes discoverable. | MUST HAVE | Scope S2; AC-G.2 |
| US-G2 | As an agent, I want scanned PDFs and images OCR/VLM-described and ingested so that knowledge locked in non-text artefacts becomes retrievable. | MUST HAVE | Scope S1, S3; AC-G.1, AC-G.3 |
| US-G3 | As a security officer, I want every multimodal ingestion to pass quarantine/sanitize with masking and attributable audit so that untrusted binaries cannot poison the KB or leak secrets. | MUST HAVE | Scope S6; AC-G.5, AC-G.6 |
| US-G4 | As a KB maintainer, I want provenance (source, media type, method, fetched_at, hash) on every multimodal entry so that citations are traceable and re-ingests are idempotent/auditable. | MUST HAVE | Scope S4; AC-G.4 |
| US-G5 | As an operator, I want clear errors on unsupported/oversize/empty-extraction cases so that failures are diagnosable and the KB never holds empty entries. | MUST HAVE | Scope S7; AC-G.6, AC-G.7 |
| US-G6 | As a QA/release reviewer, I want real-run tests per format with evidence so that Wave 5 can close without mock-only claims. | MUST HAVE | AC-G.8, AC-G.9; DoD |

### 2.3 Use Case View

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

Actors: Knowledge Worker / Agent (UC1, UC2, UC3, UC8); OCR / VLM Conversion Service (UC3, UC4); Security Reviewer / Auditor (UC5, UC6, UC7). Every ingest use case «includes» quarantine (UC5) and provenance recording (UC6); the VLM fallback (UC4) «extends» OCR (UC3).

---

## 3. Scope & Constraints

### 3.1 In Scope (Jira `SA4E-473` verbatim scope, 7 items)

| # | Scope item (from ticket) | Business meaning |
|---|--------------------------|------------------|
| S1 | Nối đường binary ingest hiện có vào KB: file .pdf / .png / .docx / .pptx / .xlsx đi qua ConvertToolResolver rồi vào pipeline chunk + embed của SA4E-460 | Wire the existing resolver into the Wave 1 pipeline; no new converter |
| S2 | Hỗ trợ .drawio: chuyển XML sang text mô tả (tên node, cạnh, nhóm) để embed — dùng draw.io tooling có sẵn, không tự parse XML từ đầu nếu đã có | Diagram text extraction preserving node labels + edge relationships (+ groups when present) |
| S3 | PDF scan (ảnh trong PDF): dùng OCR / LiteParse; fallback VLM tạo mô tả khi OCR không đủ thông tin | Two-tier extraction: OCR first, VLM description as fallback |
| S4 | Provenance bắt buộc cho mỗi mục đa phương thức: nguồn gốc, loại media, kết quả OCR / VLM, thời điểm trích xuất, hash — để citation trỏ đúng và để audit | Provenance contract (see 3.6) |
| S5 | Ưu tiên _mô tả văn bản_ (text) thay vì image embedding; ghi rõ giới hạn trong tài liệu | Text-first decision D1; limitation note required in documentation |
| S6 | Guardrail: file nhị phân là nội dung không tin cậy → phải qua đường quarantine / sanitize của SA4E-463; giới hạn kích thước file; timeout cho convert tool; structured argv (không shell string) | Security gates + resource limits |
| S7 | Tiêu chí nhận diện loại nội dung không hỗ trợ → trả lỗi rõ ràng, không ingest rỗng | Fail-loudly decision D5 |

### 3.2 Out of Scope (Jira verbatim + project decisions)

| # | Out of scope | Note |
|---|--------------|------|
| X1 | Image embedding / CLIP / ColPali | Text-first solution (D1); documented as a limitation. Reconsidering requires an epic-level decision + reindex rules |
| X2 | Ingest URL / web | Owned by dedicated story `SA4E-478` (AC1.8 deferral, Wave 1 BRD §1.2.2) — never folded into this ticket |
| X3 | Đọc PDF có bảng phức tạp đến mức cần layout model chuyên dụng | Explicit Jira exclusion |
| X4 | New user-facing UI | Backend/tool-driven; any UI introduced requires separate UI spec + real-screenshot evidence |
| X5 | Rewrite of Wave 0'/Wave 1 primitives (EmbeddingService, KbVectorStore, fuseRankedList/RRFMerger, BudgetAllocator, TokenBudgetManager, IsolationLayer, path-safety, sandbox, masking detectors) | Reuse or compatible extension only |
| X6 | Write to production `sa4e_db` vector/KB data; version bump/tag/merge/push/VSIX | Release constraint — version stays `1.56.0` |

### 3.3 Business Rules

| Rule ID | Business rule | Source |
|---------|---------------|--------|
| BR-G1 | Every file accepted by `mem_ingest_file` produces a KB entry whose indexed content is extracted text (markdown or description), never raw binary bytes. | AC-G.1, AC-G.8 |
| BR-G2 | `.drawio` descriptions contain node labels and edge relationships; groups are preserved when present. | Scope S2; AC-G.2 |
| BR-G3 | Scanned-PDF extraction attempts OCR (LiteParse) first; VLM description is used only when OCR output is insufficient/empty; the method used is recorded. | Scope S3; AC-G.3 |
| BR-G4 | Every multimodal entry carries: source (path), media type, extraction method, fetched_at (extraction timestamp), content_hash — all non-null. | Scope S4; AC-G.4 |
| BR-G5 | No binary file reaches the index without passing Wave 1 quarantine/sanitize (SA4E-463); there is no bypass path. | Scope S6; AC-G.5 |
| BR-G6 | Convert-tool invocations use structured argv via the sandbox (no shell strings); file-size limit and convert timeout are enforced; violations are rejected with an explicit reason. | Scope S6; AC-G.6 |
| BR-G7 | Unsupported type, oversize file or empty extraction → explicit error; 0 entries created. | Scope S7; AC-G.7 |
| BR-G8 | PII/credentials in extracted text are masked before embedding (B-19) and before context return. | Wave 1 B-19; AC-G.5 (inherited) |
| BR-G9 | Re-ingest of the same source is idempotent (content_hash-based), consistent with Wave 1 UNIQUE(source, project_id) behaviour. | Wave 1 AC1.4; AC-G.4 |
| BR-G10 | Extraction limitations (OCR quality, text-first vs image embedding, complex-layout PDFs) are documented in user-facing documentation. | Scope S5 |

### 3.4 Constraints

| # | Constraint | Detail |
|---|------------|--------|
| K1 | Reuse over rewrite | ConvertToolResolver + LiteParse + Wave 1 pipeline; no duplicated primitives (IMPLEMENTATION_PLAN §2.2) |
| K2 | Text-first | No image vectors; limitations documented (BR-G10) |
| K3 | Security inheritance | Wave 1 gates are non-negotiable: quarantine (AC4.4), B-19 mask-before-embed, B-22 actor audit, path-safety + allowlisted roots, structured argv, size/timeout limits |
| K4 | Code standards | ≤200 lines/file, ≤20 SLOC/function, SOLID, separate models (AGENTS.md) |
| K5 | Real evidence | Evidence under `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/`; `npm run build` + `npm run test:unit` + `npm run lint:lines` green (DoD) |
| K6 | D44 dossier | Wave 5 = 472 + 473 + 474 share one document set; traceability matrix AC → test → evidence (see 4.2) |
| K7 | Release safety | Version `1.56.0` unchanged; prod `sa4e_db` zero-write on vector/KB; migrate/test/verify on `sa4e_db_uat` only; explicit-pathspec commits; forbidden docker volume commands |
| K8 | Local-first | Embedding stays ONNX local (384-dim multilingual MiniLM); VLM/OCR usage must never make KB embedding depend on remote LLM health (Wave 1 AC1.5 principle) |

### 3.5 Dependencies and Entry Conditions

| Dependency | Type | Ticket | Status (2026-12-22) | Why it blocks |
|------------|------|--------|---------------------|---------------|
| Chunk + per-chunk embedding | System (Wave 1) | `SA4E-460` | Jira In Progress; **functionally COMPLETE** (Wave 1 SM-verified PASS; close-out pending) | AC-G.8 requires extracted text to be chunked + embedded by this pipeline |
| Quarantine + sanitize + masking + audit | System (Wave 1) | `SA4E-463` | Jira In Progress; **functionally COMPLETE** (B-19, B-22 CLOSED) | AC-G.5 requires binary paths to pass these controls |
| Wave 1 pipeline refactor | Integration note | `SA4E-460` | Shipped: `crud-ingest-file.ts` → `ingest-file-pipeline.ts` | SA4E-473 must wire conversion into the new pipeline structure (path resolve + readFileContent + chunk wiring), not the pre-refactor layout |
| Web-ingest owner | Scope hygiene | `SA4E-478` | To Do (created by SM) | X2 boundary — URL ingest must not creep into this ticket |

### 3.6 Data Contract — Multimodal Provenance (business level)

> Physical schema (columns/tables) is the SA's TDD decision. This contract fixes the required information.

| Field | Required | Description | Example |
|-------|----------|-------------|---------|
| source | Yes | Original file path (or canonical source id) | `documents/SA4E-473/diagrams/business-flow.drawio` |
| media_type | Yes | Content class: `diagram` / `image` / `pdf-text` / `pdf-scan` / `office-doc` / `spreadsheet` | `diagram` |
| extraction_method | Yes | `convert-tool` / `drawio-parse` / `ocr-liteparse` / `vlm-description` / `direct` | `ocr-liteparse` |
| extraction_result_ref | Yes (when OCR/VLM used) | Pointer/summary of the OCR/VLM output (masked) | description length + hash |
| fetched_at | Yes | Extraction timestamp (ISO 8601) | `2026-12-22T14:00:00+07:00` |
| content_hash | Yes | Hash of the extracted text (integrity + idempotency) | sha256:… |
| actor | Yes (B-22) | Ingest actor (user or system identity, non-null) | session id / user id |
| project / scope | Yes | Tenant isolation context | `PROJECT` scope + projectId |

---

## 4. Acceptance Criteria (AC)

### 4.1 Verbatim AC — Jira `SA4E-473`

| AC | Verbatim acceptance criterion (Jira, verbatim) | Business interpretation | Status |
|----|------------------------------------------------|-------------------------|--------|
| AC-G.1 | `mem_ingest_file` nhận .pdf (text và scan), .png, .docx, .pptx, .xlsx, .drawio và tạo entry có nội dung văn bản trích xuất. | All six formats produce entries with extracted text content (not raw bytes) through the existing tooling. | OPEN |
| AC-G.2 | .drawio sinh mô tả chứa nhãn node + quan hệ cạnh; test với file .drawio thật trong repo. | Diagram descriptions contain node labels + edge relationships; proven on real repo `.drawio` files. | OPEN |
| AC-G.3 | PDF scan tạo text qua OCR hoặc VLM; test với PDF scan thật, kết quả phải có nội dung trích xuất (không rỗng). | Scanned PDFs produce non-empty OCR/VLM text; proven on a real scanned PDF. | OPEN |
| AC-G.4 | Mỗi entry đa phương thức có provenance: nguồn, loại media, phương pháp trích xuất, fetched_at, content_hash. | Every multimodal entry carries the full provenance contract (3.6). | OPEN |
| AC-G.5 | File nhị phân đi qua quarantine / sanitize của SA4E-463; không có đường ingest bypass. | No binary bypasses the Wave 1 security gates. | OPEN — gate |
| AC-G.6 | Giới hạn kích thước file + timeout convert tool + structured argv; file quá giới hạn bị từ chối kèm lý do. | Size limits, convert timeout and structured argv enforced; oversize rejected with a reason. | OPEN — gate |
| AC-G.7 | File không hỗ trợ trả lỗi rõ ràng, không tạo entry rỗng. | Unsupported content → explicit error; 0 empty entries. | OPEN |
| AC-G.8 | Chunk + embed của SA4E-460 áp dụng cho nội dung trích xuất, không phải cho bytes thô. | Chunking/embedding operate on extracted text via the Wave 1 pipeline. | OPEN |
| AC-G.9 | Unit + integration test cho từng định dạng, bằng chứng chạy thật với file thật trong repo. | Per-format unit + integration tests with real-run evidence on real repo files. | OPEN |

### 4.2 Traceability Matrix (D44: AC → test → evidence)

> Reserved test IDs and evidence paths are placeholders for QA to finalise in the Wave 5 STP/STC; they guarantee every AC has an owner before implementation.

| AC | Scope item | Reserved test ID | Reserved evidence path | Status |
|----|-----------|------------------|------------------------|--------|
| AC-G.1 | S1 | `T-ACG.1-pdf-text`, `T-ACG.1-png`, `T-ACG.1-docx`, `T-ACG.1-pptx`, `T-ACG.1-xlsx` | `evidence/phase-2-multimodal/ingest-format-matrix.report.json` | OPEN |
| AC-G.2 | S2 | `T-ACG.2-drawio-repo-files` | `evidence/phase-2-multimodal/drawio-description.sample.md` | OPEN |
| AC-G.3 | S3 | `T-ACG.3-pdf-scan-ocr`, `T-ACG.3-pdf-scan-vlm-fallback` | `evidence/phase-2-multimodal/pdf-scan-extraction.sample.md` | OPEN |
| AC-G.4 | S4 | `T-ACG.4-provenance-fields` | `evidence/phase-2-multimodal/provenance-entries.report.json` | OPEN |
| AC-G.5 | S6 | `T-ACG.5-quarantine-gate`, `T-ACG.5-no-bypass-paths` | `evidence/phase-2-multimodal/quarantine-gate.report.json` | OPEN — gate |
| AC-G.6 | S6 | `T-ACG.6-size-limit`, `T-ACG.6-convert-timeout`, `T-ACG.6-structured-argv` | `evidence/phase-2-multimodal/guardrails.report.json` | OPEN — gate |
| AC-G.7 | S7 | `T-ACG.7-unsupported-format`, `T-ACG.7-no-empty-entry` | `evidence/phase-2-multimodal/error-handling.report.json` | OPEN |
| AC-G.8 | S1 | `T-ACG.8-chunk-from-text` | `evidence/phase-2-multimodal/chunk-wiring.report.json` | OPEN |
| AC-G.9 | S1–S7 | `T-ACG.9-suite-<format>` (per format) | `evidence/phase-2-multimodal/test-suite.report.json` | OPEN |

### 4.3 Definition of Done (Jira verbatim)

1. AC-G.1 đến AC-G.9 pass.
2. Bằng chứng lưu `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/`.
3. `npm run build` + `npm run test:unit` + `npm run lint:lines` xanh.
4. KB sync: `mem_ingest_file` + `mem_ingest`.

Additionally (project DoD, D44): the Wave 5 document set (BRD/FSD/TDD/STP/STC/TEST-REPORT/SECURITY-REVIEW/SECURITY-ASSESSMENT/DPG/RLN/STATUS.json/RUN-LOG.md) is complete, and SM performs the Jira close-out.

---

## 5. Stakeholders

| Role | Name / Team | Responsibility | Source |
|------|-------------|----------------|--------|
| Reporter / Creator | Duc Nguyen Minh (dnguyenminh@gmail.com) | Ticket author; requirements owner; approver | Jira `SA4E-473` reporter + creator (verified 2026-12-22) |
| Assignee | — (unassigned) | Implementation owner once Wave 5 opens | Jira assignee = null |
| Watcher | 1 watcher (project team) | Visibility | Jira watchCount = 1 |
| Scrum Master (SM) | SDLC orchestration | Wave 5 opening decision, Jira transitions, D44 dossier consolidation, brief dispatch | Project process (D44) |
| BA Agent | Business Analyst | This BRD; requirements traceability | This document |
| TA / SA Agent | Technical / Solution Architect | FSD enrichment; TDD (schema + converter wiring design) | SDLC pipeline |
| DEV Agent | Developer | Implementation: connect converters, drawio→text, OCR/VLM fallback, guardrails | SDLC pipeline |
| QA Agent | Quality Engineer | STP/STC + per-format tests + real-run evidence | SDLC pipeline |
| Security Agent | Security reviewer | Verify AC-G.5 / AC-G.6 gates (quarantine, argv, masking) | Wave 1 precedent (SECURITY-REVIEW per wave) |
| DevOps Agent | DevOps | DPG/RLN for the Wave 5 release; UAT-only discipline | Wave 0'/1 precedent |
| End users (KB consumers) | Agents + knowledge workers | Beneficiaries: diagrams/scans/images become searchable | Epic `SA4E-459` objective |

> Note: Jira carries no explicit stakeholder fields beyond reporter/creator/watchers; team roles above follow the project D44 pipeline. No additional stakeholders were identified from the ticket.

---

## 6. Risks & Mitigations

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation | Owner |
|---|------|--------|------------|------------|-------|
| R1 | OCR/VLM description quality insufficient → low-quality entries degrade retrieval | Medium | Medium | OCR-first + VLM fallback only when insufficient (BR-G3); provenance records the method so quality is auditable; AC-G.3 requires real non-empty evidence; limitations documented (BR-G10) | SA + QA |
| R2 | Untrusted binary content carries prompt injection / poisoned instructions via OCR text or drawio XML labels | High | Medium | Wave 1 quarantine/sanitize gate mandatory (AC-G.5, BR-G5); B-19 masking; retrieved content remains data (Wave 1 AC4.1 inheritance) | Security + DEV |
| R3 | Dependency delay: Wave 1 Jira close-out pending (460/463 In Progress) | Low | Medium | Functionally complete + SM-verified; SM confirms close-out before implementation starts (entry condition 3); contract fixed in this BRD | SM |
| R4 | Convert-tool timeout/failure (30 s default) leaves ingest hanging or silent | Medium | Medium | Typed failure reasons already exist (`timeout`, `convert-failed`, `empty-result`, `no-tool`, `schema-error`); AC-G.6 requires explicit timeout + rejection reason; no silent empty entry (AC-G.7) | DEV |
| R5 | Duplicate/empty entries from re-ingest or failed extraction | Medium | Low | content_hash idempotency (BR-G9, Wave 1 UNIQUE(source, project_id)); AC-G.7 forbids empty entries | DEV + QA |
| R6 | `.drawio` diversity (custom shapes, embedded images, multi-page) exceeds text-extraction fidelity | Medium | Medium | Use existing draw.io tooling (scope S2); test on real repo files (AC-G.2); document limitations; embedded-image description falls back to the OCR/VLM path | DEV + SA |
| R7 | Secrets/PII leak through OCR text into vectors/logs/cache | High | Low | B-19 mask-before-embed is wired and fail-closed (Wave 1 CLOSED); post-mask surface scan per Wave 1 test pattern | Security + QA |
| R8 | Scope creep: image embedding / web ingest folded into this ticket | Medium | Medium | Explicit out-of-scope X1/X2; web ingest owned by `SA4E-478`; change control requires an SM-approved scope amendment | SM |
| R9 | Wave 1 pipeline drift: wiring built against the pre-refactor `crud-ingest-file.ts` layout | Medium | Low | §1.3 evidence re-verified on the current branch; SA must design against `ingest-file-pipeline.ts` structure | SA + DEV |

### 6.2 Assumptions

1. Wave 1 (`SA4E-460` + `SA4E-463`) remains functionally complete and its controls stay in place until Wave 5 delivery.
2. The existing convert tools (markdown-exporter family, discoverable via `find_tools`) remain available for binary → markdown conversion.
3. The LiteParse FastAPI service remains available for OCR; VLM availability follows the existing LLM provider configuration (VLM is fallback only — KB embedding never depends on it, K8).
4. Test fixtures: real `.drawio` files exist in the repo (e.g. under `documents/**/diagrams/`); at least one real scanned PDF is available as a test fixture — if none exists, QA/SM must provide one (open item recorded for STP).
5. No new UI is required; the feature is backend/tool-driven (`mem_ingest_file`).

---

## Appendix A — Glossary

| Term | Definition |
|------|------------|
| OCR | Optical Character Recognition — text extraction from images/scanned pages |
| VLM | Vision-Language Model — generates textual descriptions of images (fallback path) |
| LiteParse | Existing FastAPI parsing/OCR service (`backend/servers/fastapi/services/liteparse_service.py`) used by the presentation pipeline |
| ConvertToolResolver | Existing resolver converting binary files to markdown via dynamic tools (`backend/src/modules/memory/ingest/ConvertToolResolver.ts`) |
| FormatClassifier | Existing classifier: markdown / text / binary (`backend/src/modules/memory/ingest/FormatClassifier.ts`) |
| Provenance | Required metadata on every multimodal entry: source, media type, extraction method, fetched_at, content_hash |
| Text-first | Strategy of describing media as text and embedding text (no image vectors) |
| Quarantine | Wave 1 (SA4E-463) gate: new untrusted content is held out of the index until checks pass |
| B-19 / B-22 | Wave 1 security conditions: mask PII/credentials before embed; actor-attributed audit |
| D44 | User decision (2026-12-18): 1 wave = 1 complete SDLC document set |
| Wave 5 | `SA4E-472` + `SA4E-473` + `SA4E-474` (epic `SA4E-459` roadmap) |

## Appendix B — Reference Documents

| Document | Location |
|----------|----------|
| Jira ticket (authoritative source) | `SA4E-473` (id 14361); epic `SA4E-459` (id 14347) |
| Epic BRD | `documents/SA4E-459/BRD.md` (wave map, 7-RAG-type assessment, D44) |
| Wave 1 dossier (dependencies) | `documents/SA4E-460/` (BRD, FSD, TDD, TEST-REPORT, SECURITY-*, RUN-LOG) |
| Wave registry | `documents/KB-RAG-PIPELINE/STATUS.json` (Wave 5 entries: 472/473/474 + dependsOn) |
| Wave 5 peer stories | `SA4E-472` (Self-RAG gate), `SA4E-474` (self-learning loop) — To Do |
| Web-ingest owner story | `SA4E-478` (AC1.8 deferral) |
| Reuse list | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §2.2 |
| Verified code evidence | §1.3 table (file:line, re-verified 2026-12-22) |

---

*End of BRD v1.0 — SA4E-473. Next: SM review → (Wave 5 opens) TA FSD → SA TDD.*


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **9/9 PASS** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: kbRag.multimodalMaxBytes 20000000, multimodalConvertTimeoutMs 30000, multimodalOcrMinChars 20, multimodalVlmEnabled (bật); trạng thái kbRagStatus.ocrProviderStatus.
- Thay đổi: Wave B3 (805738e1). Wave D: parity PG chạy lần đầu (17d28922).
- Việc production (không tự thực hiện): Cài tesseract (+pdftoppm) hoặc cấu hình LLM đọc ảnh trên production nếu cần ảnh/PDF scan; nếu không, trạng thái là not_configured và ảnh bị từ chối rõ ràng.
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

