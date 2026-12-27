# Technical Design Document (TDD)
## SDLC-Agents-4-Enterprise — SA4E-473: Multimodal KB Ingest: OCR/VLM descriptions for .drawio / PNG / PDF scan + provenance

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-473` (Story, id `14361`) |
| Title | [P2] Multimodal KB Ingest: OCR/VLM mô tả cho .drawio / PNG / PDF scan + provenance |
| Parent Epic | `SA4E-459` — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening |
| Wave | **5** (with `SA4E-472` + `SA4E-474`; D44: 1 wave = 1 document set) |
| Author | SA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — awaiting SM review |
| Related BRD | `documents/SA4E-473/BRD.md` |
| Related FSD | `documents/SA4E-473/FSD.md` |
| Structure | D44 single-ticket TDD per SM brief: §1–§11 per `documents/templates/TDD-TEMPLATE.md` |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | SA Agent | Initial TDD from BRD v1.0 + FSD v1.1; code evidence re-verified 2026-12-22 |

---

## 1. Introduction

### 1.1 Purpose

This Technical Design Document (TDD) specifies the technical implementation of **SA4E-473: Multimodal KB Ingest**, which extends the code-intel Knowledge Base (KB) beyond markdown/text so that knowledge locked in non-text artefacts — draw.io diagrams (`.drawio`), images (`.png`), scanned PDFs, and Office documents (`.docx`, `.pptx`, `.xlsx`) — becomes ingestible, embeddable, searchable, and citable.

This is the **Multimodal RAG** story of Epic `SA4E-459` (item 7 of the epic's 7-RAG-type assessment: currently 🔴 not present in the KB, while the code side is at Hybrid + Graph + Agentic level).

### 1.2 Scope

**In Scope (from BRD §3.1, FSD §1.2, Jira verbatim):**

| # | Scope Item | Technical Meaning |
|---|------------|-------------------|
| S1 | Wire existing binary ingest (`.pdf` text+scan, `.png`, `.docx`, `.pptx`, `.xlsx`) through `ConvertToolResolver` into Wave 1 chunk+embed pipeline (`SA4E-460`) | Connect existing resolver to Wave 1 pipeline; no new converter |
| S2 | `.drawio` support: convert XML to text descriptions (node labels, edges, groups) using existing draw.io tooling | Diagram text extraction preserving node labels + edge relationships (+ groups) |
| S3 | Scanned PDF: OCR via LiteParse first; VLM description as fallback when OCR insufficient | Two-tier extraction: OCR first, VLM fallback |
| S4 | Mandatory provenance per multimodal entry: source, media type, extraction method, fetched_at, content_hash | Provenance contract (see §4.2) |
| S5 | Text-first strategy: describe media as text, embed text (no image vectors); document limitations | Text-first decision D1; limitation note required |
| S6 | Guardrails: binary = untrusted → must pass Wave 1 quarantine/sanitize (`SA4E-463`); file size limits; convert timeout; structured argv (no shell strings) | Security gates + resource limits |
| S7 | Unsupported content → explicit error, never empty entry | Fail-loudly decision D5 |

**Out of Scope (from BRD §3.2, FSD §1.2):**

| # | Out of Scope | Note |
|---|--------------|------|
| X1 | Image embedding / CLIP / ColPali | Text-first solution (D1); documented limitation. Reconsideration requires epic-level decision + reindex rules |
| X2 | URL / web ingest | Owned by `SA4E-478` (AC1.8 deferral, Wave 1 BRD §1.2.2) — never folded into this ticket |
| X3 | Complex-layout PDFs requiring specialized layout models | Explicit Jira exclusion |
| X4 | New user-facing UI | Backend/tool-driven; any UI requires separate UI spec + real-screenshot evidence |
| X5 | Rewrite of Wave 0'/Wave 1 primitives | Reuse or compatible extension only (`EmbeddingService`, `KbVectorStore`, `fuseRankedList/RRFMerger`, `BudgetAllocator`, `TokenBudgetManager`, `IsolationLayer`, path-safety, sandbox, masking detectors) |
| X6 | Production `sa4e_db` writes, version bump/tag/merge/push/VSIX | Release constraint — version stays `1.56.0` |

### 1.3 Design Principles & Constraints

| Principle | Description | Source |
|-----------|-------------|--------|
| **Connect, do not rewrite** | Reuse `ConvertToolResolver`, LiteParse, Wave 1 chunk/embed + quarantine/mask/audit machinery | BRD D2; IMPLEMENTATION_PLAN §2.2 |
| **Text-first indexing** | OCR/VLM/drawio→text produce textual descriptions chunked/embedded as text. No image vectors. | BRD D1; FSD §8 |
| **Security gates inherited** | Every multimodal artefact passes Wave 1 quarantine/sanitize (`SA4E-463`) + B-19 masking + B-22 audit. Binary files are untrusted content. | BRD D3; AC-G.5 |
| **Provenance mandatory** | Source, media type, extraction method, fetched_at, content_hash on every multimodal entry. | BRD D4; AC-G.4 |
| **Fail loudly** | Unsupported type / oversize / empty extraction → explicit error; never silent empty entry. | BRD D5; AC-G.6, AC-G.7 |
| **Code standards** | ≤200 lines/file, ≤20 SLOC/function, SOLID, separate models | AGENTS.md |
| **Real evidence** | Evidence under `documents/KB-RAG-PIPELINE/evidence/phase-2-multimodal/`; `npm run build` + `npm run test:unit` + `npm run lint:lines` green | BRD K5; DoD |
| **Local-first** | Embedding stays ONNX local (384-dim multilingual MiniLM); VLM/OCR usage must never make KB embedding depend on remote LLM health | BRD K8 |

### 1.4 Technology Stack

| Layer | Technology | Version/Detail |
|-------|------------|----------------|
| Runtime | Node.js | ≥20 (ESM) |
| HTTP Server | Hono | Mounted at `/api/v1` |
| Database | PostgreSQL (prod) / SQLite (dev/test) | pgvector for HNSW ANN; better-sqlite3 / WASM SQLite |
| ORM/Query | Raw SQL via `DatabaseAdapter` abstraction | No ORM |
| Embedding | ONNX Runtime + multilingual MiniLM (384-dim) | Local, no remote calls |
| OCR | LiteParse FastAPI service (`@llamaindex/liteparse`) | Existing, runs via Node subprocess |
| VLM | MCP dynamic tool discovery (`find_tools` + `execute_dynamic_tool`) | Provider-agnostic |
| Draw.io | draw.io CLI / tooling via MCP dynamic tools | Existing tooling |
| Binary → Markdown | `ConvertToolResolver` via MCP dynamic tools | Existing (`markdown-exporter` family) |
| Path Safety | `isPathSafe`, `isWithinRoot`, `resolveWithinWorkspace` | Existing (`shared/path-safety.ts`) |
| Sandbox/Argv | `buildArgVector` rejects `SHELL_METACHARS_FORBIDDEN` | Existing (`engine/security/sandbox.ts`) |
| Masking | `PiiDetector`, `CredentialDetector`, `ContentMasker` | Existing (`masking/` module) |
| Quarantine | `QuarantineService`, `TrustTierClassifier`, `GovernedMasker` | Existing (`security/` module, Wave 1) |
| Audit | `GovernedAuditWriter`, `ActorResolver` | Existing (`security/` module, B-22) |
| Chunking | `Chunker`, `BodyExtractor`, `GovernedChunkIngest` | Existing (`chunking/` module, Wave 1) |
| Testing | vitest (unit/integration), fast-check (PBT) | Existing |

### 1.5 References

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-473/BRD.md` |
| FSD | `documents/SA4E-473/FSD.md` |
| Epic BRD | `documents/SA4E-459/BRD.md` |
| Wave 1 Dossier | `documents/SA4E-460/` (BRD, FSD, TDD, TEST-REPORT, SECURITY-*, RUN-LOG) |
| Wave Registry | `documents/KB-RAG-PIPELINE/STATUS.json` (Wave 5 entries: 472/473/474 + dependsOn) |
| Implementation Plan | `documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md` §2.2 (reuse list) |
| Verified Code Evidence | BRD §1.3 table (file:line, re-verified 2026-12-22) |
| TDD Template | `documents/templates/TDD-TEMPLATE.md` |

---

## 2. System Architecture

### 2.1 High-Level Architecture

```mermaid
graph TB
    subgraph "External Actors"
        U[Knowledge Worker / Agent]
        A[AI Agent (SDLC Pipeline)]
        S[Security Reviewer / Auditor]
    end

    subgraph "SA4E-473 Multimodal KB Ingest System"
        direction TB
        
        subgraph "Entry Point"
            MPI[mem_ingest_file MCP Tool]
        end
        
        subgraph "Classification & Routing"
            FC[FormatClassifier]
            DR[Direct Read Path\nmarkdown/text]
            BP[Binary Path Detection]
        end
        
        subgraph "Conversion Layer (NEW)"
            CTR[ConvertToolResolver\n.pdf .png .docx .pptx .xlsx]
            DIP[DrawIOParser\n.drawio → XML → Text]
            OVL[OcrVlmService\nOCR → VLM Fallback]
        end
        
        subgraph "Security Gates (Wave 1 - REUSED)"
            QS[QuarantineService\nSA4E-463]
            GM[GovernedMasker B-19\nPII/Credential Masking]
        end
        
        subgraph "Indexing Pipeline (Wave 1 - REUSED)"
            IFP[IngestFilePipeline\nchunk + embed + index]
            GA[GovernedAudit B-22]
        end
        
        subgraph "Storage"
            VS[KB Vector Store\nONNX 384-dim]
            GS[Graph Store\nNodes/Edges]
            PROV[MultimodalProvenance Table\nNEW]
        end
    end

    subgraph "External Systems"
        LP[LiteParse FastAPI Service\nOCR]
        DT[Draw.io CLI / Tooling\nXML Export]
        MCP[MCP Tool Orchestration\nDynamic Tool Discovery]
        VLM[VLM Provider\nDescription Fallback]
    end

    U --> MPI
    A --> MPI
    S -.-> GA
    
    MPI --> FC
    FC --> DR
    FC --> BP
    
    BP --> CTR
    BP --> DIP
    BP --> OVL
    
    DR --> QS
    CTR --> QS
    DIP --> QS
    OVL --> QS
    
    QS --> GM
    GM --> IFP
    IFP --> VS
    IFP --> GS
    IFP --> PROV
    IFP --> GA
    
    CTR -.-> MCP
    CTR -.-> LP
    DIP -.-> DT
    DIP -.-> MCP
    OVL -.-> LP
    OVL -.-> VLM
    OVL -.-> MCP
```

