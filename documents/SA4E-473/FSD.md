# Functional Specification Document (FSD)
## SDLC-Agents-4-Enterprise — SA4E-473: [P2] Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-473` (Story, id `14361`) |
| Title | [P2] Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance |
| Parent Epic | `SA4E-459` — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **5** (with `SA4E-472` + `SA4E-474`; D44: 1 wave = 1 document set) |
| Author | BA Agent (draft), TA Agent (technical enrichment) |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review |
| Related BRD | `documents/SA4E-473/BRD.md` |
| Structure | D44 single-ticket FSD per SM brief: 11 sections per `documents/templates/FSD-TEMPLATE.md` |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document from BRD + Jira verbatim AC/DoD, re-verified code evidence |
| 1.1 | 2026-12-22 | TA Agent | Technical enrichment: API contracts, data model, integration specs, pseudocode, NFR quantification, error codes, draw.io diagrams |

---

## 1. Introduction

### 1.1 Purpose

This Functional Specification Document (FSD) defines the functional requirements for **SA4E-473: Multimodal KB Ingest**, which extends the code-intel Knowledge Base (KB) beyond markdown/text so that knowledge locked in non-text artefacts — draw.io diagrams (`.drawio`), images (`.png`), scanned PDFs, and Office documents (`.docx`, `.pptx`, `.xlsx`) — becomes ingestible, embeddable, searchable, and citable.