### 2.2 Component Responsibilities

| Component | Location | Responsibility | Reused/New |
|-----------|----------|----------------|------------|
| **mem_ingest_file** | `dispatchers/crud-ingest-file.ts` | MCP tool entry point, path resolution, validation, wiring | Reused (Wave 1 refactor) |
| **FormatClassifier** | `ingest/FormatClassifier.ts` | Classifies input as markdown/text/binary; routes binary to converters | Reused (existing) |
| **ConvertToolResolver** | `ingest/ConvertToolResolver.ts` | Converts binary Office/image files → markdown via dynamic tool discovery | Reused (existing) |
| **DrawIOParser** | `ingest/DrawIOParser.ts` | **NEW** — Parses `.drawio` XML → structured text (node labels, edges, groups) | **New** |
| **OcrVlmService** | `ingest/OcrVlmService.ts` | **NEW** — Orchestrates OCR (LiteParse) → VLM fallback for scanned PDFs/images | **New** |
| **QuarantineService** | `security/QuarantineService.ts` | Wave 1 gate: holds untrusted binary content until checks pass | Reused (SA4E-463) |
| **GovernedMasker** | `security/GovernedMasker.ts` | B-19 masking: PII/Credential detection + masking before embedding (fail-closed) | Reused (Wave 1) |
| **IngestFilePipeline** | `dispatchers/ingest-file-pipeline.ts` | Per-chunk embedding, 384-dim ONNX, chunk metadata, graph wiring | Reused (SA4E-460) |
| **GovernedAudit** | `security/governed-audit.ts` | Actor-attributed audit trail on every ingest | Reused (SA4E-463, B-22) |
| **MultimodalProvenance** | `repositories/ProvenanceRepository.ts` | **NEW** — Persists provenance metadata per KB entry | **New** |

### 2.3 Data Flow

```mermaid
sequenceDiagram
    participant User as Knowledge Worker / Agent
    participant MPI as mem_ingest_file Tool
    participant FC as FormatClassifier
    participant CTR as ConvertToolResolver
    participant DIP as DrawIOParser
    participant OVL as OcrVlmService
    participant LP as LiteParse Service
    participant VLM as VLM Provider
    participant QS as QuarantineService
    participant GM as GovernedMasker
    participant IFP as IngestFilePipeline
    participant PROV as ProvenanceRepository
    participant GA as GovernedAudit

    User->>MPI: mem_ingest_file({file_path})
    MPI->>MPI: Path safety (isPathSafe, resolveWithinWorkspace)
    MPI->>MPI: File size check (maxFileSizeBytes)
    MPI->>FC: classifyFormat(filePath)
    FC-->>MPI: markdown | text | binary
    
    alt markdown/text
        MPI->>MPI: Direct read file
    else binary (.pdf, .png, .docx, .pptx, .xlsx)
        MPI->>CTR: resolve({filePath, ext})
        CTR->>MCP: find_tools("convert {ext} to markdown")
        MCP-->>CTR: ToolDescriptor[]
        CTR->>MCP: execute_dynamic_tool(tool, {filePath, timeoutMs})
        MCP-->>CTR: markdown text
        CTR-->>MPI: ConvertResult {markdown, toolName}
    else binary (.drawio)
        MPI->>DIP: parse(filePath)
        DIP->>MCP: find_tools("drawio export xml")
        MCP-->>DIP: ToolDescriptor[]
        DIP->>MCP: execute_dynamic_tool(tool, {filePath, format: "xml"})
        MCP-->>DIP: XML content
        DIP->>DIP: Parse XML: nodes (vertex=1), edges (edge=1), groups
        DIP->>DIP: Format as markdown description
        DIP-->>MPI: DiagramParseResult {markdown, nodeCount, edgeCount, groupCount}
    else binary (scanned .pdf, .png)
        MPI->>OVL: extract(filePath)
        OVL->>LP: POST /ocr {filePath, ocrEnabled, language}
        LP-->>OVL: {text, confidence, language, pageCount}
        alt OCR sufficient (len>=50, conf>=0.6)
            OVL-->>MPI: OcrVlmResult {text, method: "ocr-liteparse", confidence}
        else OCR insufficient
            OVL->>MCP: find_tools("vlm describe image")
            MCP-->>OVL: ToolDescriptor[]
            OVL->>MCP: execute_dynamic_tool(vlm, {filePath, prompt, timeoutMs})
            MCP-->>OVL: description text
            OVL-->>MPI: OcrVlmResult {text, method: "vlm-description", vlmModel}
        end
    end
    
    MPI->>MPI: Validate non-empty extraction
    MPI->>MPI: Build provenance (source, media_type, extraction_method, fetched_at, content_hash, actor, project_id)
    MPI->>PROV: checkIdempotency(source, project_id, content_hash)
    alt Idempotent match
        PROV-->>MPI: existing entry_id
        MPI->>GA: log reingest audit
        MPI-->>User: successResult(existingEntryId, provenance)
    else New content
        MPI->>QS: quarantine(extractedText, provenance)
        QS-->>MPI: QuarantineHoldResult {status}
        alt Quarantine rejected
            MPI->>GA: log quarantine rejected
            MPI-->>User: error(QUARANTINE_REJECTED)
        else Quarantine passed
            MPI->>GM: maskForStorage(extractedText)
            GM-->>MPI: MaskResult {maskedText, findings}
            alt Masking fail-closed
                MPI->>GA: log masking failed
                MPI-->>User: error(MASKING_FAILED)
            else Masking ok
                MPI->>IFP: process(maskedText, provenance)
                IFP-->>MPI: PipelineResult {entryId, chunkCount}
                MPI->>PROV: createProvenance(entryId, provenance)
                MPI->>GA: log ingest audit
                MPI-->>User: successResult(entryId, provenance)
            end
        end
    end
```

### 2.4 Deployment Architecture

```mermaid
graph TB
    subgraph "Production (sa4e_db - zero-write on vector/KB)"
        PG[(PostgreSQL + pgvector)]
        HNSW[HNSW ANN Index]
    end

    subgraph "UAT (sa4e_db_uat - test/verify)"
        PG_UAT[(PostgreSQL + pgvector)]
        HNSW_UAT[HNSW ANN Index]
    end

    subgraph "Development / Test"
        SQLITE[(SQLite / WASM SQLite)]
        MEM[In-Memory Vector Store]
    end

    subgraph "Services"
        BE[Backend Hono Server\n:3000 /api/v1]
        FASTAPI[LiteParse FastAPI\n:8000 /ocr]
        MCP_SRV[MCP Orchestration Server\n:9181]
    end

    BE --> PG_UAT
    BE --> FASTAPI
    BE --> MCP_SRV
    FASTAPI --> PG_UAT
    
    style PG fill:#FFEBEE,stroke:#C62828
    style PG_UAT fill:#E8F5E9,stroke:#2E7D32
    style SQLITE fill:#E3F2FD,stroke:#1565C0
```

> **Note**: Production `sa4e_db` is zero-write on vector/KB data until final User deploy approval (BRD §1.2 Release constraints). All Wave 5 verification occurs on `sa4e_db_uat`.

---

## 3. Detailed Design

### 3.1 New Components

#### 3.1.1 DrawIOParser

**File:** `backend/src/modules/memory/ingest/DrawIOParser.ts`

**Purpose:** Parse `.drawio` XML into structured text descriptions preserving node labels, edge relationships, and group hierarchies.

**Interface:**

```typescript
export interface DiagramNode {
  id: string;
  label: string;
  geometry?: { x: number; y: number; width: number; height: number };
  parent?: string;  // group parent id
}

export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface DiagramGroup {
  id: string;
  label: string;
  children: string[];  // node ids
}

export interface DiagramParseResult {
  markdown: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: DiagramGroup[];
  nodeCount: number;
  edgeCount: number;
  groupCount: number;
  hasEmbeddedImages: boolean;
  embeddedImageRefs: string[];  // base64 or file refs for OCR/VLM fallback
}

export interface DrawIOParser {
  parse(filePath: string): Promise<DiagramParseResult>;
}
```

**Implementation Strategy:**

1. **Tool Discovery:** Use `find_tools("drawio export xml")` to discover draw.io CLI/tooling via MCP
2. **XML Export:** Execute tool with `execute_dynamic_tool(toolName, { filePath, format: "xml" })`
3. **XML Parsing:** Parse `<mxCell>` elements:
   - **Nodes:** `vertex="1"` → extract `value` (label), `id`, `geometry`, `parent`
   - **Edges:** `edge="1"` → extract `source`, `target`, `value` (label)
   - **Groups:** `parent` references → build hierarchy
4. **Markdown Formatting:**
   ```markdown
   # Diagram: {filename}
   
   ## Nodes ({nodeCount})
   - {id}: {label}
   
   ## Edges ({edgeCount})
   - {source} → {target}: {label}
   
   ## Groups ({groupCount})
   - {groupLabel}: {childLabels}
   ```
5. **Embedded Images:** Detect `<mxCell>` with `image` attribute or base64 data → extract refs for OCR/VLM fallback (EF-1 in FSD §3.2)

**Error Handling:**
- Tool not found → `NO_DRAWIO_TOOL`
- Export fails / invalid XML → `DRAWIO_PARSE_FAILED`
- Empty diagram (no nodes/edges) → Warning + entry with "Empty diagram" note (AF-3)

**Configuration:** None (uses defaults from MCP tool discovery)

---

#### 3.1.2 OcrVlmService

**File:** `backend/src/modules/memory/ingest/OcrVlmService.ts`

**Purpose:** Orchestrate OCR (LiteParse) → VLM fallback for scanned PDFs and images.

**Interface:**

```typescript
export interface OcrResult {
  text: string;
  confidence: number;  // 0.0 - 1.0
  language: string;
  pageCount: number;
}

export interface OcrVlmResult {
  text: string;
  method: "ocr-liteparse" | "vlm-description";
  confidence: number | null;
  language: string | null;
  vlmModel: string | null;
  pageCount: number;
}

export interface OcrVlmService {
  extract(filePath: string, ext: string): Promise<OcrVlmResult>;
  isScannedFormat(ext: string): boolean;
}
```

**Implementation Strategy:**

1. **Format Detection:** `.pdf` and `.png` (and other image extensions) route here when classified as binary but not in `ConvertToolResolver` binary list
2. **OCR First (LiteParse):**
   - Call LiteParse FastAPI `/ocr` endpoint via HTTP (or via existing `LiteParseService` if exposed as module)
   - Request: `{ filePath, ocrEnabled: true, ocrLanguage: "eng", dpi: 120 }`
   - Response: `{ text, confidence, language, pageCount }`
3. **Quality Gate:**
   - If `text.length >= config.minOcrChars (default 50)` AND `confidence >= config.minOcrConfidence (default 0.6)` → Accept OCR
   - Else → Log warning, proceed to VLM fallback
4. **VLM Fallback:**
   - `find_tools("vlm describe image")` → discover VLM tool
   - `execute_dynamic_tool(vlmTool, { filePath, prompt: "Describe this document/image in detail for knowledge base indexing", timeoutMs: config.vlmTimeoutMs })`
   - Use VLM description as extracted text
5. **Provenance:** Record actual method used (`ocr-liteparse` or `vlm-description`), OCR confidence, VLM model identifier

**Error Handling:**
- LiteParse unavailable (health check fail) → Skip to VLM directly; provenance.method="vlm-description"; log warning (AF-1)
- OCR timeout (config.ocrTimeoutMs, default 30s) → Treat as OCR failure → VLM fallback (EF-1)
- VLM tool not found → `VLM_UNAVAILABLE`
- VLM timeout (config.vlmTimeoutMs, default 60s) → `VLM_TIMEOUT` (if OCR also failed) (EF-2)
- Both OCR and VLM return empty → `EMPTY_EXTRACTION` (AF-3)
- Mixed PDF (text + scanned pages) → Extract text pages directly + OCR scanned pages → combine (EF-3)

**Configuration:**

| Parameter | Default | Description |
|-----------|---------|-------------|
| `ocrTimeoutMs` | 30,000 | LiteParse OCR timeout |
| `vlmTimeoutMs` | 60,000 | VLM description timeout |
| `minOcrChars` | 50 | Minimum OCR text length to accept |
| `minOcrConfidence` | 0.6 | Minimum OCR confidence to accept |
| `ocrLanguage` | "eng" | Default OCR language |

---

#### 3.1.3 ProvenanceRepository

**File:** `backend/src/modules/memory/repositories/ProvenanceRepository.ts`

**Purpose:** Persist and query multimodal provenance metadata per KB entry.

**Interface:**

```typescript
export interface MultimodalProvenance {
  id: number;
  kbEntryId: number;
  source: string;
  mediaType: "diagram" | "image" | "pdf-text" | "pdf-scan" | "office-doc" | "spreadsheet";
  extractionMethod: "convert-tool" | "drawio-parse" | "ocr-liteparse" | "vlm-description" | "direct";
  extractionResultRef: string | null;  // "{length} chars, hash={sha256:...}"
  fetchedAt: string;  // ISO 8601
  contentHash: string;  // SHA-256 of extracted text
  actor: string;
  projectId: string;
  toolVersions: Record<string, string> | null;  // { converter, ocr, vlm }
  // Diagram-specific
  diagramNodes?: number;
  diagramEdges?: number;
  diagramGroups?: number;
  hasEmbeddedImages?: boolean;
  // OCR/VLM-specific
  ocrConfidence?: number;
  ocrLanguage?: string;
  vlmModel?: string;
  vlmPromptHash?: string;
}

export interface ProvenanceRepository {
  create(provenance: Omit<MultimodalProvenance, "id">): Promise<number>;
  findByEntryId(kbEntryId: number): Promise<MultimodalProvenance | null>;
  findBySourceAndHash(source: string, projectId: string, contentHash: string): Promise<MultimodalProvenance | null>;
  findByProject(projectId: string, limit: number, offset: number): Promise<MultimodalProvenance[]>;
}
```

**Implementation:**
- Uses `DatabaseAdapter` abstraction (works with both PostgreSQL and SQLite)
- Table: `multimodal_provenance` (see §4.2 for DDL)
- Idempotency check: `findBySourceAndHash` implements BR-G9

---

### 3.2 Extended Components

#### 3.2.1 FormatClassifier Extension

**File:** `backend/src/modules/memory/ingest/FormatClassifier.ts` (extend)

**Changes:**
- Add `.drawio` to binary extensions (already classified as binary, but needs explicit detection for routing)
- Add `isDrawioFormat(input: ClassifyInput): boolean` helper
- Add `isScannedFormat(input: ClassifyInput): boolean` helper for OCR/VLM routing

```typescript
// Extended helpers
export const DRAWIO_EXTS = new Set(['.drawio']);
export const SCANNED_FORMAT_EXTS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp', '.tiff']);

export function isDrawioFormat(input: ClassifyInput): boolean {
  return DRAWIO_EXTS.has(normalizeExt(input.filePath, input.ext));
}

export function isScannedFormat(input: ClassifyInput): boolean {
  const ext = normalizeExt(input.filePath, input.ext);
  return SCANNED_FORMAT_EXTS.has(ext);
}

export function isBinaryConverterFormat(input: ClassifyInput): boolean {
  const ext = normalizeExt(input.filePath, input.ext);
  return BINARY_CONVERTER_EXTS.has(ext);
}

const BINARY_CONVERTER_EXTS = new Set(['.pdf', '.png', '.docx', '.pptx', '.xlsx']);
```

#### 3.2.2 ConvertToolResolver Integration

**File:** `backend/src/modules/memory/ingest/ConvertToolResolver.ts` (unchanged — already supports required formats)

**Note:** The existing `buildQuery` function already handles:
- `.pdf` → "convert pdf to markdown"
- `.png` → "convert image OCR to markdown" (uses image OCR path)
- `.docx`/.doc → "convert docx word document to markdown"
- `.pptx`/.ppt → "convert powerpoint slides to markdown"
- `.xlsx`/.xls → "convert excel spreadsheet to markdown"

No changes needed — just ensure the binary format list in `helpers.ts` includes these extensions.

#### 3.2.3 IngestFilePipeline Integration

**File:** `backend/src/modules/memory/dispatchers/ingest-file-pipeline.ts` (minimal changes)

The pipeline already accepts extracted text and provenance. We need to:
1. Pass `MultimodalProvenance` data through to `ingestProjectFileChunks`
2. Ensure `ProvenanceRepository.create()` is called after successful ingestion
3. Include diagram/OCR/VLM specific metadata in provenance

#### 3.2.4 CrudIngestFile Handler

**File:** `backend/src/modules/memory/dispatchers/crud-ingest-file.ts` (extend)

The handler currently wires `runIngestFile`. We need to:
1. Inject `DrawIOParser` and `OcrVlmService` instances
2. Extend `readFileContent` in `helpers.ts` to route `.drawio` and scanned formats to new parsers
3. Build provenance object and call `ProvenanceRepository`

**Updated `readFileContent` logic (in `helpers.ts`):**