This is the **Multimodal RAG** story of Epic `SA4E-459` (item 7 of the epic's 7-RAG-type assessment: currently 🔴 not present in the KB, while the code side is at Hybrid + Graph + Agentic level).

### 1.2 Scope

**In Scope (from BRD §3.1, Jira verbatim):**

| # | Scope Item | Business Meaning |
|---|------------|------------------|
| S1 | Wire existing binary ingest (`.pdf` text+scan, `.png`, `.docx`, `.pptx`, `.xlsx`) through `ConvertToolResolver` into Wave 1 chunk+embed pipeline (`SA4E-460`) | Connect existing resolver to Wave 1 pipeline; no new converter |
| S2 | `.drawio` support: convert XML to text descriptions (node labels, edges, groups) using existing draw.io tooling | Diagram text extraction preserving node labels + edge relationships (+ groups) |
| S3 | Scanned PDF: OCR via LiteParse first; VLM description as fallback when OCR insufficient | Two-tier extraction: OCR first, VLM fallback |
| S4 | Mandatory provenance per multimodal entry: source, media type, extraction method, fetched_at, content_hash | Provenance contract (see §4.2) |
| S5 | Text-first strategy: describe media as text, embed text (no image vectors); document limitations | Text-first decision D1; limitation note required |
| S6 | Guardrails: binary = untrusted → must pass Wave 1 quarantine/sanitize (`SA4E-463`); file size limits; convert timeout; structured argv (no shell strings) | Security gates + resource limits |
| S7 | Unsupported content → explicit error, never empty entry | Fail-loudly decision D5 |

**Out of Scope (from BRD §3.2):**

| # | Out of Scope | Note |
|---|--------------|------|
| X1 | Image embedding / CLIP / ColPali | Text-first solution (D1); documented limitation. Reconsideration requires epic-level decision + reindex rules |
| X2 | URL / web ingest | Owned by `SA4E-478` (AC1.8 deferral, Wave 1 BRD §1.2.2) — never folded into this ticket |
| X3 | Complex-layout PDFs requiring specialized layout models | Explicit Jira exclusion |
| X4 | New user-facing UI | Backend/tool-driven; any UI requires separate UI spec + real-screenshot evidence |
| X5 | Rewrite of Wave 0'/Wave 1 primitives | Reuse or compatible extension only (EmbeddingService, KbVectorStore, fuseRankedList/RRFMerger, BudgetAllocator, TokenBudgetManager, IsolationLayer, path-safety, sandbox, masking detectors) |
| X6 | Production `sa4e_db` writes, version bump/tag/merge/push/VSIX | Release constraint — version stays `1.56.0` |

### 1.3 Definitions & Acronyms

| Term | Definition |
|------|------------|
| OCR | Optical Character Recognition — text extraction from images/scanned pages |
| VLM | Vision-Language Model — generates textual descriptions of images (fallback path) |
| LiteParse | Existing FastAPI parsing/OCR service (`backend/servers/fastapi/services/liteparse_service.py`) used by the presentation pipeline |
| ConvertToolResolver | Existing resolver converting binary files to markdown via dynamic tools (`backend/src/modules/memory/ingest/ConvertToolResolver.ts`) |
| FormatClassifier | Existing classifier: markdown / text / binary (`backend/src/modules/memory/ingest/FormatClassifier.ts`) |
| Provenance | Required metadata on every multimodal entry: source, media type, extraction method, fetched_at, content_hash |
| Text-first | Strategy of describing media as text and embedding text (no image vectors) |
| Quarantine | Wave 1 (`SA4E-463`) gate: new untrusted content is held out of the index until checks pass |
| B-19 / B-22 | Wave 1 security conditions: mask PII/credentials before embed; actor-attributed audit |
| D44 | User decision (2026-12-18): 1 wave = 1 complete SDLC document set |
| Wave 5 | `SA4E-472` + `SA4E-473` + `SA4E-474` (epic `SA4E-459` roadmap) |
| MCP | Model Context Protocol — tool discovery/execution framework |
| RRF | Reciprocal Rank Fusion — hybrid retrieval merging algorithm |

### 1.4 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-473/BRD.md` |
| Jira Ticket (authoritative) | `SA4E-473` (id 14361); epic `SA4E-459` (id 14347) |
| Epic BRD | `documents/SA4E-459/BRD.md` (wave map, 7-RAG-type assessment, D44) |
| Wave 1 Dossier | `documents/SA4E-460/` (BRD, FSD, TDD, TEST-REPORT, SECURITY-*, RUN-LOG) |
| Wave Registry | `documents/KB-RAG-PIPELINE/STATUS.json` (Wave 5 entries: 472/473/474 + dependsOn) |
| Implementation Plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §2.2 (reuse list) |
| Verified Code Evidence | BRD §1.3 table (file:line, re-verified 2026-12-22) |
| FSD Template | `documents/templates/FSD-TEMPLATE.md` |

---

## 2. System Overview

### 2.1 System Context Diagram

```xml
<mxfile>
  <diagram name="System Context - Multimodal KB Ingest">
    <mxGraphModel dx="1256" dy="784" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- External Actors -->
        <mxCell id="actor_user" value="Knowledge Worker / Agent" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=14;" vertex="1" parent="1">
          <mxGeometry x="50" y="100" width="180" height="60" as="geometry" />
        </mxCell>
        <mxCell id="actor_agent" value="AI Agent (SDLC Pipeline)" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#1565C0;fontSize=14;" vertex="1" parent="1">
          <mxGeometry x="50" y="200" width="180" height="60" as="geometry" />
        </mxCell>
        <mxCell id="actor_security" value="Security Reviewer / Auditor" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=14;" vertex="1" parent="1">
          <mxGeometry x="50" y="300" width="180" height="60" as="geometry" />
        </mxCell>
        <!-- Core System -->
        <mxCell id="system" value="SA4E-473 Multimodal KB Ingest" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#0D47A1;fontSize=16;fontStyle=1;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="80" width="600" height="500" as="geometry" />
        </mxCell>
        <!-- Internal Components -->
        <mxCell id="ingest_api" value="mem_ingest_file Tool" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=12;rounded=1;" vertex="1" parent="system">
          <mxGeometry x="320" y="120" width="200" height="80" as="geometry" />
        </mxCell>
        <mxCell id="format_classifier" value="FormatClassifier" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=12;rounded=1;" vertex="1" parent="system">
          <mxGeometry x="320" y="230" width="200" height="80" as="geometry" />
        </mxCell>
        <mxCell id="converter_resolver" value="ConvertToolResolver" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=12;rounded=1;" vertex="1" parent="system">
          <mxGeometry x="560" y="120" width="200" height="80" as="geometry" />
        </mxCell>
        <mxCell id="drawio_parser" value="DrawIO Parser (XML → Text)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=12;rounded=1;" vertex="1" parent="system">
<unk>inhoGeometry x="560" y="230" width="200" height="80" as="geometry" />
        </mxCell>
        <mxCell id="ocr_vlm" value="OCR / VLM Service (LiteParse + VLM Fallback)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=12;rounded=1;" vertex="1" parent="system">
          <mxGeometry x="800" y="120" width="200" height="190" as="geometry" />
        </mxCell>
        <mxCell id="quarantine" value="Wave 1 Quarantine / Sanitize (SA4E-463)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=12;rounded=1;" vertex="1" parent="system">
          <mxGeometry x="320" y="340" width="250" height="100" as="geometry" />
        </mxCell>
        <mxCell id="masking" value="B-19 Masking (PII/Credential Detectors)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=12;rounded=1;" vertex="1" parent="system">
          <mxGeometry x="600" y="340" width="250" height="100" as="geometry" />
        </mxCell>
        <mxCell id="chunk_embed" value="Wave 1 Chunk + Embed Pipeline (SA4E-460)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C8E6C9;strokeColor=#1B5E20;fontSize=12;rounded=1;" vertex="1" parent="system">
          <mxGeometry x="320" y="470" width="530" height="80" as="geometry" />
        </mxCell>
        <!-- External Systems -->
        <mxCell id="liteparse" value="LiteParse FastAPI Service" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=12;rounded=1;dashed=1;" vertex="1" parent="1">
          <mxGeometry x="1050" y="120" width="200" height="80" as="geometry" />
        </mxCell>
        <mxCell id="drawio_tooling" value="Draw.io CLI / Tooling" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=12;rounded=1;dashed=1;" vertex="1" parent="1">
          <mxGeometry x="1050" y="230" width="200" height="80" as="geometry" />
        </mxCell>
        <mxCell id="vector_store" value="KB Vector Store (ONNX 384-dim)" style="shape=cylinder;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="950" y="340" width="200" height="210" as="geometry" />
        </mxCell>
        <mxCell id="audit" value="B-22 Governed Audit" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=12;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="1050" y="470" width="200" height="80" as="geometry" />
        </mxCell>
        <!-- Data Files -->
        <mxCell id="files" value="Files: .drawio, .png, .pdf, .docx, .pptx, .xlsx" style="shape=document;whiteSpace=wrap;html=1;fillColor=#ECEFF1;strokeColor=#455A64;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="1050" y="580" width="200" height="80" as="geometry" />
        </mxCell>
        <!-- Connections -->
        <mxCell id="edge1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="actor_user" target="ingest_api">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="actor_agent" target="ingest_api">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;dashed=1;" edge="1" parent="1" source="actor_security" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=1;endArrow=block;" edge="1" parent="1" source="ingest_api" target="format_classifier">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=1;endArrow=block;" edge="1" parent="1" source="format_classifier" target="converter_resolver">
          <mxGeometry relative="1" as="geometry">
            <mxPoint x="520" y="270" as="sourcePoint" />
            <mxPoint x="560" y="160" as="targetPoint" />
          </mxGeometry>
        </mxCell>
        <mxCell id="edge6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=1;endArrow=block;" edge="1" parent="1" source="format_classifier" target="drawio_parser">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=1;endArrow=block;" edge="1" parent="1" source="format_classifier" target="ocr_vlm">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="converter_resolver" target="liteparse">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="drawio_parser" target="drawio_tooling">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="ocr_vlm" target="liteparse">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="converter_resolver" target="quarantine">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge12" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="drawio_parser" target="quarantine">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge13" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="ocr_vlm" target="quarantine">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge14" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="quarantine" target="masking">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge15" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1B5E20;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="masking" target="chunk_embed">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge16" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#283593;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="chunk_embed" target="vector_store">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge17" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="chunk_embed" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="edge18" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="files" target="ingest_api">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 2.2 System Architecture

The Multimodal KB Ingest system extends the existing `mem_ingest_file` tool to support binary formats by inserting a **conversion layer** between format classification and the Wave 1 ingestion pipeline.

**Architecture Layers:**

| Layer | Component | Responsibility | Reused From |
|-------|-----------|----------------|-------------|
| **Entry Point** | `mem_ingest_file` tool | MCP tool interface, path resolution, validation | Wave 1 (`crud-ingest-file.ts`) |
| **Classification** | `FormatClassifier` | Classifies input as markdown/text/binary; routes binary to converters | Existing (`FormatClassifier.ts:15-30`) |
| **Conversion** | `ConvertToolResolver` | Converts `.pdf` (text), `.png`, `.docx`, `.pptx`, `.xlsx` → markdown | Existing (`ConvertToolResolver.ts:19,27-52,55-65,79-83`) |
| **Conversion (NEW)** | `DrawIOParser` | Parses `.drawio` XML → structured text (node labels, edges, groups) | **New** — uses draw.io CLI/tooling |
| **Conversion (NEW)** | `OcrVlmService` | Orchestrates OCR (LiteParse) → VLM fallback for scanned PDFs/images | **New** — wraps LiteParse + VLM |
| **Security Gate** | Quarantine/Sanitize | Wave 1 gate: holds untrusted binary content until checks pass | `SA4E-463` (`QuarantineService`, `TrustTierClassifier`, `GovernedMasker`) |
| **Masking** | B-19 Masking | PII/Credential detection + masking before embedding (fail-closed) | Wave 1 (`PiiDetector`, `CredentialDetector`, `DetectorStrategy`) |
| **Indexing** | Chunk + Embed | Per-chunk embedding, 384-dim ONNX, chunk metadata, graph wiring | `SA4E-460` (`ingest-file-pipeline.ts`, `chunk-ingest-wiring.ts`) |
| **Audit** | B-22 Governed Audit | Actor-attributed audit trail on every ingest | `SA4E-463` |

**Data Flow:**
1. `mem_ingest_file(path)` invoked → path safety validation (`isPathSafe`, `resolveWithinWorkspace`)
2. `FormatClassifier.classify(path)` → returns `markdown` | `text` | `binary`
3. If `markdown`/`text`: direct read → Wave 1 pipeline (unchanged path)
4. If `binary`: route to appropriate converter:
   - `.pdf`, `.png`, `.docx`, `.pptx`, `.xlsx` → `ConvertToolResolver.resolve()` → markdown
   - `.drawio` → `DrawIOParser.parse()` → structured text description
   - Scanned `.pdf` / `.png` → `OcrVlmService.extract()` → OCR first, VLM fallback
5. Extracted text + provenance metadata → `QuarantineService.quarantine()`
6. `GovernedMasker.mask()` → masked text (B-19 fail-closed)
7. `ingest-file-pipeline` → chunk → embed (384-dim ONNX) → vector store + graph edges
8. `GovernedAudit.log()` → actor, action, result, content_hash
9. Return KB entry with provenance

---

## 3. Functional Requirements

### 3.1 Feature: Binary File Ingestion via ConvertToolResolver

**Source:** BRD US-G1, US-G2; Scope S1; AC-G.1, AC-G.8

#### 3.1.1 Description

Enable `mem_ingest_file` to accept binary Office/image files (`.pdf` text, `.png`, `.docx`, `.pptx`, `.xlsx`) by routing them through the existing `ConvertToolResolver`, which uses dynamic tool discovery (`find_tools` + `execute_dynamic_tool`) to invoke the appropriate converter (markdown-exporter family). The extracted markdown text then flows through the existing Wave 1 chunk+embed pipeline unchanged.

#### 3.1.2 Use Case

**Use Case ID:** UC-001
**Actor:** Knowledge Worker / AI Agent
**Preconditions:**
- File exists at workspace-relative path
- File size ≤ configured limit (default 50 MB)
- File extension is in supported binary list: `.pdf`, `.png`, `.docx`, `.pptx`, `.xlsx`
- Wave 1 pipeline (`SA4E-460`, `SA4E-463`) is operational

**Postconditions:**
- KB entry created with extracted text content (not raw bytes)
- Provenance metadata recorded (source, media_type, extraction_method, fetched_at, content_hash)
- Entry is searchable via `mem_search`

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User/Agent | | Calls `mem_ingest_file({ file_path: "documents/report.pdf" })` |
| 2 | | System | Validates path safety (`isPathSafe`, `resolveWithinWorkspace`) |
| 3 | | System | Checks file size against limit (config: `maxFileSizeBytes`) |
| 4 | | System | `FormatClassifier.classify(path)` → returns `binary` |
| 5 | | System | `ConvertToolResolver.resolve(path)` → discovers converter via `find_tools("convert pdf to markdown")`, executes via `execute_dynamic_tool` |
| 6 | | System | Converter returns markdown text + metadata (pages, charset) |
| 7 | | System | Constructs extracted text + provenance: media_type="pdf-text"/"image"/"office-doc", extraction_method="convert-tool" |
| 8 | | System | Passes to `QuarantineService.quarantine(extractedText, provenance)` |
| 9 | | System | `GovernedMasker.mask()` → masked text (B-19) |
| 10 | | System | `ingest-file-pipeline` → chunk → embed → vector store + graph |
| 11 | | System | `GovernedAudit.log(actor, "ingest", result, content_hash)` |
| 12 | | System | Returns KB entry ID + provenance to caller |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Converter returns empty result | Return error `EMPTY_EXTRACTION` with reason; no KB entry created (AC-G.7) |
| AF-2 | Converter timeout (30s default) | Return error `CONVERT_TIMEOUT` with reason; no KB entry (AC-G.6) |
| AF-3 | Unsupported mime/type within binary | Return error `UNSUPPORTED_FORMAT`; no KB entry (AC-G.7) |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Path safety violation | Return error `PATH_UNSAFE`; audit log entry |
| EF-2 | File size exceeds limit | Return error `FILE_TOO_LARGE` with limit; no KB entry (AC-G.6) |
| EF-3 | Converter tool not found | Return error `NO_CONVERTER_TOOL`; no KB entry |
| EF-4 | Quarantine rejects (malicious content) | Return error `QUARANTINE_REJECTED`; audit log; no KB entry (AC-G.5) |
| EF-5 | Masking fail-closed triggered | Return error `MASKING_FAILED`; no KB entry (B-19) |
| EF-6 | Embedding/Vector store failure | Return error `INDEXING_FAILED`; audit log; no KB entry |

#### 3.1.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-G1 | Every file accepted by `mem_ingest_file` produces a KB entry whose indexed content is extracted text, never raw binary bytes | AC-G.1, AC-G.8 |
| BR-G3 | Scanned-PDF extraction attempts OCR (LiteParse) first; VLM description used only when OCR output insufficient/empty; method recorded | Scope S3; AC-G.3 |
| BR-G4 | Every multimodal entry carries: source, media_type, extraction_method, fetched_at, content_hash — all non-null | Scope S4; AC-G.4 |
| BR-G5 | No binary file reaches index without passing Wave 1 quarantine/sanitize; no bypass path | Scope S6; AC-G.5 |
| BR-G6 | Convert-tool invocations use structured argv via sandbox (no shell strings); file-size limit and convert timeout enforced; violations rejected with explicit reason | Scope S6; AC-G.6 |
| BR-G7 | Unsupported type, oversize file or empty extraction → explicit error; 0 entries created | Scope S7; AC-G.7 |
| BR-G8 | PII/credentials in extracted text masked before embedding (B-19) and before context return | Wave 1 B-19; AC-G.5 |
| BR-G9 | Re-ingest of same source is idempotent (content_hash-based), consistent with Wave 1 UNIQUE(source, project_id) | Wave 1 AC1.4; AC-G.4 |

#### 3.1.4 Data Specifications

**Input Data:**

| Field | Type | Required | Validation | Description |
|-------|------|----------|------------|-------------|
| file_path | string | Yes | Must be workspace-relative; `isPathSafe` = true; `resolveWithinWorkspace` succeeds | Path to binary file |
| project_id | string | No (defaults to current) | Valid project scope | Tenant isolation context |
| actor | string | No (derived from session) | Non-null when provided | Ingest actor identity |

**Output Data (KB Entry + Provenance):**

| Field | Type | Description |
|-------|------|-------------|
| entry_id | string | Unique KB entry identifier |
| source | string | Original file path |
| media_type | enum | `pdf-text` | `image` | `office-doc` | `spreadsheet` |
| extraction_method | enum | `convert-tool` |
| extracted_text | string | Markdown text from converter (masked) |
| fetched_at | ISO 8601 datetime | Extraction timestamp |
| content_hash | string | SHA-256 of extracted_text (for idempotency) |
| chunk_count | integer | Number of chunks created |
| vector_dim | integer | 384 (ONNX multilingual MiniLM) |

#### 3.1.5 UI Specifications

**Not Applicable** — This is a backend/tool-driven feature. No user-facing UI. MCP tool `mem_ingest_file` is the interface.

#### 3.1.6 API Contract (Functional View)

> **Note:** Technical details (headers, rate limits, request body JSON schema, retry policies) are specified in the TDD §3.

**Tool:** `mem_ingest_file` (MCP tool)

**Purpose:** Ingest a file (markdown, text, or binary) into the KB with full provenance and security gates.

**Input Parameters:**

| Parameter | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| file_path | string | Yes | BR-G6 (path safety), BR-G7 (size limit) | Workspace-relative path to file |
| project_id | string | No | BR-G9 (tenant isolation) | Project scope for multi-tenancy |
| tags | string[] | No | — | Optional tags for categorization |

**Output Data:**

| Field | Type | Description |
|-------|------|-------------|
| success | boolean | True if ingestion succeeded |
| entry_id | string | KB entry identifier (on success) |
| provenance | object | Full provenance metadata (see Output Data above) |
| error | object | Error details (on failure): code, message, reason |

**Business Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| PATH_UNSAFE | "File path is outside allowed workspace roots" | `isPathSafe` or `resolveWithinWorkspace` fails |
| FILE_TOO_LARGE | "File size {size} bytes exceeds limit {limit} bytes" | File size > `maxFileSizeBytes` config |
| UNSUPPORTED_FORMAT | "Format {ext} is not supported for ingestion" | Extension not in supported list |
| NO_CONVERTER_TOOL | "No converter tool available for {format}" | `find_tools` returns no converter |
| CONVERT_TIMEOUT | "Conversion timed out after {timeout}s" | Converter exceeds 30s default |
| EMPTY_EXTRACTION | "Converter returned empty content" | Converter output is empty/whitespace |
| QUARANTINE_REJECTED | "Content rejected by security quarantine" | `QuarantineService` rejects |
| MASKING_FAILED | "Content masking failed; ingestion aborted" | B-19 fail-closed triggered |
| INDEXING_FAILED | "Failed to index content into vector store" | Embedding/vector store error |

---

### 3.2 Feature: Draw.io Diagram Ingestion (XML → Text)

**Source:** BRD US-G1; Scope S2; AC-G.2

#### 3.2.1 Description

Enable `mem_ingest_file` to ingest `.drawio` files by parsing the XML content into structured text descriptions that preserve **node labels**, **edge relationships**, and **group hierarchies**. The parser uses existing draw.io CLI/tooling (discovered via `find_tools`) rather than custom XML parsing. Output text is formatted as markdown for consistent chunking.

#### 3.2.2 Use Case

**Use Case ID:** UC-002
**Actor:** Knowledge Worker / AI Agent
**Preconditions:**
- `.drawio` file exists at workspace-relative path
- File size ≤ configured limit
- draw.io CLI/tooling available (discovered via `find_tools("drawio")`)

**Postconditions:**
- KB entry created with diagram description containing node labels + edge relationships
- Groups preserved when present in source
- Provenance recorded with media_type="diagram", extraction_method="drawio-parse"

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User/Agent | | Calls `mem_ingest_file({ file_path: "documents/arch.drawio" })` |
| 2 | | System | Path safety + size validation (same as UC-001) |
| 3 | | System | `FormatClassifier.classify(path)` → returns `binary` (no dedicated .drawio type yet) |
| 4 | | System | Detects `.drawio` extension → routes to `DrawIOParser` |
| 5 | | System | `DrawIOParser.parse(path)` → discovers draw.io tool via `find_tools("drawio export")`, executes export to text/XML |
| 6 | | System | Parses exported XML: extracts `<mxCell>` nodes (vertex=1 → labels), edges (edge=1 → source/target), groups (parent references) |
| 7 | | System | Formats as markdown: `# Diagram: {filename}\n## Nodes\n- {id}: {label}\n## Edges\n- {source} → {target}: {label}\n## Groups\n- {group}: {children}` |
| 8 | | System | Constructs provenance: media_type="diagram", extraction_method="drawio-parse" |
| 9 | | System | Passes through Quarantine → Masking → Chunk+Embed → Audit (same as UC-001 steps 8-11) |
| 10 | | System | Returns KB entry ID + provenance |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | draw.io tool not found | Return error `NO_DRAWIO_TOOL`; no KB entry |
| AF-2 | Export returns empty/invalid XML | Return error `DRAWIO_PARSE_FAILED`; no KB entry |
| AF-3 | No nodes/edges found (empty diagram) | Return warning but create entry with "Empty diagram" note |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | Embedded images in drawio | Extract image refs → route to OCR/VLM path for each image → append descriptions |
| EF-2 | Custom shapes/unparseable elements | Log warning; extract what is parseable; include "unparseable elements: {count}" in output |

#### 3.2.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-G2 | `.drawio` descriptions contain node labels and edge relationships; groups preserved when present | Scope S2; AC-G.2 |
| BR-G4 | Provenance: media_type="diagram", extraction_method="drawio-parse" | Scope S4; AC-G.4 |
| BR-G5 | Diagram text passes quarantine/sanitize (drawio XML could contain malicious labels) | Scope S6; AC-G.5 |

#### 3.2.4 Data Specifications

**Input Data:** Same as UC-001 (file_path, project_id, actor)

**Output Data (additional diagram-specific):**

| Field | Type | Description |
|-------|------|-------------|
| media_type | enum | `diagram` (fixed for .drawio) |
| extraction_method | enum | `drawio-parse` (fixed) |
| diagram_nodes | integer | Count of nodes extracted |
| diagram_edges | integer | Count of edges extracted |
| diagram_groups | integer | Count of groups extracted |
| has_embedded_images | boolean | Whether diagram contained embedded images |

#### 3.2.5 UI Specifications

**Not Applicable** — Backend/tool-driven.

#### 3.2.6 API Contract (Functional View)

**Tool:** `mem_ingest_file` (same entry point; `.drawio` extension triggers this path)

**Additional Output Fields for .drawio:**

| Field | Type | Description |
|-------|------|-------------|
| diagram_summary | string | Human-readable summary: "{N} nodes, {E} edges, {G} groups" |
| node_labels | string[] | Array of node labels (for verification) |
| edge_descriptions | string[] | Array of "source → target: label" |

**Additional Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| NO_DRAWIO_TOOL | "No draw.io conversion tool available" | `find_tools("drawio")` returns empty |
| DRAWIO_PARSE_FAILED | "Failed to parse draw.io XML: {reason}" | Export/parse error |

---

### 3.3 Feature: Scanned PDF / Image OCR with VLM Fallback

**Source:** BRD US-G2; Scope S3; AC-G.3

#### 3.3.1 Description

Enable ingestion of scanned PDFs and images (`.png`) by extracting text via **OCR first (LiteParse)**, falling back to **VLM description** only when OCR output is insufficient (empty, low confidence, or below character threshold). The extraction method used is recorded in provenance. This ensures maximum text fidelity while handling OCR failures gracefully.

#### 3.3.2 Use Case

**Use Case ID:** UC-003
**Actor:** Knowledge Worker / AI Agent
**Preconditions:**
- Scanned `.pdf` or `.png` file exists
- File size ≤ configured limit
- LiteParse FastAPI service available (health check passes)
- VLM provider configured (for fallback)

**Postconditions:**
- KB entry with extracted text (OCR or VLM description)
- Provenance records actual method used: "ocr-liteparse" or "vlm-description"
- Non-empty content guaranteed (AC-G.3)

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | User/Agent | | Calls `mem_ingest_file({ file_path: "documents/scan.pdf" })` |
| 2 | | System | Path safety + size validation |
| 3 | | System | `FormatClassifier.classify(path)` → `binary` |
| 4 | | System | Detects scanned PDF/image → routes to `OcrVlmService` |
| 5 | | System | `OcrVlmService.extract(path)` → calls LiteParse OCR via HTTP (`/ocr` endpoint) |
| 6 | | System | LiteParse returns: { text, confidence, language, page_count } |
| 7 | | System | **Decision:** If text.length ≥ MIN_CHARS (default 50) AND confidence ≥ MIN_CONFIDENCE (default 0.6) → use OCR text |
| 8 | | System | **Else (fallback):** Call VLM (`find_tools("vlm describe image")` → `execute_dynamic_tool`) with image + prompt "Describe this document/image in detail for knowledge base indexing" |
| 9 | | System | VLM returns description text |
| 10 | | System | Constructs provenance: extraction_method = "ocr-liteparse" OR "vlm-description", includes OCR confidence + VLM model info |
| 11 | | System | Passes through Quarantine → Masking → Chunk+Embed → Audit |
| 12 | | System | Returns KB entry ID + provenance |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | LiteParse service unavailable | Skip to VLM fallback directly; provenance.method="vlm-description"; log warning |
| AF-2 | VLM also fails/unavailable | Return error `EXTRACTION_FAILED`; no KB entry (AC-G.7) |
| AF-3 | Both OCR and VLM return empty | Return error `EMPTY_EXTRACTION`; no KB entry |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | OCR timeout (config: ocrTimeoutMs, default 30s) | Treat as OCR failure → VLM fallback |
| EF-2 | VLM timeout (config: vlmTimeoutMs, default 60s) | Return error `VLM_TIMEOUT` if OCR also failed |
| EF-3 | PDF has mixed text + scanned pages | Extract text pages directly + OCR scanned pages → combine |

#### 3.3.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-G3 | Scanned-PDF extraction attempts OCR (LiteParse) first; VLM description only when OCR insufficient/empty; method recorded | Scope S3; AC-G.3 |
| BR-G4 | Provenance records actual method: "ocr-liteparse" or "vlm-description" | Scope S4; AC-G.4 |
| BR-G7 | Empty extraction from both OCR and VLM → explicit error; no empty entry | Scope S7; AC-G.7 |
| BR-G10 | Limitations (OCR quality, text-first vs image embedding) documented | Scope S5 |

#### 3.3.4 Data Specifications

**Input Data:** Same as UC-001

**Output Data (additional OCR/VLM-specific):**

| Field | Type | Description |
|-------|------|-------------|
| media_type | enum | `pdf-scan` | `image` |
| extraction_method | enum | `ocr-liteparse` | `vlm-description` |
| ocr_confidence | float | OCR confidence score (0.0-1.0) when OCR used |
| ocr_language | string | Detected language (e.g., "vi", "en") |
| vlm_model | string | VLM model identifier when VLM used |
| vlm_prompt_hash | string | Hash of prompt used (for reproducibility) |
| page_count | integer | Number of pages processed |

#### 3.3.5 UI Specifications

**Not Applicable** — Backend/tool-driven.

#### 3.3.6 API Contract (Functional View)

**Tool:** `mem_ingest_file` (same entry point)

**Additional Output Fields for OCR/VLM:**

| Field | Type | Description |
|-------|------|-------------|
| extraction_details | object | { method, confidence, language, model, pages } |
| fallback_used | boolean | True if VLM fallback was triggered |

**Additional Error Scenarios:**

| Scenario | User Message | Trigger Condition |
|----------|--------------|-------------------|
| OCR_SERVICE_UNAVAILABLE | "OCR service unavailable; VLM fallback attempted" | LiteParse health check fails |
| VLM_UNAVAILABLE | "VLM service unavailable; OCR result used" | VLM tool not found / timeout |
| EXTRACTION_FAILED | "Both OCR and VLM failed to extract content" | Both paths failed |
| OCR_TIMEOUT | "OCR timed out after {timeout}s" | LiteParse exceeds ocrTimeoutMs |
| VLM_TIMEOUT | "VLM description timed out after {timeout}s" | VLM exceeds vlmTimeoutMs |

---

### 3.4 Feature: Provenance Recording & Idempotency

**Source:** BRD US-G4; Scope S4; AC-G.4, AC-G.9

#### 3.4.1 Description

Every multimodal KB entry must carry complete provenance metadata enabling citation traceability, auditability, and idempotent re-ingestion. The provenance is recorded at ingestion time and stored alongside the KB entry.

#### 3.4.2 Use Case

**Use Case ID:** UC-004
**Actor:** System (automatic during ingestion)
**Preconditions:** Ingestion pipeline executing (UC-001, UC-002, or UC-003)
**Postconditions:** Provenance object attached to KB entry; content_hash enables idempotency check

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | System | After extraction, compute `content_hash = SHA256(extracted_text)` |
| 2 | | System | Check `KbVectorStore` for existing entry with same (source, project_id, content_hash) |
| 3 | | System | If match found → return existing entry_id (idempotent); log re-ingest audit |
| 4 | | System | If no match → construct provenance object (see Data Specs) |
| 5 | | System | Attach provenance to KB entry metadata |
| 6 | | System | Continue to Quarantine → Masking → Chunk+Embed → Audit |

**Alternative Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| AF-1 | Re-ingest with different content (hash mismatch) | Treat as new ingestion; create new entry version; link to previous via graph edge |

#### 3.4.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-G4 | Every multimodal entry carries: source, media_type, extraction_method, fetched_at, content_hash — all non-null | Scope S4; AC-G.4 |
| BR-G9 | Re-ingest of same source is idempotent (content_hash-based), consistent with Wave 1 UNIQUE(source, project_id) | Wave 1 AC1.4; AC-G.4 |

#### 3.4.4 Data Specifications

**Provenance Object (stored with KB entry):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| source | string | Yes | Original file path (workspace-relative) |
| media_type | enum | Yes | `diagram` | `image` | `pdf-text` | `pdf-scan` | `office-doc` | `spreadsheet` |
| extraction_method | enum | Yes | `convert-tool` | `drawio-parse` | `ocr-liteparse` | `vlm-description` | `direct` |
| extraction_result_ref | string | When OCR/VLM | Summary: "{length} chars, hash={sha256:...}" |
| fetched_at | ISO 8601 | Yes | Extraction timestamp |
| content_hash | string | Yes | SHA-256 of extracted_text |
| actor | string | Yes | Ingest actor (session/user ID) |
| project_id | string | Yes | Project scope |
| tool_versions | object | No | Versions of tools used (converter, OCR, VLM) |

---

### 3.5 Feature: Security Guardrails (Quarantine, Size Limits, Structured Argv)

**Source:** BRD US-G3, US-G5; Scope S6, S7; AC-G.5, AC-G.6, AC-G.7

#### 3.5.1 Description

Enforce security and resource guardrails on all binary ingestion paths: mandatory quarantine/sanitize (Wave 1 `SA4E-463`), file size limits, convert timeouts, structured argv (no shell strings), and explicit error handling for unsupported/oversize/empty content.

#### 3.5.2 Use Case

**Use Case ID:** UC-005
**Actor:** System (automatic during ingestion)
**Preconditions:** Binary file ingestion initiated
**Postconditions:** All guardrails enforced; violations rejected with explicit reasons

**Main Flow:**

| Step | Actor | System | Description |
|------|-------|--------|-------------|
| 1 | | System | Check file size ≤ `maxFileSizeBytes` (config, default 50 MB) |
| 2 | | System | Validate path safety (`isPathSafe`, `isWithinRoot`, `resolveWithinWorkspace`) |
| 3 | | System | For converter invocations: build argv via `buildArgVector` (rejects `SHELL_METACHARS_FORBIDDEN`) |
| 4 | | System | Execute converter with timeout (`convertTimeoutMs`, default 30s) |
| 5 | | System | Pass extracted content to `QuarantineService.quarantine()` |
| 6 | | System | `QuarantineService` runs: TrustTierClassifier → GovernedMasker → sanitize |
| 7 | | System | If quarantine rejects → return `QUARANTINE_REJECTED`; audit log |
| 8 | | System | `GovernedMasker.mask()` (B-19 fail-closed) |
| 9 | | System | If masking fails → return `MASKING_FAILED`; audit log |
| 10 | | System | Continue to Chunk+Embed |

**Exception Flows:**

| ID | Condition | Steps |
|----|-----------|-------|
| EF-1 | File size > limit | Return `FILE_TOO_LARGE`; no processing |
| EF-2 | Path unsafe | Return `PATH_UNSAFE`; audit log |
| EF-3 | Shell metacharacters in argv | Return `INVALID_ARGV`; no execution |
| EF-4 | Converter timeout | Return `CONVERT_TIMEOUT`; no partial result |
| EF-5 | Quarantine reject | Return `QUARANTINE_REJECTED`; audit log |
| EF-6 | Masking fail-closed | Return `MASKING_FAILED`; audit log |
| EF-7 | Unsupported format | Return `UNSUPPORTED_FORMAT`; no empty entry |

#### 3.5.3 Business Rules

| Rule ID | Rule | Source |
|---------|------|--------|
| BR-G5 | No binary file reaches index without passing Wave 1 quarantine/sanitize; no bypass path | Scope S6; AC-G.5 |
| BR-G6 | Convert-tool invocations use structured argv via sandbox (no shell strings); file-size limit and convert timeout enforced; violations rejected with explicit reason | Scope S6; AC-G.6 |
| BR-G7 | Unsupported type, oversize file or empty extraction → explicit error; 0 entries created | Scope S7; AC-G.7 |

#### 3.5.4 Configuration Parameters

| Parameter | Default | Description |
|-----------|---------|-------------|
| maxFileSizeBytes | 52,428,800 (50 MB) | Maximum file size for ingestion |
| convertTimeoutMs | 30,000 | Converter execution timeout |
| ocrTimeoutMs | 30,000 | LiteParse OCR timeout |
| vlmTimeoutMs | 60,000 | VLM description timeout |
| minOcrChars | 50 | Minimum OCR text length to accept |
| minOcrConfidence | 0.6 | Minimum OCR confidence to accept |
| quarantineEnabled | true | Toggle quarantine gate (must be true in prod) |
| maskingFailClosed | true | B-19 fail-closed mode |

---

## 4. Data Model

> **Note:** Physical implementation (DDL, indexes, migration) is specified in TDD §4.

### 4.1 Entity Relationship Diagram

```xml
<mxfile>
  <diagram name="ER Diagram - Multimodal KB Ingest">
    <mxGraphModel dx="1256" dy="784" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- KbEntry (existing, extended) -->
        <mxCell id="kb_entry" value="KbEntry&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ project_id: UUID (FK)&#xa;+ source: string&#xa;+ content: text&#xa;+ content_hash: string&#xa;+ chunk_count: int&#xa;+ vector_dim: int&#xa;+ created_at: timestamp&#xa;+ updated_at: timestamp" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E3F2FD;strokeColor=#0D47A1;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="300" height="200" as="geometry" />
        </mxCell>
        <!-- MultimodalProvenance (NEW) -->
        <mxCell id="provenance" value="MultimodalProvenance&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ kb_entry_id: UUID (FK, unique)&#xa;+ source: string&#xa;+ media_type: enum&#xa;+ extraction_method: enum&#xa;+ extraction_result_ref: string&#xa;+ fetched_at: timestamp&#xa;+ content_hash: string&#xa;+ actor: string&#xa;+ tool_versions: jsonb" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="50" y="300" width="300" height="220" as="geometry" />
        </mxCell>
        <!-- QuarantineRecord (Wave 1, extended) -->
        <mxCell id="quarantine" value="QuarantineRecord&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ kb_entry_id: UUID (FK)&#xa;+ trust_tier: enum&#xa;+ status: enum&#xa;+ checks: jsonb&#xa;+ decided_at: timestamp&#xa;+ decided_by: string" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="450" y="50" width="300" height="180" as="geometry" />
        </mxCell>
        <!-- MaskingRecord (Wave 1, extended) -->
        <mxCell id="masking" value="MaskingRecord&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ kb_entry_id: UUID (FK)&#xa;+ pii_masks: jsonb&#xa;+ credential_masks: jsonb&#xa;+ masked_at: timestamp&#xa;+ fail_closed: boolean" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="450" y="280" width="300" height="160" as="geometry" />
        </mxCell>
        <!-- AuditRecord (Wave 1 B-22) -->
        <mxCell id="audit" value="AuditRecord&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ kb_entry_id: UUID (FK)&#xa;+ actor: string&#xa;+ action: enum&#xa;+ result: enum&#xa;+ details: jsonb&#xa;+ timestamp: timestamp" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="450" y="480" width="300" height="160" as="geometry" />
        </mxCell>
        <!-- Chunk (Wave 1) -->
        <mxCell id="chunk" value="KbChunk&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ kb_entry_id: UUID (FK)&#xa;+ chunk_index: int&#xa;+ content: text&#xa;+ content_hash: string&#xa;+ vector: vector(384)&#xa;+ metadata: jsonb&#xa;+ created_at: timestamp" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C8E6C9;strokeColor=#1B5E20;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="850" y="50" width="280" height="180" as="geometry" />
        </mxCell>
        <!-- GraphNode/Edge (Wave 1) -->
        <mxCell id="graph_node" value="GraphNode&#xa;----------------&#xa;+ id: string (PK)&#xa;+ type: string&#xa;+ label: string&#xa;+ properties: jsonb" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="850" y="280" width="280" height="120" as="geometry" />
        </mxCell>
        <mxCell id="graph_edge" value="GraphEdge&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ source_id: string (FK)&#xa;+ target_id: string (FK)&#xa;+ type: string&#xa;+ properties: jsonb" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8EAF6;strokeColor=#283593;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="850" y="440" width="280" height="120" as="geometry" />
        </mxCell>
        <!-- Project (existing) -->
        <mxCell id="project" value="Project&#xa;----------------&#xa;+ id: UUID (PK)&#xa;+ name: string&#xa;+ scope: enum&#xa;+ created_at: timestamp" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#F3E5F5;strokeColor=#6A1B9A;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="1180" y="50" width="200" height="120" as="geometry" />
        </mxCell>
        <!-- Relationships -->
        <mxCell id="rel1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="kb_entry" target="provenance">
          <mxGeometry relative="1" as="geometry">
            <mxPoint x="350" y="400" as="sourcePoint" />
            <mxPoint x="350" y="300" as="targetPoint" />
          </mxGeometry>
        </mxCell>
        <mxCell id="rel2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="kb_entry" target="quarantine">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="kb_entry" target="masking">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="kb_entry" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1B5E20;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="kb_entry" target="chunk">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#283593;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="kb_entry" target="graph_node">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="rel7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#6A1B9A;strokeWidth=2;endArrow=block;startArrow=none;" edge="1" parent="1" source="kb_entry" target="project">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 4.2 Logical Entities

#### Entity: KbEntry (Extended)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | UUID | Yes | PK | Unique KB entry identifier |
| project_id | UUID | Yes | FK → Project, BR-G9 | Tenant isolation |
| source | string | Yes | BR-G4, BR-G9 | Original file path (workspace-relative) |
| content | text | Yes | BR-G1 | Extracted text content (markdown/description) |
| content_hash | string | Yes | BR-G4, BR-G9 | SHA-256 of content for idempotency |
| chunk_count | integer | Yes | AC-G.8 | Number of chunks created |
| vector_dim | integer | Yes | K8 (384) | Embedding dimension (ONNX MiniLM) |
| created_at | timestamp | Yes | — | Ingestion timestamp |
| updated_at | timestamp | Yes | — | Last update timestamp |

**Relationships:**

| From Entity | To Entity | Cardinality | Description |
|-------------|-----------|-------------|-------------|
| KbEntry | MultimodalProvenance | 1:1 | Provenance metadata for multimodal entries |
| KbEntry | QuarantineRecord | 1:1 | Security gate decision record |
| KbEntry | MaskingRecord | 1:1 | B-19 masking audit |
| KbEntry | AuditRecord | 1:N | Actor-attributed audit trail |
| KbEntry | KbChunk | 1:N | Chunked content with embeddings |
| KbEntry | GraphNode | 1:N | Knowledge graph nodes |
| KbEntry | Project | N:1 | Tenant scope |

#### Entity: MultimodalProvenance (NEW)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | UUID | Yes | PK | Unique provenance record |
| kb_entry_id | UUID | Yes | FK → KbEntry, unique | Links to KB entry |
| source | string | Yes | BR-G4 | Original file path |
| media_type | enum | Yes | BR-G4 | `diagram` | `image` | `pdf-text` | `pdf-scan` | `office-doc` | `spreadsheet` |
| extraction_method | enum | Yes | BR-G4 | `convert-tool` | `drawio-parse` | `ocr-liteparse` | `vlm-description` | `direct` |
| extraction_result_ref | string | Conditional | BR-G4 | OCR/VLM summary: "{len} chars, hash=..." |
| fetched_at | timestamp | Yes | BR-G4 | Extraction timestamp (ISO 8601) |
| content_hash | string | Yes | BR-G4, BR-G9 | SHA-256 of extracted text |
| actor | string | Yes | BR-G4, B-22 | Ingest actor identity |
| tool_versions | jsonb | No | — | Versions of tools used (converter, OCR, VLM) |

#### Entity: QuarantineRecord (Wave 1 Extended)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | UUID | Yes | PK | — |
| kb_entry_id | UUID | Yes | FK → KbEntry | — |
| trust_tier | enum | Yes | AC-G.5 | `trusted` | `untrusted` | `quarantined` |
| status | enum | Yes | AC-G.5 | `passed` | `rejected` | `pending` |
| checks | jsonb | Yes | AC-G.5 | Detailed check results |
| decided_at | timestamp | Yes | — | Decision timestamp |
| decided_by | string | Yes | B-22 | Actor/system that decided |

#### Entity: MaskingRecord (Wave 1 Extended)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | UUID | Yes | PK | — |
| kb_entry_id | UUID | Yes | FK → KbEntry | — |
| pii_masks | jsonb | Yes | B-19 | PII detection results + masked spans |
| credential_masks | jsonb | Yes | B-19 | Credential detection results + masked spans |
| masked_at | timestamp | Yes | B-19 | Masking timestamp |
| fail_closed | boolean | Yes | B-19 | Whether fail-closed was triggered |

#### Entity: AuditRecord (Wave 1 B-22)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | UUID | Yes | PK | — |
| kb_entry_id | UUID | Yes | FK → KbEntry | — |
| actor | string | Yes | B-22 | Actor identity |
| action | enum | Yes | B-22 | `ingest` | `reingest` | `quarantine` | `mask` | `embed` |
| result | enum | Yes | B-22 | `success` | `failure` | `rejected` |
| details | jsonb | Yes | B-22 | Structured details (error code, provenance ref, etc.) |
| timestamp | timestamp | Yes | B-22 | Event timestamp |

#### Entity: KbChunk (Wave 1)

| Attribute | Type | Required | Business Rule | Description |
|-----------|------|----------|---------------|-------------|
| id | UUID | Yes | PK | — |
| kb_entry_id | UUID | Yes | FK → KbEntry | — |
| chunk_index | integer | Yes | AC-G.8 | Sequential chunk index |
| content | text | Yes | AC-G.8 | Chunk text content |
| content_hash | string | Yes | — | SHA-256 of chunk content |
| vector | vector(384) | Yes | K8 | ONNX embedding vector |
| metadata | jsonb | No | — | Chunk metadata (source ref, position) |
| created_at | timestamp | Yes | — | Creation timestamp |

---

## 5. Integration Specifications

> **Note:** Technical details (timeout, retry, circuit breaker, connection strings) are specified in TDD §6.

### 5.1 External System: LiteParse FastAPI Service (OCR)

| Attribute | Value |
|-----------|-------|
| Purpose | OCR text extraction from scanned PDFs and images |
| Direction | Outbound (KB → LiteParse) |
| Data Format | JSON over HTTP |
| Frequency | On-demand (per ingestion) |
| Auth | Internal service-to-service (no external auth) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| File path / base64 content | OCR result: { text, confidence, language, pages } | Send/Receive | BR-G3: OCR first; confidence ≥ 0.6, length ≥ 50 chars |
| Timeout config (30s) | HTTP timeout | Send | BR-G6: convert timeout enforced |

**Error Handling:**
- LiteParse unavailable (health check fail) → VLM fallback (BR-G3)
- OCR timeout → VLM fallback
- OCR returns empty/low confidence → VLM fallback
- VLM also fails → `EXTRACTION_FAILED` error (AC-G.7)

### 5.2 External System: VLM Provider (Vision-Language Model)

| Attribute | Value |
|-----------|-------|
| Purpose | Generate textual descriptions of images/scanned pages when OCR insufficient |
| Direction | Outbound (KB → VLM via MCP dynamic tools) |
| Data Format | JSON (MCP tool protocol) |
| Frequency | On-demand (fallback only) |
| Auth | Via MCP tool execution (configured provider) |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| Image/base64 + prompt | Description text | Send/Receive | BR-G3: VLM fallback only when OCR insufficient |
| Model config | VLM model identifier | Send | Provenance: record model used |
| Timeout config (60s) | Tool timeout | Send | BR-G6: VLM timeout enforced |

**Error Handling:**
- VLM tool not found → `VLM_UNAVAILABLE`
- VLM timeout → `VLM_TIMEOUT` (if OCR also failed)
- VLM returns empty → `EMPTY_EXTRACTION`

### 5.3 External System: Draw.io CLI / Tooling

| Attribute | Value |
|-----------|-------|
| Purpose | Export `.drawio` XML to parseable format for text extraction |
| Direction | Outbound (KB → draw.io tool via MCP) |
| Data Format | XML / JSON (MCP tool protocol) |
| Frequency | On-demand (per `.drawio` ingestion) |
| Auth | Via MCP tool execution |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| File path | Exported XML / text | Send/Receive | BR-G2: Node labels + edge relationships extracted |
| — | Tool version | Receive | Provenance: record tool version |

**Error Handling:**
- Tool not found → `NO_DRAWIO_TOOL`
- Export fails → `DRAWIO_PARSE_FAILED`

### 5.4 External System: ConvertToolResolver (Dynamic Tool Discovery)

| Attribute | Value |
|-----------|-------|
| Purpose | Convert binary Office/image files to markdown via dynamic tool discovery |
| Direction | Internal (KB → MCP tool orchestration) |
| Data Format | JSON (MCP tool protocol) |
| Frequency | On-demand (per binary ingestion) |
| Auth | Via MCP tool execution |

**Data Exchange:**

| Our Data | External Data | Direction | Business Rule |
|----------|---------------|-----------|---------------|
| File path + mime type | Markdown text + metadata | Send/Receive | BR-G1: Extracted text, not raw bytes |
| Timeout (30s) | Tool timeout | Send | BR-G6: Convert timeout enforced |
| Structured argv | Tool execution | Send | BR-G6: No shell strings |

**Error Handling:**
- No converter tool → `NO_CONVERTER_TOOL`
- Converter timeout → `CONVERT_TIMEOUT`
- Empty result → `EMPTY_EXTRACTION`

### 5.5 Internal Integration: Wave 1 Pipeline (SA4E-460, SA4E-463)

| Component | Interface | Data Flow | Business Rule |
|-----------|-----------|-----------|---------------|
| QuarantineService | `quarantine(text, provenance)` → {status, trustTier} | Extracted text → quarantine decision | BR-G5: No bypass |
| GovernedMasker | `mask(text)` → maskedText | Quarantine-passed text → masked text | BR-G8: B-19 fail-closed |
| IngestFilePipeline | `process(text, provenance)` → entryId | Masked text → chunk+embed+index | BR-G1, AC-G.8: Text-first chunking |
| GovernedAudit | `log(actor, action, result, details)` | Every stage → audit record | B-22: Actor-attributed audit |

---

## 6. Processing Logic

### 6.1 Process: Multimodal File Ingestion Pipeline

**Trigger:** `mem_ingest_file` tool invocation with file_path
**Schedule:** On-demand
**Input:** File path (workspace-relative), optional project_id, actor
**Output:** KB entry ID + provenance, or error

**Processing Steps:**

| Step | Description | Error Handling |
|------|-------------|----------------|
| 1 | **Validate Input**: Resolve path via `resolveWithinWorkspace`; check `isPathSafe`; verify file exists | `PATH_UNSAFE`, `FILE_NOT_FOUND` |
| 2 | **Check Size Limit**: `fs.stat` → size ≤ `maxFileSizeBytes` | `FILE_TOO_LARGE` |
| 3 | **Classify Format**: `FormatClassifier.classify(path)` → `markdown` | `text` | `binary` | — |
| 4 | **Route by Classification**:<br/>- `markdown`/`text`: direct read → Step 9<br/>- `binary`: detect extension → Step 5/6/7 | — |
| 5 | **ConvertToolResolver Path** (`.pdf`, `.png`, `.docx`, `.pptx`, `.xlsx`):<br/>  a. `find_tools("convert {ext} to markdown")`<br/>  b. `execute_dynamic_tool(converter, { filePath: path })` with timeout<br/>  c. Validate non-empty markdown result | `NO_CONVERTER_TOOL`, `CONVERT_TIMEOUT`, `EMPTY_EXTRACTION` |
| 6 | **DrawIOParser Path** (`.drawio`):<br/>  a. `find_tools("drawio export")`<br/>  b. Execute export to XML<br/>  c. Parse XML: extract nodes (vertex=1), edges (edge=1), groups (parent refs)<br/>  d. Format as markdown description | `NO_DRAWIO_TOOL`, `DRAWIO_PARSE_FAILED` |
| 7 | **OcrVlmService Path** (scanned `.pdf`, `.png`):<br/>  a. Call LiteParse `/ocr` endpoint with file<br/>  b. If text.length ≥ 50 AND confidence ≥ 0.6 → use OCR<br/>  c. Else: `find_tools("vlm describe image")` → `execute_dynamic_tool` with prompt<br/>  d. Use VLM description | `OCR_SERVICE_UNAVAILABLE`, `OCR_TIMEOUT`, `VLM_UNAVAILABLE`, `VLM_TIMEOUT`, `EXTRACTION_FAILED` |
| 8 | **Build Provenance**: Construct provenance object with all required fields (source, media_type, extraction_method, fetched_at, content_hash, actor, project_id) | — |
| 9 | **Quarantine Gate**: `QuarantineService.quarantine(extractedText, provenance)` | `QUARANTINE_REJECTED` |
| 10 | **Masking (B-19)**: `GovernedMasker.mask(extractedText)` → maskedText (fail-closed) | `MASKING_FAILED` |
| 11 | **Chunk + Embed**: `ingest-file-pipeline.process(maskedText, provenance)` → chunks, vectors, graph nodes/edges | `INDEXING_FAILED` |
| 12 | **Audit (B-22)**: `GovernedAudit.log(actor, "ingest", "success", { entryId, provenance })` | Log failure but don't block |
| 13 | **Return Result**: { success: true, entry_id, provenance } | — |

**Activity Diagram:**

```xml
<mxfile>
  <diagram name="Activity Diagram - Multimodal Ingestion Pipeline">
    <mxGraphModel dx="1256" dy="784" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
        <!-- Start -->
        <mxCell id="start" value="Start: mem_ingest_file(path)" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#C8E6C9;strokeColor=#1B5E20;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="50" y="50" width="200" height="40" as="geometry" />
        </mxCell>
        <!-- Validate -->
        <mxCell id="validate" value="Validate Path & Size" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#0D47A1;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="50" y="120" width="200" height="60" as="geometry" />
        </mxCell>
        <!-- Classify -->
        <mxCell id="classify" value="FormatClassifier.classify()" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#0D47A1;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="50" y="210" width="200" height="60" as="geometry" />
        </mxCell>
        <!-- Decision: Classification -->
        <mxCell id="decide_class" value="Classification?" style="shape=rhombus;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=11;" vertex="1" parent="1">
          <mxGeometry x="50" y="300" width="200" height="60" as="geometry" />
        </mxCell>
        <!-- Markdown/Text Path -->
        <mxCell id="direct_read" value="Direct Read (markdown/text)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#E8F5E9;strokeColor=#2E7D32;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="300" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- Binary Paths -->
        <mxCell id="binary_box" value="Binary → Detect Extension" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="50" y="390" width="200" height="60" as="geometry" />
        </mxCell>
        <!-- ConvertToolResolver -->
        <mxCell id="convert" value="ConvertToolResolver\n(.pdf, .png, .docx, .pptx, .xlsx)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="390" width="220" height="80" as="geometry" />
        </mxCell>
        <!-- DrawIOParser -->
        <mxCell id="drawio" value="DrawIOParser\n(.drawio → XML → Text)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="560" y="390" width="220" height="80" as="geometry" />
        </mxCell>
        <!-- OCR/VLM -->
        <mxCell id="ocr_vlm" value="OcrVlmService\n(OCR → VLM Fallback)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFF9C4;strokeColor=#F9A825;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="820" y="390" width="220" height="80" as="geometry" />
        </mxCell>
        <!-- Build Provenance -->
        <mxCell id="provenance" value="Build Provenance Object" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#BBDEFB;strokeColor=#0D47A1;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="500" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- Quarantine -->
        <mxCell id="quarantine" value="QuarantineService.quarantine()" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="590" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- Masking -->
        <mxCell id="masking" value="GovernedMasker.mask() (B-19)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="680" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- Chunk+Embed -->
        <mxCell id="chunk" value="Chunk + Embed (Wave 1)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#C8E6C9;strokeColor=#1B5E20;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="300" y="770" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- Audit -->
        <mxCell id="audit" value="GovernedAudit.log() (B-22)" style="shape=rectangle;whiteSpace=wrap;html=1;fillColor=#FFCCBC;strokeColor=#BF360C;fontSize=11;rounded=1;" vertex="1" parent="1">
          <mxGeometry x="560" y="770" width="220" height="60" as="geometry" />
        </mxCell>
        <!-- End -->
        <mxCell id="end" value="Return Entry ID + Provenance" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#C8E6C9;strokeColor=#1B5E20;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="300" y="860" width="220" height="40" as="geometry" />
        </mxCell>
        <!-- Error End -->
        <mxCell id="error" value="Return Error (explicit code)" style="shape=ellipse;whiteSpace=wrap;html=1;fillColor=#FFCDD2;strokeColor=#B71C1C;fontSize=12;" vertex="1" parent="1">
          <mxGeometry x="820" y="500" width="220" height="40" as="geometry" />
        </mxCell>
        <!-- Connections -->
        <mxCell id="e1" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="start" target="validate">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="validate" target="classify">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e3" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="classify" target="decide_class">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e4" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#2E7D32;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="decide_class" target="direct_read">
          <mxGeometry relative="1" as="geometry">
            <mxPoint x="250" y="330" as="sourcePoint" />
            <mxPoint x="300" y="330" as="targetPoint" />
          </mxGeometry>
        </mxCell>
        <mxCell id="e5" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#E65100;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="decide_class" target="binary_box">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e6" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="binary_box" target="convert">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e7" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="binary_box" target="drawio">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e8" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#F9A825;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="binary_box" target="ocr_vlm">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e9" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="direct_read" target="provenance">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e10" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="convert" target="provenance">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e11" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="drawio" target="provenance">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e12" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="ocr_vlm" target="provenance">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e13" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#0D47A1;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="provenance" target="quarantine">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e14" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="quarantine" target="masking">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e15" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="masking" target="chunk">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e16" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#1B5E20;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="chunk" target="audit">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e17" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#BF360C;strokeWidth=2;endArrow=block;" edge="1" parent="1" source="audit" target="end">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <!-- Error paths -->
        <mxCell id="e18" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#B71C1C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="validate" target="error">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e19" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#B71C1C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="convert" target="error">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e20" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#B71C1C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="drawio" target="error">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e21" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#B71C1C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="ocr_vlm" target="error">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e22" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#B71C1C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="quarantine" target="error">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e23" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#B71C1C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="masking" target="error">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <mxCell id="e24" style="edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=#B71C1C;strokeWidth=1;endArrow=block;dashed=1;" edge="1" parent="1" source="chunk" target="error">
          <mxGeometry relative="1" as="geometry" />
        </mxCell>
        <!-- Labels on decision edges -->
        <mxCell id="label1" value="markdown/text" style="shape=connector;html=1;fontSize=9;strokeColor=#2E7D32;" vertex="1" parent="1">
          <mxGeometry x="200" y="310" width="80" height="20" as="geometry" relative="1" />
        </mxCell>
        <mxCell id="label2" value="binary" style="shape=connector;html=1;fontSize=9;strokeColor=#E65100;" vertex="1" parent="1">
          <mxGeometry x="100" y="360" width="60" height="20" as="geometry" relative="1" />
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
```

### 6.2 Pseudocode: Core Ingestion Logic

```typescript
// Pseudocode for UC-001, UC-002, UC-003 — Multimodal Ingestion Pipeline
// Implements: BR-G1, BR-G2, BR-G3, BR-G4, BR-G5, BR-G6, BR-G7, BR-G8, BR-G9

async function ingestMultimodalFile(
  filePath: string,
  options: { projectId?: string; actor?: string } = {}
): Promise<IngestResult> {
  
  // Step 1: Validate input (BR-G6, BR-G7)
  const resolvedPath = await resolveWithinWorkspace(filePath);
  if (!isPathSafe(resolvedPath)) {
    return errorResult("PATH_UNSAFE", "File path is outside allowed workspace roots");
  }
  
  const stats = await fs.stat(resolvedPath);
  if (stats.size > config.maxFileSizeBytes) {
    return errorResult("FILE_TOO_LARGE", 
      `File size ${stats.size} bytes exceeds limit ${config.maxFileSizeBytes} bytes`);
  }
  
  // Step 2: Classify format
  const classification = await FormatClassifier.classify(resolvedPath);
  
  // Step 3: Extract text based on classification
  let extractedText: string;
  let provenance: ProvenanceData;
  
  if (classification === "markdown" || classification === "text") {
    // Direct path (unchanged from Wave 1)
    extractedText = await fs.readFile(resolvedPath, "utf-8");
    provenance = buildProvenance(resolvedPath, "direct", classification);
    
  } else if (classification === "binary") {
    const ext = path.extname(resolvedPath).toLowerCase();
    
    if (BINARY_CONVERTER_EXTENSIONS.has(ext)) {
      // UC-001: ConvertToolResolver path
      const converterResult = await convertWithResolver(resolvedPath, ext);
      extractedText = converterResult.markdown;
      provenance = buildProvenance(resolvedPath, "convert-tool", mapExtToMediaType(ext));
      
    } else if (ext === ".drawio") {
      // UC-002: DrawIOParser path
      const diagramResult = await parseDrawioDiagram(resolvedPath);
      extractedText = diagramResult.markdown;
      provenance = buildProvenance(resolvedPath, "drawio-parse", "diagram");
      // Add diagram-specific metadata
      provenance.diagram_nodes = diagramResult.nodeCount;
      provenance.diagram_edges = diagramResult.edgeCount;
      provenance.diagram_groups = diagramResult.groupCount;
      
    } else if (SCANNED_FORMAT_EXTENSIONS.has(ext)) {
      // UC-003: OCR/VLM path
      const ocrVlmResult = await extractWithOcrVlm(resolvedPath, ext);
      extractedText = ocrVlmResult.text;
      provenance = buildProvenance(resolvedPath, ocrVlmResult.method, mapExtToMediaType(ext));
      provenance.ocr_confidence = ocrVlmResult.confidence;
      provenance.vlm_model = ocrVlmResult.vlmModel;
      
    } else {
      return errorResult("UNSUPPORTED_FORMAT", `Format ${ext} is not supported for ingestion`);
    }
  }
  
  // Step 4: Validate extraction (BR-G7)
  if (!extractedText || extractedText.trim().length === 0) {
    return errorResult("EMPTY_EXTRACTION", "Converter returned empty content");
  }
  
  // Step 5: Build complete provenance (BR-G4, BR-G9)
  provenance.fetched_at = new Date().toISOString();
  provenance.content_hash = await sha256(extractedText);
  provenance.actor = options.actor || getCurrentSessionActor();
  provenance.project_id = options.projectId || getCurrentProjectId();
  
  // Step 6: Idempotency check (BR-G9)
  const existingEntry = await KbVectorStore.findBySourceAndHash(
    provenance.source, 
    provenance.project_id, 
    provenance.content_hash
  );
  if (existingEntry) {
    await GovernedAudit.log({
      actor: provenance.actor,
      action: "reingest",
      result: "success",
      details: { entryId: existingEntry.id, provenance }
    });
    return successResult(existingEntry.id, provenance);
  }
  
  // Step 7: Quarantine gate (BR-G5, AC-G.5)
  const quarantineResult = await QuarantineService.quarantine(extractedText, provenance);
  if (quarantineResult.status === "rejected") {
    await GovernedAudit.log({
      actor: provenance.actor,
      action: "quarantine",
      result: "rejected",
      details: { reason: quarantineResult.reason, provenance }
    });
    return errorResult("QUARANTINE_REJECTED", "Content rejected by security quarantine");
  }
  
  // Step 8: Masking (B-19 fail-closed) (BR-G8)
  const maskedText = await GovernedMasker.mask(extractedText);
  if (maskedText.failClosed) {
    await GovernedAudit.log({
      actor: provenance.actor,
      action: "mask",
      result: "failure",
      details: { reason: "fail-closed triggered", provenance }
    });
    return errorResult("MASKING_FAILED", "Content masking failed; ingestion aborted");
  }
  
  // Step 9: Chunk + Embed via Wave 1 pipeline (AC-G.8, BR-G1)
  const pipelineResult = await IngestFilePipeline.process({
    text: maskedText.content,
    provenance,
    projectId: provenance.project_id
  });
  
  // Step 10: Audit (B-22)
  await GovernedAudit.log({
    actor: provenance.actor,
    action: "ingest",
    result: "success",
    details: { entryId: pipelineResult.entryId, provenance, chunkCount: pipelineResult.chunkCount }
  });
  
  return successResult(pipelineResult.entryId, provenance);
}

// Helper: ConvertToolResolver with dynamic tool discovery
async function convertWithResolver(filePath: string, ext: string): Promise<ConverterResult> {
  // Discover converter tool via MCP
  const tools = await find_tools({ query: `convert ${ext} to markdown` });
  if (tools.length === 0) {
    throw new Error(`NO_CONVERTER_TOOL: No converter for ${ext}`);
  }
  
  // Execute with structured argv (no shell strings) and timeout
  const result = await execute_dynamic_tool({
    toolName: tools[0].name,
    arguments: { filePath, timeoutMs: config.convertTimeoutMs }
  });
  
  if (!result.markdown || result.markdown.trim().length === 0) {
    throw new Error("EMPTY_EXTRACTION: Converter returned empty content");
  }
  
  return { markdown: result.markdown, metadata: result.metadata };
}

// Helper: DrawIOParser using draw.io CLI
async function parseDrawioDiagram(filePath: string): Promise<DiagramParseResult> {
  const tools = await find_tools({ query: "drawio export xml" });
  if (tools.length === 0) {
    throw new Error("NO_DRAWIO_TOOL: No draw.io conversion tool available");
  }
  
  const xmlResult = await execute_dynamic_tool({
    toolName: tools[0].name,
    arguments: { filePath, format: "xml" }
  });
  
  const xmlDoc = parseXML(xmlResult.content);
  const nodes = extractNodes(xmlDoc); // <mxCell vertex="1">
  const edges = extractEdges(xmlDoc); // <mxCell edge="1">
  const groups = extractGroups(xmlDoc); // parent references
  
  const markdown = formatDiagramAsMarkdown(filePath, nodes, edges, groups);
  
  return {
    markdown,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    groupCount: groups.length
  };
}

// Helper: OCR/VLM with fallback
async function extractWithOcrVlm(filePath: string, ext: string): Promise<OcrVlmResult> {
  // Try OCR first (LiteParse)
  try {
    const ocrResult = await callLiteParseOCR(filePath, config.ocrTimeoutMs);
    
    if (ocrResult.text.length >= config.minOcrChars && 
        ocrResult.confidence >= config.minOcrConfidence) {
      return {
        text: ocrResult.text,
        method: "ocr-liteparse",
        confidence: ocrResult.confidence,
        language: ocrResult.language,
        vlmModel: null
      };
    }
    // OCR insufficient → log and fall through to VLM
    logger.warn("OCR insufficient, falling back to VLM", { 
      chars: ocrResult.text.length, 
      confidence: ocrResult.confidence 
    });
  } catch (err) {
    if (err.code !== "OCR_TIMEOUT") {
      logger.warn("OCR failed, falling back to VLM", { error: err.message });
    }
  }
  
  // VLM Fallback
  const vlmTools = await find_tools({ query: "vlm describe image" });
  if (vlmTools.length === 0) {
    throw new Error("VLM_UNAVAILABLE: No VLM tool available and OCR failed/insufficient");
  }
  
  const vlmResult = await execute_dynamic_tool({
    toolName: vlmTools[0].name,
    arguments: { 
      filePath, 
      prompt: "Describe this document/image in detail for knowledge base indexing",
      timeoutMs: config.vlmTimeoutMs
    }
  });
  
  if (!vlmResult.description || vlmResult.description.trim().length === 0) {
    throw new Error("EMPTY_EXTRACTION: Both OCR and VLM returned empty content");
  }
  
  return {
    text: vlmResult.description,
    method: "vlm-description",
    confidence: null,
    language: null,
    vlmModel: vlmResult.model
  };
}
```

---

## 7. Security Requirements

> **Note:** Technical implementation (JWT config, encryption algorithms, input validation rules) is specified in TDD §7.

### 7.1 Authentication & Authorization

| Role | Permissions | Features |
|------|-------------|----------|
| Knowledge Worker | Read/Write own project KB | `mem_ingest_file`, `mem_search`, `mem_get` |
| AI Agent (SDLC Pipeline) | Read/Write assigned project KB | All KB tools within project scope |
| Security Reviewer | Read audit logs, quarantine records | `mem_search` (audit), quarantine status |
| System/Service | Write KB entries, audit | Ingestion pipeline, quarantine, masking |

**Authorization Model:** Project-scoped (multi-tenancy via `project_id`). No cross-project access without explicit grant.

### 7.2 Data Sensitivity Classification

| Data Type | Classification | Business Requirement |
|-----------|---------------|---------------------|
| Extracted text content | Internal | May contain proprietary architecture/design info |
| Provenance metadata | Internal | Audit trail, citation traceability |
| Quarantine decisions | Confidential | Security gate decisions, threat indicators |
| Masking records (PII/credentials) | Restricted | B-19: Must not leak in logs/vectors |
| Audit records (B-22) | Confidential | Actor-attributed actions, compliance |
| Source binary files | Restricted | Untrusted input; never stored in KB |

### 7.3 Audit Trail

| Event | Logged Fields | Retention | Business Reason |
|-------|---------------|-----------|-----------------|
| File ingestion start | actor, file_path, project_id, file_size, media_type | 2 years | Traceability, debugging |
| Format classification | classification, extension | 1 year | Pipeline visibility |
| Conversion/extraction | method, tool_used, duration_ms, success/failure | 2 years | Performance, debugging |
| Quarantine decision | trust_tier, status, checks, decided_by | 3 years | Security compliance (B-22) |
| Masking (B-19) | pii_masks_count, credential_masks_count, fail_closed | 3 years | Privacy compliance |
| Chunk + embed | chunk_count, vector_dim, duration_ms | 1 year | Indexing performance |
| Re-ingest (idempotent) | original_entry_id, content_hash_match | 2 years | Idempotency verification |
| Error/failure | error_code, error_message, stack_trace (internal) | 2 years | Incident response |

---

## 8. Non-Functional Specifications

> **Note:** Technical implementation (caching strategy, connection pooling, monitoring setup) is specified in TDD §8–§9.

| Category | Business Requirement | Acceptance Criteria (Quantified) |
|----------|---------------------|----------------------------------|
| **Performance** | Ingestion latency for typical files | ≤ 5s p95 for `.pdf`/`.docx` ≤ 10MB; ≤ 15s p95 for scanned PDF (OCR); ≤ 30s p95 for VLM fallback |
| **Performance** | ConvertToolResolver timeout | Hard limit: 30s (configurable); explicit `CONVERT_TIMEOUT` error |
| **Performance** | OCR (LiteParse) timeout | Hard limit: 30s (configurable); VLM fallback on timeout |
| **Performance** | VLM description timeout | Hard limit: 60s (configurable); explicit `VLM_TIMEOUT` error |
| **Throughput** | Concurrent ingestions | Support 10 concurrent `mem_ingest_file` calls per project |
| **Availability** | KB ingestion availability | 99.9% during business hours (inherited from Wave 1) |
| **Scalability** | KB entry volume | Support 1M+ entries per project (inherited from Wave 1 vector store) |
| **Scalability** | File size limit | Default 50 MB; configurable via `maxFileSizeBytes` |
| **Data Retention** | Provenance & audit records | 3 years (security/compliance); 1 year for performance logs |
| **Data Integrity** | Idempotency guarantee | 100% re-ingest of same (source, project, content_hash) returns existing entry |
| **Security** | Quarantine bypass | 0 binary paths bypass quarantine (AC-G.5) |
| **Security** | Masking fail-closed | 100% B-19 fail-closed enforcement; no unmasked secrets in vectors |
| **Security** | Structured argv | 0 shell string invocations; all converters via `buildArgVector` |
| **Reliability** | Empty entry prevention | 0 empty KB entries created for any failure mode (AC-G.7) |
| **Reliability** | Error explicitness | 100% of failures return structured error code + reason (AC-G.6, AC-G.7) |
| **Compatibility** | Wave 1 pipeline compatibility | Zero changes to `ingest-file-pipeline`, `QuarantineService`, `GovernedMasker` interfaces |

---

## 9. Error Handling (User-Facing)

> **Note:** Technical logging specifications (log levels, destinations, formats) are specified in TDD §9.

### 9.1 Error Scenarios

| Scenario | Severity | User Message | Expected Behavior |
|----------|----------|--------------|-------------------|
| PATH_UNSAFE | Critical | "File path is outside allowed workspace roots" | Reject immediately; audit log; no processing |
| FILE_NOT_FOUND | Critical | "File not found: {path}" | Reject; no processing |
| FILE_TOO_LARGE | Critical | "File size {size} bytes exceeds limit {limit} bytes" | Reject; no processing; suggest splitting/compressing |
| UNSUPPORTED_FORMAT | Critical | "Format {ext} is not supported for ingestion" | Reject; list supported formats in message |
| NO_CONVERTER_TOOL | Critical | "No converter tool available for {format}" | Reject; admin must register converter tool |
| CONVERT_TIMEOUT | Critical | "Conversion timed out after {timeout}s" | Reject; no partial result; suggest smaller file |
| NO_DRAWIO_TOOL | Critical | "No draw.io conversion tool available" | Reject; admin must install draw.io CLI |
| DRAWIO_PARSE_FAILED | Critical | "Failed to parse draw.io XML: {reason}" | Reject; log XML for debugging |
| OCR_SERVICE_UNAVAILABLE | Warning | "OCR service unavailable; attempting VLM fallback" | Continue to VLM; log warning |
| OCR_TIMEOUT | Warning | "OCR timed out after {timeout}s; attempting VLM fallback" | Continue to VLM; log warning |
| VLM_UNAVAILABLE | Critical | "VLM service unavailable; OCR result used" / "Both OCR and VLM unavailable" | If OCR succeeded: use OCR; else reject with `EXTRACTION_FAILED` |
| VLM_TIMEOUT | Critical | "VLM description timed out after {timeout}s" | If OCR succeeded: use OCR; else reject |
| EXTRACTION_FAILED | Critical | "Both OCR and VLM failed to extract content" | Reject; no KB entry |
| EMPTY_EXTRACTION | Critical | "Converter returned empty content" | Reject; no KB entry |
| QUARANTINE_REJECTED | Critical | "Content rejected by security quarantine" | Reject; audit log; no KB entry |
| MASKING_FAILED | Critical | "Content masking failed; ingestion aborted" | Reject; audit log; no KB entry |
| INDEXING_FAILED | Critical | "Failed to index content into vector store" | Reject; audit log; no KB entry; retryable |
| IDEMPOTENT_REINGEST | Info | "File already ingested with same content (hash match)" | Return existing entry_id; no duplicate |

### 9.2 Notification Requirements

| Event | Who is Notified | Channel | Timing |
|-------|-----------------|---------|--------|
| QUARANTINE_REJECTED | Security Reviewer | In-app alert + audit log | Immediate |
| MASKING_FAILED (fail-closed) | Security Reviewer | In-app alert + audit log | Immediate |
| Repeated CONVERT_TIMEOUT | System Admin | Log aggregation alert | Batch (hourly) |
| VLM_UNAVAILABLE (fallback used) | System Admin | Log aggregation alert | Batch (daily) |
| High error rate (>5%) | System Admin | Monitoring alert | Immediate |

---

## 10. Testing Considerations

### 10.1 Test Scenarios

| ID | Scenario | Input | Expected Output | Priority |
|----|----------|-------|-----------------|----------|
| TC-001 | Ingest text .pdf via ConvertToolResolver | `documents/sample.pdf` (text-based) | KB entry with extracted markdown; provenance.method="convert-tool" | High |
| TC-002 | Ingest .png via ConvertToolResolver | `documents/diagram.png` | KB entry with OCR text; provenance.method="convert-tool" | High |
| TC-003 | Ingest .docx via ConvertToolResolver | `documents/report.docx` | KB entry with document text; provenance.method="convert-tool" | High |
| TC-004 | Ingest .pptx via ConvertToolResolver | `documents/slides.pptx` | KB entry with slide text; provenance.method="convert-tool" | High |
| TC-005 | Ingest .xlsx via ConvertToolResolver | `documents/data.xlsx` | KB entry with sheet data as markdown; provenance.method="convert-tool" | High |
| TC-006 | Ingest .drawio with nodes/edges/groups | `documents/arch.drawio` (real repo file) | KB entry with node labels + edges + groups; provenance.method="drawio-parse" | High |
| TC-007 | Ingest scanned PDF → OCR success | Scanned PDF fixture (clear text) | KB entry with OCR text; provenance.method="ocr-liteparse"; confidence ≥ 0.6 | High |
| TC-008 | Ingest scanned PDF → OCR insufficient → VLM fallback | Scanned PDF fixture (low quality/noisy) | KB entry with VLM description; provenance.method="vlm-description" | High |
| TC-009 | Ingest scanned PDF → both OCR & VLM fail | Corrupted/unreadable PDF | Error `EXTRACTION_FAILED`; no KB entry | High |
| TC-010 | File size limit enforcement | 60 MB file (limit 50 MB) | Error `FILE_TOO_LARGE`; no KB entry | High |
| TC-011 | Path safety violation | Path outside workspace | Error `PATH_UNSAFE`; audit log | High |
| TC-012 | Unsupported format | `.zip` file | Error `UNSUPPORTED_FORMAT`; no KB entry | High |
| TC-013 | Empty extraction handling | Valid format but empty content | Error `EMPTY_EXTRACTION`; no KB entry | High |
| TC-014 | Quarantine rejection | File with malicious content pattern | Error `QUARANTINE_REJECTED`; audit log | High |
| TC-015 | Masking fail-closed | File with detected credentials | Error `MASKING_FAILED`; no secrets in vectors | High |
| TC-016 | Idempotent re-ingest | Same file, same content | Returns existing entry_id; no duplicate | High |
| TC-017 | Re-ingest with modified content | Same file, different content | New entry version; graph link to previous | Medium |
| TC-018 | Concurrent ingestions | 10 parallel `mem_ingest_file` calls | All succeed; no race conditions | Medium |
| TC-019 | Convert timeout | Slow converter (mocked >30s) | Error `CONVERT_TIMEOUT` | Medium |
| TC-020 | OCR timeout → VLM fallback | LiteParse delayed >30s | VLM fallback used; provenance.method="vlm-description" | Medium |
| TC-021 | VLM timeout | VLM delayed >60s | Error `VLM_TIMEOUT` (if OCR also failed) | Medium |
| TC-022 | Structured argv enforcement | Attempt shell metacharacters in path | Error `INVALID_ARGV`; no execution | High |
| TC-023 | Draw.io with embedded images | `.drawio` with embedded PNG | Embedded images extracted → OCR/VLM → appended | Medium |
| TC-024 | Provenance completeness | Any multimodal ingestion | All 7 provenance fields non-null | High |
| TC-025 | Content hash idempotency | Re-ingest with identical content | Same content_hash; existing entry returned | High |

**Evidence Requirement (AC-G.9, DoD):** All test results with real-run evidence stored under `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/`.

---

## 11. Appendix

### 11.1 Diagrams

| Diagram | File |
|---------|------|
| System Context | `diagrams/system-context.drawio` |
| ER Diagram | `diagrams/er-diagram.drawio` |
| Activity Diagram - Ingestion Pipeline | `diagrams/activity-ingestion.drawio` |
| Data Flow Diagram | `diagrams/data-flow.drawio` |

### 11.2 Change Log from BRD

| Item | BRD Reference | FSD Clarification/Deviation |
|------|---------------|------------------------------|
| FormatClassifier .drawio handling | BRD §1.3 #2: ".drawio currently falls into binary with no dedicated converter" | FSD adds dedicated `DrawIOParser` path triggered by extension detection |
| OCR/VLM decision thresholds | BRD §3.3 BR-G3: "OCR first; VLM fallback when insufficient" | FSD quantifies: min 50 chars, min 0.6 confidence (configurable) |
| Provenance extraction_result_ref | BRD §3.6: "Pointer/summary of OCR/VLM output (masked)" | FSD specifies format: "{length} chars, hash={sha256:...}" |
| Tool discovery mechanism | BRD §1.3 #1: ConvertToolResolver uses dynamic tools | FSD explicitly specifies `find_tools` + `execute_dynamic_tool` pattern |
| Wave 1 pipeline wiring | BRD §1.3 #4: Refactored to `ingest-file-pipeline.ts` | FSD designs against new pipeline structure (not pre-refactor `crud-ingest-file.ts`) |

### 11.3 Data Migration Specification

**Not Applicable** — This is a new feature adding columns/tables. No existing data migration required. New `MultimodalProvenance` table created empty.

### 11.4 Open Issues

| # | Issue | Owner | Target Date | Status |
|---|-------|-------|-------------|--------|
| OI-1 | Confirm LiteParse service health endpoint for pre-flight check | SA / DevOps | 2026-12-24 | Open |
| OI-2 | Define VLM prompt template for consistent descriptions | SA | 2026-12-24 | Open |
| OI-3 | Identify real scanned PDF test fixture (repo has none) | QA / SM | 2026-12-26 | Open |
| OI-4 | Validate draw.io CLI availability in CI/CD environment | DevOps | 2026-12-26 | Open |
| OI-5 | Determine default `maxFileSizeBytes` for production (50 MB proposed) | SM / Security | 2026-12-24 | Open |
| OI-6 | Confirm `SA4E-460` and `SA4E-463` Jira close-out before Wave 5 implementation | SM | 2026-12-23 | Open |

### 11.5 Configuration Reference

| Config Key | Default | Description | Scope |
|------------|---------|-------------|-------|
| maxFileSizeBytes | 52428800 (50 MB) | Maximum file size for ingestion | Project |
| convertTimeoutMs | 30000 | Converter execution timeout | Project |
| ocrTimeoutMs | 30000 | LiteParse OCR timeout | Project |
| vlmTimeoutMs | 60000 | VLM description timeout | Project |
| minOcrChars | 50 | Minimum OCR text length to accept | Project |
| minOcrConfidence | 0.6 | Minimum OCR confidence to accept | Project |
| quarantineEnabled | true | Enable quarantine gate (must be true in prod) | Global |
| maskingFailClosed | true | B-19 fail-closed mode | Global |
| supportedBinaryExtensions | [".pdf", ".png", ".docx", ".pptx", ".xlsx", ".drawio"] | Extensions routed to binary path | Global |

---

*End of FSD v1.1 — SA4E-473. Next: SM review → SA TDD → DEV Implementation → QA STP/STC.*

## Addendum 2026-12-24 — hành vi chức năng as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Cấu hình người dùng thấy: kbRag.multimodalMaxBytes 20000000, multimodalConvertTimeoutMs 30000, multimodalOcrMinChars 20, multimodalVlmEnabled (bật); trạng thái kbRagStatus.ocrProviderStatus.
- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).
- Hướng dẫn người dùng (ảnh thật từ bản build): `UG.md`.

![screenshot-config-kbrag-multimodal.png](diagrams/screenshot-config-kbrag-multimodal.png)

![screenshot-config-kbrag-status.png](diagrams/screenshot-config-kbrag-status.png)