```typescript
export async function readFileContent(
  a: Record<string, unknown>, filePath: string, workspace: string, 
  resolver?: ConvertToolResolver,
  drawioParser?: DrawIOParser,
  ocrVlmService?: OcrVlmService,
): Promise<ReadOutcome> {
  const format = classifyFormat({ filePath });
  const providedContent = a.content as string | undefined;
  const contentBase64 = a.content_base64 as string | undefined;

  if (format === 'markdown' || format === 'text') {
    // ... existing direct read logic
  } else if (contentBase64?.trim() || providedContent?.trim()) {
    // ... existing provided content logic
  } else {
    const resolved = resolvePath(filePath, workspace);
    if (!resolved || !fs.existsSync(resolved)) {
      return { ok: false, response: unconvertibleMessage(filePath, 'no-tool') };
    }
    
    const ext = normalizeExt(filePath);
    
    // NEW: Draw.io path
    if (isDrawioFormat({ filePath })) {
      if (!drawioParser) return { ok: false, response: unconvertibleMessage(filePath, 'no-drawio-tool') };
      try {
        const result = await drawioParser.parse(resolved);
        return { ok: true, text: result.markdown, diagramMeta: result };
      } catch (err) {
        return { ok: false, response: unconvertibleMessage(filePath, `drawio-parse-failed: ${err.message}`) };
      }
    }
    
    // NEW: Scanned PDF/Image OCR/VLM path
    if (isScannedFormat({ filePath })) {
      if (!ocrVlmService) return { ok: false, response: unconvertibleMessage(filePath, 'no-ocr-vlm-service') };
      try {
        const result = await ocrVlmService.extract(resolved, ext);
        return { ok: true, text: result.text, ocrVlmMeta: result };
      } catch (err) {
        return { ok: false, response: unconvertibleMessage(filePath, `extraction-failed: ${err.message}`) };
      }
    }
    
    // EXISTING: ConvertToolResolver path for .pdf, .png, .docx, .pptx, .xlsx
    if (!resolver) return { ok: false, response: unconvertibleMessage(filePath, 'no-tool') };
    const res = await resolver.resolve({ filePath: resolved, ext });
    if (!res.ok) return { ok: false, response: unconvertibleMessage(filePath, res.reason) };
    return { ok: true, text: res.markdown };
  }
}
```

---

### 3.3 Core Ingestion Logic (Updated)

**File:** `backend/src/modules/memory/dispatchers/ingest-file-pipeline.ts` (extend `runIngestFile`)

```typescript
export async function runIngestFile(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, workspace: string,
  a: Args, opts: IngestFileOptions,
): Promise<string> {
  const path = resolveIngestFilePath(a, workspace, opts.pathResolver);
  if (path.error) return path.error;
  
  // Read with multimodal support
  const content = await readFileContent(a, path.filePath, path.effectiveRoot, 
    opts.resolver, opts.drawioParser, opts.ocrVlmService);
  if (!content.ok) return content.response;
  
  await deleteStaleIngestFileData(engine, scopeCtx, path.filePath);
  const record = await insertIngestFile(engine, scopeCtx, workspace, a, path.filePath, content.text);
  
  // Build provenance with multimodal metadata
  const provenance = buildProvenance(record, path.filePath, content);
  
  // Idempotency check
  const existing = await opts.provenanceRepo?.findBySourceAndHash(
    provenance.source, provenance.projectId, provenance.contentHash
  );
  if (existing) {
    await auditReingest(engine, scopeCtx, a, existing.id, provenance);
    return JSON.stringify({ status: 'ingested', entries: 1, file: path.filePath, entryId: existing.id, idempotent: true });
  }
  
  await enrichIngestFile(engine, record, opts);
  await finishIngestFile(engine, scopeCtx, a, path.filePath, record, provenance, opts.provenanceRepo);
  
  return JSON.stringify({ status: 'ingested', entries: 1, file: path.filePath, entryId: record.id });
}
```

---

### 3.4 Error Code Mapping

All error codes from FSD §9.1 mapped to structured error responses:

| Error Code | HTTP Status | User Message | Trigger |
|------------|-------------|--------------|---------|
| `PATH_UNSAFE` | 400 | "File path is outside allowed workspace roots" | `isPathSafe` fails |
| `FILE_NOT_FOUND` | 404 | "File not found: {path}" | File doesn't exist |
| `FILE_TOO_LARGE` | 413 | "File size {size} bytes exceeds limit {limit} bytes" | Size > `maxFileSizeBytes` |
| `UNSUPPORTED_FORMAT` | 415 | "Format {ext} is not supported for ingestion" | Extension not in supported list |
| `NO_CONVERTER_TOOL` | 503 | "No converter tool available for {format}" | `find_tools` returns empty |
| `CONVERT_TIMEOUT` | 408 | "Conversion timed out after {timeout}s" | Converter > 30s |
| `NO_DRAWIO_TOOL` | 503 | "No draw.io conversion tool available" | `find_tools("drawio")` empty |
| `DRAWIO_PARSE_FAILED` | 422 | "Failed to parse draw.io XML: {reason}" | Export/parse error |
| `OCR_SERVICE_UNAVAILABLE` | 503 | "OCR service unavailable; attempting VLM fallback" | LiteParse health check fails |
| `OCR_TIMEOUT` | 408 | "OCR timed out after {timeout}s; attempting VLM fallback" | LiteParse > 30s |
| `VLM_UNAVAILABLE` | 503 | "VLM service unavailable; OCR result used" / "Both unavailable" | VLM tool not found |
| `VLM_TIMEOUT` | 408 | "VLM description timed out after {timeout}s" | VLM > 60s |
| `EXTRACTION_FAILED` | 422 | "Both OCR and VLM failed to extract content" | Both paths failed |
| `EMPTY_EXTRACTION` | 422 | "Converter returned empty content" | Empty/whitespace result |
| `QUARANTINE_REJECTED` | 403 | "Content rejected by security quarantine" | `QuarantineService` rejects |
| `MASKING_FAILED` | 403 | "Content masking failed; ingestion aborted" | B-19 fail-closed |
| `INDEXING_FAILED` | 500 | "Failed to index content into vector store" | Embedding/vector store error |
| `IDEMPOTENT_REINGEST` | 200 | "File already ingested with same content (hash match)" | Hash match found |

---

### 3.5 Configuration

**File:** `backend/src/config/multimodal-ingest.ts` (NEW)

```typescript
export interface MultimodalIngestConfig {
  maxFileSizeBytes: number;        // 52,428,800 (50 MB)
  convertTimeoutMs: number;        // 30,000
  ocrTimeoutMs: number;            // 30,000
  vlmTimeoutMs: number;            // 60,000
  minOcrChars: number;             // 50
  minOcrConfidence: number;        // 0.6
  ocrLanguage: string;             // "eng"
  quarantineEnabled: boolean;      // true
  maskingFailClosed: boolean;      // true
  supportedBinaryExtensions: string[];  // [".pdf", ".png", ".docx", ".pptx", ".xlsx", ".drawio"]
  supportedImageExtensions: string[];   // [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tiff"]
  drawioExtensions: string[];      // [".drawio"]
}

export const defaultMultimodalIngestConfig: MultimodalIngestConfig = {
  maxFileSizeBytes: 52_428_800,
  convertTimeoutMs: 30_000,
  ocrTimeoutMs: 30_000,
  vlmTimeoutMs: 60_000,
  minOcrChars: 50,
  minOcrConfidence: 0.6,
  ocrLanguage: "eng",
  quarantineEnabled: true,
  maskingFailClosed: true,
  supportedBinaryExtensions: [".pdf", ".png", ".docx", ".pptx", ".xlsx", ".drawio"],
  supportedImageExtensions: [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tiff"],
  drawioExtensions: [".drawio"],
};
```

---

## 4. Data Design

### 4.1 Database Schema (DDL)

#### 4.1.1 New Table: multimodal_provenance

**PostgreSQL:**

```sql
-- Migration: 021-add-multimodal-provenance (next version after 020)
CREATE TABLE IF NOT EXISTS multimodal_provenance (
  id SERIAL PRIMARY KEY,
  kb_entry_id INTEGER NOT NULL UNIQUE,
  source TEXT NOT NULL,
  media_type TEXT NOT NULL,
  extraction_method TEXT NOT NULL,
  extraction_result_ref TEXT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  content_hash TEXT NOT NULL,
  actor TEXT NOT NULL,
  project_id TEXT NOT NULL,
  tool_versions JSONB,
  -- Diagram-specific
  diagram_nodes INTEGER,
  diagram_edges INTEGER,
  diagram_groups INTEGER,
  has_embedded_images BOOLEAN DEFAULT FALSE,
  -- OCR/VLM-specific
  ocr_confidence NUMERIC(3,2),
  ocr_language TEXT,
  vlm_model TEXT,
  vlm_prompt_hash TEXT,
  page_count INTEGER,
  -- Constraints
  CONSTRAINT fk_mmp_entry FOREIGN KEY (kb_entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  CONSTRAINT ck_mmp_media_type CHECK (media_type IN ('diagram', 'image', 'pdf-text', 'pdf-scan', 'office-doc', 'spreadsheet')),
  CONSTRAINT ck_mmp_extraction_method CHECK (extraction_method IN ('convert-tool', 'drawio-parse', 'ocr-liteparse', 'vlm-description', 'direct')),
  CONSTRAINT ck_mmp_content_hash CHECK (char_length(content_hash) = 64),
  CONSTRAINT ck_mmp_ocr_confidence CHECK (ocr_confidence IS NULL OR (ocr_confidence >= 0 AND ocr_confidence <= 1)),
  CONSTRAINT ck_mmp_diagram_nodes CHECK (diagram_nodes IS NULL OR diagram_nodes >= 0),
  CONSTRAINT ck_mmp_diagram_edges CHECK (diagram_edges IS NULL OR diagram_edges >= 0),
  CONSTRAINT ck_mmp_diagram_groups CHECK (diagram_groups IS NULL OR diagram_groups >= 0)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_mmp_entry ON multimodal_provenance(kb_entry_id);
CREATE INDEX IF NOT EXISTS idx_mmp_source_project ON multimodal_provenance(source, project_id);
CREATE INDEX IF NOT EXISTS idx_mmp_content_hash ON multimodal_provenance(content_hash);
CREATE INDEX IF NOT EXISTS idx_mmp_media_type ON multimodal_provenance(media_type);
CREATE INDEX IF NOT EXISTS idx_mmp_fetched_at ON multimodal_provenance(fetched_at DESC);
```

**SQLite:**

```sql
CREATE TABLE IF NOT EXISTS multimodal_provenance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kb_entry_id INTEGER NOT NULL UNIQUE,
  source TEXT NOT NULL,
  media_type TEXT NOT NULL,
  extraction_method TEXT NOT NULL,
  extraction_result_ref TEXT,
  fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
  content_hash TEXT NOT NULL,
  actor TEXT NOT NULL,
  project_id TEXT NOT NULL,
  tool_versions TEXT,  -- JSON string
  diagram_nodes INTEGER,
  diagram_edges INTEGER,
  diagram_groups INTEGER,
  has_embedded_images INTEGER DEFAULT 0,
  ocr_confidence REAL,
  ocr_language TEXT,
  vlm_model TEXT,
  vlm_prompt_hash TEXT,
  page_count INTEGER,
  FOREIGN KEY (kb_entry_id) REFERENCES knowledge_entries(id) ON DELETE CASCADE,
  CHECK (media_type IN ('diagram', 'image', 'pdf-text', 'pdf-scan', 'office-doc', 'spreadsheet')),
  CHECK (extraction_method IN ('convert-tool', 'drawio-parse', 'ocr-liteparse', 'vlm-description', 'direct')),
  CHECK (length(content_hash) = 64),
  CHECK (ocr_confidence IS NULL OR (ocr_confidence >= 0 AND ocr_confidence <= 1)),
  CHECK (diagram_nodes IS NULL OR diagram_nodes >= 0),
  CHECK (diagram_edges IS NULL OR diagram_edges >= 0),
  CHECK (diagram_groups IS NULL OR diagram_groups >= 0),
  CHECK (has_embedded_images IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_mmp_entry ON multimodal_provenance(kb_entry_id);
CREATE INDEX IF NOT EXISTS idx_mmp_source_project ON multimodal_provenance(source, project_id);
CREATE INDEX IF NOT EXISTS idx_mmp_content_hash ON multimodal_provenance(content_hash);
CREATE INDEX IF NOT EXISTS idx_mmp_media_type ON multimodal_provenance(media_type);
CREATE INDEX IF NOT EXISTS idx_mmp_fetched_at ON multimodal_provenance(fetched_at DESC);
```

#### 4.1.2 Extended Table: knowledge_entries (add provenance link)

The `knowledge_entries` table already exists. The 1:1 relationship to `multimodal_provenance` is via `kb_entry_id` FK. No schema change needed for `knowledge_entries`.

#### 4.1.3 Existing Tables (Reused - No Changes)

| Table | Purpose | Source |
|-------|---------|--------|
| `knowledge_entries` | Main KB entry (content, summary, source, etc.) | Wave 0/1 |
| `knowledge_chunk` | Chunked content with embeddings | SA4E-460 (migration 010) |
| `knowledge_chunk_vector` | Vector embeddings (384-dim) | SA4E-460/467 |
| `knowledge_quarantine` | Quarantine holds (entry + chunk level) | SA4E-463 (migration 010) |
| `memory_audit` | B-22 governed audit trail | SA4E-463 |
| `kb_schema_ledger` | Migration version tracking | SA4E-460 |

---

### 4.2 Entity Relationship Diagram

```mermaid
erDiagram
    KNOWLEDGE_ENTRIES ||--|| MULTIMODAL_PROVENANCE : "has"
    KNOWLEDGE_ENTRIES ||--|| KNOWLEDGE_QUARANTINE : "quarantined"
    KNOWLEDGE_ENTRIES ||--o{ KNOWLEDGE_CHUNK : "chunked into"
    KNOWLEDGE_ENTRIES ||--o{ MEMORY_AUDIT : "audited"
    KNOWLEDGE_CHUNK ||--|| KNOWLEDGE_CHUNK_VECTOR : "has embedding"
    KNOWLEDGE_CHUNK }|--|| KNOWLEDGE_QUARANTINE : "chunk-level hold"
    KNOWLEDGE_ENTRIES }|--|| PROJECT : "belongs to"

    KNOWLEDGE_ENTRIES {
        int id PK
        int project_id FK
        text source
        text content
        text content_hash
        int chunk_count
        int vector_dim
        timestamp created_at
        timestamp updated_at
    }

    MULTIMODAL_PROVENANCE {
        int id PK
        int kb_entry_id FK,UK
        text source
        enum media_type
        enum extraction_method
        text extraction_result_ref
        timestamp fetched_at
        text content_hash
        text actor
        text project_id
        jsonb tool_versions
        int diagram_nodes
        int diagram_edges
        int diagram_groups
        boolean has_embedded_images
        numeric ocr_confidence
        text ocr_language
        text vlm_model
        text vlm_prompt_hash
        int page_count
    }

    KNOWLEDGE_QUARANTINE {
        int id PK
        int entry_id FK
        int chunk_id FK
        text project_id
        enum state
        text reason_code
        text reason_detail
        enum trust_tier
        text actor
        text actor_source
        timestamp created_at
        text reviewed_by
        timestamp reviewed_at
        enum resolution
    }

    KNOWLEDGE_CHUNK {
        int id PK
        int entry_id FK
        text source_file_path
        int chunk_index
        int token_count
        text content_hash
        timestamp ingested_at
        text type
        text tier
        text scope
        text project_id
        text actor
        text actor_source
        enum trust_tier
        enum quarantine_state
        boolean masked
        text body
    }

    KNOWLEDGE_CHUNK_VECTOR {
        int chunk_id PK,FK
        vector(384) embedding
        text model
        int dimensions
        text content_hash
        text backend_kind
        boolean needs_reindex
        text provenance_source
        text provenance_confidence
        timestamp embedded_at
        text actor
        text actor_source
    }

    MEMORY_AUDIT {
        int id PK
        int entry_id FK
        text project_id
        text actor
        enum action
        enum result
        jsonb details
        timestamp timestamp
    }

    PROJECT {
        uuid id PK
        text name
        enum scope
        timestamp created_at
    }
```

---

### 4.3 Query Patterns & Index Strategy

| Query | Index | Rationale |
|-------|-------|-----------|
| Find provenance by KB entry | `idx_mmp_entry (kb_entry_id)` | PK/FK lookup, 1:1 |
| Idempotency check: source + project + content_hash | `idx_mmp_source_project (source, project_id)` + `idx_mmp_content_hash` | Composite for uniqueness |
| List multimodal entries by project | `idx_mmp_source_project` | Project-scoped listing |
| Filter by media type | `idx_mmp_media_type` | Dashboard/analytics |
| Time-range queries (fetched_at) | `idx_mmp_fetched_at` | Audit/recent ingests |
| Quarantine open holds by project | `idx_kq_project_state (project_id, state)` | Existing (migration 010) |
| Chunk vectors by model | `idx_kcv_model` | Existing (migration 010) |
| HNSW ANN search | `idx_kcv_embedding_hnsw` | Existing (migration 010) |

---

### 4.4 Migration Plan

**Migration Version:** 021 (next after 020-add-knowledge-chunk-project-id)

**File:** `backend/src/modules/memory/migrations/021-add-multimodal-provenance.ts`

**Steps:**
1. `CREATE TABLE multimodal_provenance` (PostgreSQL + SQLite)
2. Create indexes
3. No backfill needed (new table, empty initially)
4. Add to `kb_schema_ledger` with checksum

**Rollback:** Not supported (forward-only migrations per TDD §4.5). `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` applies.

---

### 4.5 Data Volume Estimates

| Metric | Estimate | Basis |
|--------|----------|-------|
| Multimodal entries per project | 10,000 - 100,000 | Diagrams, scans, Office docs |
| Provenance rows per project | Same as entries | 1:1 with KB entry |
| Storage per provenance row | ~2 KB | JSONB tool_versions + text fields |
| Total provenance storage (100K entries) | ~200 MB | Acceptable |
| Chunk count increase | +20-30% | Diagrams produce fewer chunks; scans produce more |

---

## 5. Interface Design

### 5.1 MCP Tool: mem_ingest_file (Extended)

**Tool Name:** `mem_ingest_file`

**Input Schema:**

```json
{
  "type": "object",
  "properties": {
    "file_path": { "type": "string", "description": "Workspace-relative path to file" },
    "project_id": { "type": "string", "description": "Project scope (optional, defaults to current)" },
    "tags": { "type": "array", "items": { "type": "string" }, "description": "Optional tags for categorization" },
    "actor": { "type": "string", "description": "Explicit actor identity (optional, derived from session)" },
    "base_dir": { "type": "string", "description": "Base directory for path resolution (SA4E-394)" },
    "workspace_root": { "type": "string", "description": "Workspace root for cross-worktree resolution" }
  },
  "required": ["file_path"]
}
```

**Output Schema (Success):**

```json
{
  "type": "object",
  "properties": {
    "success": { "type": "boolean", "const": true },
    "entry_id": { "type": "number", "description": "KB entry identifier" },
    "idempotent": { "type": "boolean", "description": "True if re-ingest with same content" },
    "provenance": {
      "type": "object",
      "properties": {
        "source": { "type": "string" },
        "media_type": { "type": "string", "enum": ["diagram", "image", "pdf-text", "pdf-scan", "office-doc", "spreadsheet"] },
        "extraction_method": { "type": "string", "enum": ["convert-tool", "drawio-parse", "ocr-liteparse", "vlm-description", "direct"] },
        "extraction_result_ref": { "type": "string" },
        "fetched_at": { "type": "string", "format": "date-time" },
        "content_hash": { "type": "string" },
        "actor": { "type": "string" },
        "project_id": { "type": "string" },
        "tool_versions": { "type": "object" },
        "diagram_nodes": { "type": "integer" },
        "diagram_edges": { "type": "integer" },
        "diagram_groups": { "type": "integer" },
        "has_embedded_images": { "type": "boolean" },
        "ocr_confidence": { "type": "number" },
        "ocr_language": { "type": "string" },
        "vlm_model": { "type": "string" },
        "vlm_prompt_hash": { "type": "string" },
        "page_count": { "type": "integer" }
      },
      "required": ["source", "media_type", "extraction_method", "fetched_at", "content_hash", "actor", "project_id"]
    }
  }
}
```

**Output Schema (Error):**

```json
{
  "type": "object",
  "properties": {
    "success": { "type": "boolean", "const": false },
    "error": {
      "type": "object",
      "properties": {
        "code": { "type": "string", "enum": ["PATH_UNSAFE", "FILE_NOT_FOUND", "FILE_TOO_LARGE", "UNSUPPORTED_FORMAT", "NO_CONVERTER_TOOL", "CONVERT_TIMEOUT", "NO_DRAWIO_TOOL", "DRAWIO_PARSE_FAILED", "OCR_SERVICE_UNAVAILABLE", "OCR_TIMEOUT", "VLM_UNAVAILABLE", "VLM_TIMEOUT", "EXTRACTION_FAILED", "EMPTY_EXTRACTION", "QUARANTINE_REJECTED", "MASKING_FAILED", "INDEXING_FAILED"] },
        "message": { "type": "string" },
        "reason": { "type": "string" }
      },
      "required": ["code", "message"]
    }
  }
}
```

**Example Request:**

```json
{
  "file_path": "documents/SA4E-473/diagrams/architecture.drawio",
  "project_id": "proj-123",
  "tags": ["architecture", "multimodal"]
}
```

**Example Success Response:**

```json
{
  "success": true,
  "entry_id": 456,
  "idempotent": false,
  "provenance": {
    "source": "documents/SA4E-473/diagrams/architecture.drawio",
    "media_type": "diagram",
    "extraction_method": "drawio-parse",
    "extraction_result_ref": "1247 chars, hash=sha256:a1b2c3...",
    "fetched_at": "2026-12-22T14:30:00+07:00",
    "content_hash": "sha256:a1b2c3d4e5f6...",
    "actor": "user-789",
    "project_id": "proj-123",
    "tool_versions": { "drawio": "24.7.3" },
    "diagram_nodes": 15,
    "diagram_edges": 18,
    "diagram_groups": 3,
    "has_embedded_images": false
  }
}
```

---

### 5.2 Internal Interfaces

#### 5.2.1 DrawIOParser

```typescript
// backend/src/modules/memory/ingest/DrawIOParser.ts
export interface DrawIOParser {
  parse(filePath: string): Promise<DiagramParseResult>;
}
```

#### 5.2.2 OcrVlmService

```typescript
// backend/src/modules/memory/ingest/OcrVlmService.ts
export interface OcrVlmService {
  extract(filePath: string, ext: string): Promise<OcrVlmResult>;
  isScannedFormat(ext: string): boolean;
}
```

#### 5.2.3 ProvenanceRepository

```typescript
// backend/src/modules/memory/repositories/ProvenanceRepository.ts
export interface ProvenanceRepository {
  create(provenance: Omit<MultimodalProvenance, "id">): Promise<number>;
  findByEntryId(kbEntryId: number): Promise<MultimodalProvenance | null>;
  findBySourceAndHash(source: string, projectId: string, contentHash: string): Promise<MultimodalProvenance | null>;
  findByProject(projectId: string, limit: number, offset: number): Promise<MultimodalProvenance[]>;
}
```

---

### 5.3 External Integrations

#### 5.3.1 LiteParse FastAPI Service (OCR)

| Attribute | Value |
|-----------|-------|
| **Endpoint** | `POST /ocr` (or `/parse` with `ocr_enabled=true`) |
| **Protocol** | HTTP/JSON |
| **Auth** | Internal service-to-service (no external auth) |
| **Request** | `{ file_path, ocr_enabled: true, ocr_language: "eng", dpi: 120 }` |
| **Response** | `{ ok: true, text, confidence, language, page_count }` |
| **Timeout** | 30s (configurable via `ocrTimeoutMs`) |
| **Health Check** | `GET /health` → `{ status: "ok" }` |

#### 5.3.2 VLM Provider (MCP Dynamic Tool)

| Attribute | Value |
|-----------|-------|
| **Discovery** | `find_tools("vlm describe image")` |
| **Execution** | `execute_dynamic_tool(toolName, { filePath, prompt, timeoutMs })` |
| **Prompt Template** | "Describe this document/image in detail for knowledge base indexing" |
| **Timeout** | 60s (configurable via `vlmTimeoutMs`) |
| **Response** | `{ description, model }` |

#### 5.3.3 Draw.io CLI / Tooling (MCP Dynamic Tool)

| Attribute | Value |
|-----------|-------|
| **Discovery** | `find_tools("drawio export xml")` |
| **Execution** | `execute_dynamic_tool(toolName, { filePath, format: "xml" })` |
| **Response** | XML string (`<mxfile>...`) |
| **Timeout** | 30s (uses `convertTimeoutMs`) |

#### 5.3.4 ConvertToolResolver (MCP Dynamic Tool)

| Attribute | Value |
|-----------|-------|
| **Discovery** | `find_tools("convert {ext} to markdown")` |
| **Execution** | `execute_dynamic_tool(toolName, { uri, path, filePath })` |
| **Timeout** | 30s (configurable via `convertTimeoutMs`) |
| **Structured Argv** | `buildArgVector` rejects `SHELL_METACHARS_FORBIDDEN` |

---

## 6. Security Design

### 6.1 Threat Model

| Threat | Vector | Mitigation |
|--------|--------|------------|
| Prompt injection via OCR text | Scanned PDF/image with malicious instructions | QuarantineService sanitizes + GovernedMasker masks before embed |
| Data poisoning via drawio labels | `.drawio` with malicious node/edge labels | Quarantine gate on ALL binary paths (BR-G5) |
| Secret leakage | PII/credentials in extracted text | B-19 fail-closed masking (GovernedMasker) |
| Path traversal | Malicious `file_path` with `../` | `isPathSafe`, `resolveWithinWorkspace`, `symlinkEscape` |
| Shell injection | Converter tool argv with metacharacters | `buildArgVector` rejects `SHELL_METACHARS_FORBIDDEN` |
| Resource exhaustion | Large files / slow converters | `maxFileSizeBytes` (50 MB), `convertTimeoutMs` (30s) |
| KB pollution | Empty/low-quality entries | Explicit error on empty extraction (AC-G.7), quality gates |

### 6.2 Security Gates (Inherited from Wave 1)

```mermaid
graph LR
    A[Binary File Ingested] --> B[QuarantineService.quarantine]
    B --> C{Trust Tier}
    C -->|trusted| D[GovernedMasker.mask]
    C -->|unverified| D
    C -->|suspicious| E[Block / Review]
    D --> F{Fail Closed?}
    F -->|yes| G[Abort: MASKING_FAILED]
    F -->|no| H[IngestFilePipeline: chunk+embed]
    H --> I[GovernedAudit.log]
```

**Gate Order (NON-NEGOTIABLE):**
1. **Path Safety** — `isPathSafe`, `resolveWithinWorkspace`, `symlinkEscape`
2. **Size Limit** — `maxFileSizeBytes` (50 MB default)
3. **Format Classification** — `FormatClassifier`
4. **Conversion/Extraction** — Structured argv, timeouts
5. **Quarantine** — `QuarantineService.quarantine()` (NO BYPASS for binary)
6. **Masking (B-19)** — `GovernedMasker.maskForStorage()` (FAIL CLOSED)
7. **Chunk + Embed** — `IngestFilePipeline` (text-only)
8. **Audit (B-22)** — `GovernedAudit.log()`

### 6.3 Data Classification & Handling

| Data | Classification | Storage | Masking |
|------|----------------|---------|---------|
| Extracted text content | Internal | KB Vector Store | Yes (B-19) |
| Provenance metadata | Internal | `multimodal_provenance` | No (no secrets) |
| Quarantine decisions | Confidential | `knowledge_quarantine` | Reason detail masked |
| Masking records (PII/creds) | Restricted | `knowledge_chunk.masked` + findings | N/A (already masked) |
| Audit records (B-22) | Confidential | `memory_audit` | Actor attributed |
| Source binary files | Restricted | **Never stored in KB** | N/A |

### 6.4 Input Validation

| Input | Validation |
|-------|------------|
| `file_path` | Workspace-relative, `isPathSafe`, `resolveWithinWorkspace`, exists |
| `file_path` size | ≤ `maxFileSizeBytes` (stat before read) |
| `file_path` extension | In `supportedBinaryExtensions` or markdown/text list |
| Converter argv | `buildArgVector` — rejects `SHELL_METACHARS_FORBIDDEN` |
| Tool timeouts | Hard limits: convert 30s, OCR 30s, VLM 60s |

---

## 7. Deployment Design

### 7.1 Environment Configuration

| Environment | Database | Vector Store | LiteParse | MCP Server | Write Policy |
|-------------|----------|--------------|-----------|------------|--------------|
| **Development** | SQLite (WASM/file) | In-memory / SQLite vec0 | Local FastAPI | Local orchestration | Read/Write |
| **Test (CI)** | SQLite (WASM) | In-memory | Mock / Testcontainer | Test orchestration | Read/Write |
| **UAT** | `sa4e_db_uat` (PostgreSQL + pgvector) | pgvector HNSW | UAT FastAPI | UAT MCP | Read/Write (verified) |
| **Production** | `sa4e_db` (PostgreSQL + pgvector) | pgvector HNSW | Prod FastAPI | Prod MCP | **Zero-write on vector/KB** until deploy approval |

### 7.2 Deployment Steps

1. **Database Migration:** Run migration 021 (`multimodal_provenance` table) on UAT → verify → prod (with approval)
2. **Backend Deploy:** Deploy updated `backend/src/` with new components
3. **LiteParse Deploy:** Ensure LiteParse FastAPI service is running and healthy
4. **MCP Tools:** Register/verify converter tools, draw.io tooling, VLM tools in MCP orchestration
5. **Config:** Set `multimodal-ingest` config (env vars or config file)
6. **Smoke Test:** Run `mem_ingest_file` on test fixtures per format
7. **UAT Verification:** Full test suite on `sa4e_db_uat` with real files
8. **Production Approval:** Explicit User deploy approval (BRD §1.2)

### 7.3 Feature Flags

| Flag | Default | Purpose |
|------|---------|---------|
| `multimodal.ingest.enabled` | `true` | Global toggle for multimodal ingestion |
| `multimodal.quarantine.enabled` | `true` | Quarantine gate (must be true in prod) |
| `multimodal.masking.fail_closed` | `true` | B-19 fail-closed (must be true in prod) |
| `multimodal.ocr.enabled` | `true` | OCR path (LiteParse) |
| `multimodal.vlm.enabled` | `true` | VLM fallback path |
| `multimodal.drawio.enabled` | `true` | Draw.io parser path |

### 7.4 Rollback Plan

| Scenario | Action |
|----------|--------|
| Migration 021 fails | Migration is forward-only; fix forward with migration 022 |
| Backend deploy breaks ingestion | Revert backend image; `multimodal_provenance` table remains (harmless) |
| LiteParse unavailable | VLM fallback activates; set `multimodal.ocr.enabled=false` |
| VLM unavailable | OCR-only mode; set `multimodal.vlm.enabled=false` |
| Draw.io tool missing | `.drawio` ingestion returns `NO_DRAWIO_TOOL`; other formats unaffected |

---

## 8. Operational Design

### 8.1 Logging Standards

**Logger:** `pino` (structured JSON)

**Log Levels:**
- `error`: Failures requiring action (QUARANTINE_REJECTED, MASKING_FAILED, INDEXING_FAILED)
- `warn`: Degraded paths (OCR fallback to VLM, empty diagram, unparseable elements)
- `info`: Successful ingestion, provenance created, idempotent re-ingest
- `debug`: Tool discovery, converter execution, XML parsing details

**Structured Fields (every log):**
```json
{
  "level": "info",
  "time": "2026-12-22T14:30:00.123Z",
  "component": "MultimodalIngest",
  "operation": "ingest_file",
  "file_path": "documents/arch.drawio",
  "project_id": "proj-123",
  "actor": "user-789",
  "trace_id": "abc-123",
  "duration_ms": 1250,
  "format": "drawio",
  "extraction_method": "drawio-parse",
  "result": "success"
}
```

### 8.2 Metrics to Collect

| Metric | Type | Labels | Target |
|--------|------|--------|--------|
| `ingest_duration_ms` | Histogram | format, extraction_method, result | p95 ≤ 5s (doc), ≤ 15s (OCR), ≤ 30s (VLM) |
| `ingest_total` | Counter | format, result | — |
| `ingest_errors` | Counter | error_code | — |
| `quarantine_rejections` | Counter | reason_code | 0 in prod |
| `masking_fail_closed` | Counter | — | 0 in prod |
| `idempotent_reingests` | Counter | — | — |
| `converter_tool_latency_ms` | Histogram | tool_name | p95 ≤ 25s |
| `ocr_latency_ms` | Histogram | — | p95 ≤ 25s |
| `vlm_latency_ms` | Histogram | model | p95 ≤ 50s |

### 8.3 Health Checks

| Check | Endpoint | Expected |
|-------|----------|----------|
| Backend KB API | `GET /api/v1/health` | 200, `{ status: "ok", kb: "connected" }` |
| LiteParse Service | `GET /health` | 200, `{ status: "ok" }` |
| MCP Orchestration | `tools/list` | Returns `find_tools`, `execute_dynamic_tool` |
| Draw.io Tool | `find_tools("drawio")` | Returns ≥1 tool |
| VLM Tool | `find_tools("vlm describe")` | Returns ≥1 tool (if VLM enabled) |
| Converter Tools | `find_tools("convert pdf")` | Returns ≥1 tool per format |

### 8.4 Alerting Thresholds

| Alert | Condition | Severity | Channel |
|-------|-----------|----------|---------|
| QUARANTINE_REJECTED spike | >5/min | Critical | PagerDuty + Slack |
| MASKING_FAILED (fail-closed) | Any occurrence | Critical | PagerDuty + Slack |
| High error rate | >5% of ingests fail | Warning | Slack |
| Converter timeout rate | >10% of conversions | Warning | Slack |
| VLM fallback rate | >20% of OCR attempts | Info | Slack (daily digest) |
| LiteParse health down | Health check fails | Critical | PagerDuty |

### 8.5 Audit Retention

| Record Type | Retention | Legal Basis |
|-------------|-----------|-------------|
| Ingestion audit (B-22) | 3 years | Security compliance |
| Quarantine decisions | 3 years | Security compliance |
| Masking records (B-19) | 3 years | Privacy compliance |
| Provenance metadata | 3 years | Audit traceability |
| Performance logs | 1 year | Operational |

---

## 9. Testing Strategy

### 9.1 Test Architecture (E2E)

```mermaid
graph TB
    subgraph "Test Layers"
        UT[Unit Tests\nvitest + fast-check]
        IT[Integration Tests\nvitest + real DB]
        E2E_API[E2E API Tests\nmem_ingest_file via MCP]
        E2E_UI[E2E UI Tests\nPlaywright - N/A for this ticket]
    end
    
    subgraph "Test Fixtures"
        REAL_DRAWIO[Real .drawio files\nfrom repo]
        REAL_PDF_TEXT[Text PDF fixtures]
        REAL_PDF_SCAN[Scanned PDF fixtures\n(need QA/SM to provide)]
        REAL_IMAGES[PNG/JPG fixtures]
        REAL_OFFICE[DOCX/PPTX/XLSX fixtures]
    end
    
    UT --> |mocks| DRAWIO_PARSER[DrawIOParser]
    UT --> |mocks| OCR_VLM[OcrVlmService]
    UT --> |mocks| PROV_REPO[ProvenanceRepository]
    
    IT --> |real DB| SQLITE[(SQLite)]
    IT --> |real| CONVERTER[ConvertToolResolver]
    
    E2E_API --> |real MCP| BACKEND[Backend Server]
    BACKEND --> LITEPARSE[LiteParse FastAPI]
    BACKEND --> MCP_TOOLS[MCP Tools]
    BACKEND --> PG_UAT[(sa4e_db_uat)]
    
    REAL_DRAWIO --> E2E_API
    REAL_PDF_SCAN --> E2E_API
    REAL_OFFICE --> E2E_API
```

### 9.2 Test Structure (backend/tests/)

| Test Type | Location | Pattern |
|-----------|----------|---------|
| Unit | `backend/src/modules/memory/ingest/__tests__/` | `*.test.ts` |
| Integration | `backend/tests/integration/` | `*.it.test.ts` |
| E2E-API | `backend/tests/e2e/` | `*.e2e.test.ts` |

### 9.3 Reusable Test Components

From existing codebase (`backend/tests/e2e/setup/`):

- **Server startup/shutdown** — Shared Hono test server
- **Database fixtures** — SQLite in-memory / PostgreSQL test containers
- **Auth helpers** — JWT token generation for test actors
- **MCP tool invocation** — `execute_dynamic_tool` wrappers
- **Assertion helpers** — Provenance validation, chunk verification

### 9.4 E2E-API Test Design for SA4E-473

**File:** `backend/tests/e2e/multimodal-ingest.e2e.test.ts`

**Test Cases (from FSD §10.1):**

| Test ID | Scenario | Key Assertions |
|---------|----------|----------------|
| `T-ACG.1-pdf-text` | Ingest text PDF via ConvertToolResolver | Entry created, provenance.method="convert-tool", chunks > 0 |
| `T-ACG.1-png` | Ingest PNG via ConvertToolResolver | Entry created, provenance.method="convert-tool" |
| `T-ACG.1-docx` | Ingest DOCX via ConvertToolResolver | Entry created, provenance.method="convert-tool" |
| `T-ACG.1-pptx` | Ingest PPTX via ConvertToolResolver | Entry created, provenance.method="convert-tool" |
| `T-ACG.1-xlsx` | Ingest XLSX via ConvertToolResolver | Entry created, provenance.method="convert-tool" |
| `T-ACG.2-drawio-repo-files` | Ingest real repo .drawio files | Node labels + edges extracted, provenance.method="drawio-parse" |
| `T-ACG.3-pdf-scan-ocr` | Scanned PDF → OCR success | provenance.method="ocr-liteparse", confidence ≥ 0.6 |
| `T-ACG.3-pdf-scan-vlm-fallback` | Scanned PDF → OCR insufficient → VLM | provenance.method="vlm-description", vlm_model recorded |
| `T-ACG.4-provenance-fields` | Any multimodal ingest | All 7 provenance fields non-null |
| `T-ACG.5-quarantine-gate` | Binary passes quarantine | Quarantine record created, status="passed" |
| `T-ACG.5-no-bypass-paths` | No binary bypasses quarantine | All binary paths invoke QuarantineService |
| `T-ACG.6-size-limit` | 60 MB file (limit 50 MB) | Error FILE_TOO_LARGE |
| `T-ACG.6-convert-timeout` | Slow converter (>30s mocked) | Error CONVERT_TIMEOUT |
| `T-ACG.6-structured-argv` | Shell metacharacters in path | Error INVALID_ARGV |
| `T-ACG.7-unsupported-format` | .zip file | Error UNSUPPORTED_FORMAT |
| `T-ACG.7-no-empty-entry` | Valid format but empty content | Error EMPTY_EXTRACTION |
| `T-ACG.8-chunk-from-text` | Chunks from extracted text | Chunk content = masked text, not raw bytes |
| `T-ACG.9-suite-<format>` | Per-format test suite | All pass with real evidence |

**Auth Setup:** Generate admin JWT via test helper for `mem_ingest_file` calls.

**Data Cleanup:** Truncate `knowledge_entries`, `multimodal_provenance`, `knowledge_quarantine`, `knowledge_chunk`, `knowledge_chunk_vector` after each test suite.

---

### 9.5 Unit Test Design

**Files:**
- `backend/src/modules/memory/ingest/__tests__/DrawIOParser.test.ts`
- `backend/src/modules/memory/ingest/__tests__/OcrVlmService.test.ts`
- `backend/src/modules/memory/repositories/__tests__/ProvenanceRepository.test.ts`
- `backend/src/modules/memory/ingest/__tests__/FormatClassifier.pbt.test.ts` (extend)

**PBT (Property-Based Testing):** Use `fast-check` for:
- Draw.io XML parsing with various node/edge/group combinations
- OCR/VLM decision boundary (confidence/length thresholds)
- Provenance idempotency (same source+hash = same entry)

---

## 10. Migration & Rollback

### 10.1 Migration 021: Add Multimodal Provenance Table

**File:** `backend/src/modules/memory/migrations/021-add-multimodal-provenance.ts`

```typescript
export const MIGRATION_VERSION = 21;
export const MIGRATION_NAME = 'add_multimodal_provenance';

export const POSTGRES_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS multimodal_provenance ( ... )`,  -- See §4.1.1
  `CREATE INDEX IF NOT EXISTS idx_mmp_entry ON multimodal_provenance(kb_entry_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_source_project ON multimodal_provenance(source, project_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_content_hash ON multimodal_provenance(content_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_media_type ON multimodal_provenance(media_type)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_fetched_at ON multimodal_provenance(fetched_at DESC)`,
];

export const SQLITE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS multimodal_provenance ( ... )`,  -- See §4.1.1
  `CREATE INDEX IF NOT EXISTS idx_mmp_entry ON multimodal_provenance(kb_entry_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_source_project ON multimodal_provenance(source, project_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_content_hash ON multimodal_provenance(content_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_media_type ON multimodal_provenance(media_type)`,
  `CREATE INDEX IF NOT EXISTS idx_mmp_fetched_at ON multimodal_provenance(fetched_at DESC)`,
];
```

### 10.2 Migration Execution

```bash
# UAT
npm run db:migrate -- --env=uat --target-version=21

# Production (after approval)
npm run db:migrate -- --env=prod --target-version=21
```

### 10.3 Rollback Procedure

**Forward-only migrations** (per project standard). No down migrations.

| Issue | Resolution |
|-------|------------|
| Migration 021 fails | Fix forward with migration 022 (add missing column/index) |
| Schema mismatch | Run `npm run db:migrate -- --target-version=latest` |
| Data corruption | Restore from `sa4e_db_uat` backup (pg_dump + sqlite, retention 7) |

**Backup:** `npm run db:backup` runs daily at 02:00 via Task Scheduler `SA4E-PG-Backup`.

---

## 11. Traceability Matrix (FSD FR → TDD Components)

| FSD Section | Feature / Requirement | TDD Section | Component / Design Element | Test ID |
|-------------|----------------------|-------------|---------------------------|---------|
| **§3.1** | Binary File Ingestion via ConvertToolResolver | §3.2.2, §3.3, §5.1 | `ConvertToolResolver` (reuse), `readFileContent` binary path, MCP tool contract | T-ACG.1-* |
| **§3.2** | Draw.io Diagram Ingestion (XML → Text) | §3.1.1, §3.3, §5.1 | `DrawIOParser` (NEW), `readFileContent` drawio path, MCP tool contract | T-ACG.2-drawio-repo-files |
| **§3.3** | Scanned PDF/Image OCR with VLM Fallback | §3.1.2, §3.3, §5.1 | `OcrVlmService` (NEW), LiteParse integration, VLM fallback, MCP tool contract | T-ACG.3-pdf-scan-ocr, T-ACG.3-pdf-scan-vlm-fallback |
| **§3.4** | Provenance Recording & Idempotency | §3.1.3, §4.1, §5.2.3 | `ProvenanceRepository` (NEW), `multimodal_provenance` table, idempotency check | T-ACG.4-provenance-fields, T-ACG.9-suite-* |
| **§3.5** | Security Guardrails | §6, §3.3 | Quarantine gate, size limits, structured argv, timeouts, masking fail-closed | T-ACG.5-*, T-ACG.6-*, T-ACG.7-* |
| **§4** | Data Model | §4 | `multimodal_provenance` DDL, ER diagram, indexes, migration 021 | — |
| **§5** | Integration Specs | §5.3 | LiteParse, VLM, Draw.io, ConvertToolResolver, Wave 1 pipeline interfaces | — |
| **§6** | Processing Logic | §3.3, §2.3 | Pipeline pseudocode, activity diagram, sequence diagram | — |
| **§7** | Security Requirements | §6 | Threat model, gate order, data classification, input validation | — |
| **§8** | Non-Functional Specs | §7, §8 | Config, deployment, metrics, alerting, health checks | — |
| **§9** | Error Handling | §3.4, §5.1 | Error code mapping, MCP tool error responses | — |
| **§10** | Testing Considerations | §9 | Test architecture, E2E-API design, unit test plan, fixtures | All T-ACG.* |

---

## Appendix A: Diagrams

| Diagram | File | Description |
|---------|------|-------------|
| System Architecture | `diagrams/architecture.drawio` | High-level component diagram |
| Sequence Diagram | `diagrams/sequence-ingestion.drawio` | Detailed ingestion flow |
| ER Diagram | `diagrams/er-diagram.drawio` | Database schema relationships |
| Activity Diagram | `diagrams/activity-ingestion.drawio` | Pipeline decision flow |
| Deployment | `diagrams/deployment.drawio` | Environment topology |

*All diagrams editable in draw.io. PNG exports embedded below.*

---

## Appendix B: Configuration Reference

| Config Key | Default | Description | Scope |
|------------|---------|-------------|-------|
| `maxFileSizeBytes` | 52,428,800 (50 MB) | Maximum file size for ingestion | Project |
| `convertTimeoutMs` | 30,000 | Converter execution timeout | Project |
| `ocrTimeoutMs` | 30,000 | LiteParse OCR timeout | Project |
| `vlmTimeoutMs` | 60,000 | VLM description timeout | Project |
| `minOcrChars` | 50 | Minimum OCR text length to accept | Project |
| `minOcrConfidence` | 0.6 | Minimum OCR confidence to accept | Project |
| `ocrLanguage` | "eng" | Default OCR language | Project |
| `quarantineEnabled` | true | Enable quarantine gate (must be true in prod) | Global |
| `maskingFailClosed` | true | B-19 fail-closed mode | Global |
| `supportedBinaryExtensions` | [".pdf", ".png", ".docx", ".pptx", ".xlsx", ".drawio"] | Extensions routed to binary path | Global |
| `supportedImageExtensions` | [".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".tiff"] | Image extensions for OCR/VLM | Global |

---

## Appendix C: Open Issues (from FSD §11.4)

| # | Issue | Owner | Target Date | Status |
|---|-------|-------|-------------|--------|
| OI-1 | Confirm LiteParse service health endpoint for pre-flight check | SA / DevOps | 2026-12-24 | Open |
| OI-2 | Define VLM prompt template for consistent descriptions | SA | 2026-12-24 | Open |
| OI-3 | Identify real scanned PDF test fixture (repo has none) | QA / SM | 2026-12-26 | Open |
| OI-4 | Validate draw.io CLI availability in CI/CD environment | DevOps | 2026-12-26 | Open |
| OI-5 | Determine default `maxFileSizeBytes` for production (50 MB proposed) | SM / Security | 2026-12-24 | Open |
| OI-6 | Confirm `SA4E-460` and `SA4E-463` Jira close-out before Wave 5 implementation | SM | 2026-12-23 | Open |

---

*End of TDD v1.0 — SA4E-473. Next: SM review → DEV Implementation → QA STP/STC.*

## Addendum 2026-12-24 — thiết kế as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Module: `M/ingest/multimodal/* (DrawioDescriber, OcrVlmExtractor, MultimodalIngestService), M/dispatchers/ingest-multimodal.ts, ingest-file-pipeline.ts, ingest-provenance.ts` (`M/` = `backend/src/modules/memory/`).
- Wave B3 (805738e1). Wave D: parity PG chạy lần đầu (17d28922).
- Mọi tính năng kbRag đọc cấu hình qua `getKbRag()` (không đọc `process.env` trực tiếp); thứ tự ưu tiên env > admin > default.

![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)

### Diagram Index (Addendum)

| # | Diagram | Image | Source (editable) |
|---|---|---|---|
| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |

