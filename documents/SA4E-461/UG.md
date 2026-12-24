# User Guide — SA4E-461: Hybrid Retrieval for KB

## Overview

**Feature:** Hybrid search for the Knowledge Base (KB) that combines three retrieval legs — **BM25** (lexical full-text search), **Vector** (cosine similarity over 384-dim embeddings), and **Graph** (ranked graph queries) — fused with **Reciprocal Rank Fusion (RRF_K=60)**. Results are further refined by the KB composite score (Temporal/Confidence/Superseded/Outcome) and packaged within a token budget with source labels for Phase 3 citations.

**End Users:** Knowledge base operators, AI agents, and developers querying the code-intel KB via tool surface (`mem_search`, `kb_graph_query`, `find_tools`) or HTTP API.

**Requirements:**
- PostgreSQL with **pgvector** extension (or SQLite for testing)
- JWT Bearer token authentication on all KB API endpoints
- A trusted **project context** (stamped by the auth layer) — every query is fail-closed scoped to that project
- ONNX runtime for query embedding using the same model as at index time (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`)

---

## How to Use

### 1. Tool: `mem_search` — Semantic Search via MCP

**Description:** Performs hybrid semantic search combining BM25, vector, and graph retrieval legs with RRF fusion. Returns ranked results with source labels for citation.

**Authentication:** JWT Bearer token required. Project context extracted from `X-Project-Id` header or JWT claim `pid`.

**Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| query | string | Yes | Câu hỏi ngôn ngữ tự nhiên (có thể là paraphrase) |
| top_k | number | No | Số lượng kết quả trả về (mặc định: 10, tối đa: 100) |
| project_id | string | No | Được trích từ JWT — không được override |

**MCP Tool Call Example:**
```typescript
tools.code_intel.mem_search({
  query: "cách khôi phục phiên bản trước",
  top_k: 10
})
```

**Tool Response Example:**
```json
{
  "hits": [
    {
      "entry_id": "doc-saved-model-v1",
      "text": "Để khôi phục phiên bản trước, hãy sử dụng lệnh rollback...",
      "score": 1.8,
      "compositeScore": 0.95,
      "degraded": false,
      "source": {
        "file": "backend/docs/deployment.md",
        "page": "Rollback Procedures",
        "heading": "## Step 1: Identify Previous Release",
        "chunk_id": "kc-2026-12-15-001"
      }
    }
  ],
  "total": 1,
  "degraded": false
}
```

**Key Behaviors:**
- **Hybrid RRF fusion**: Results from all three legs (BM25 + Vector + Graph) are combined using RRF with K=60
- **Context packaging**: Each segment carries a source label (file + page/heading + chunk id) for citations
- **Fail-closed project isolation**: Cross-tenant access returns `PROJECT_CONTEXT_REQUIRED` or `ISOLATION_VIOLATION`
- **Degrade mode**: If vector leg fails, query degrades to lexical-only **with structured log**; `degraded: true` flag in response
- **Filter-before-paging**: 9 filter types (scope/project/type/tier/tags/source_prefix/module/page/heading) applied BEFORE paging

### 2. Tool: `kb_graph_query` — Graph Search with Ranking

**Description:** Queries the knowledge graph for labeled relationships with ranking (replaces LIKE-based queries). Supports semantic graph traversal for related concepts.

**Authentication:** JWT Bearer token required. Project context enforced.

**Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| query | string | Yes | Tên node hoặc pattern tìm kiếm |
| type | string | No | Loại node (ACTIVITY, FUNCTION, CLASS, PROPERTY, DOCUMENT) |
| limit | number | No | Số lượng kết quả (mặc định: 10) |

**MCP Tool Call Example:**
```typescript
tools.code_intel.kb_graph_query({
  query: "ProcessClaim",
  type: "ACTIVITY",
  limit: 5
})
```

### 3. Tool: `find_tools` — List Available Tools with Threshold

**Description:** Lists MCP tools with semantic matching. **Threshold parameter is applied** to filter results.

**Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| query | string | Yes | Mô tả chức năng cần tìm |
| threshold | number | No | Độ khớp tối thiểu (mặc định: 0.3) |
| top_k | number | No | Số lượng kết quả trả về (mặc định: 10) |

### 4. HTTP API: `POST /api/v1/kb/search`

**Description:** REST endpoint for hybrid KB search.

**Authentication:** JWT Bearer token required. `Authorization: Bearer <token>`

**Request Example:**
```bash
curl -X POST http://localhost:48721/api/v1/kb/search \
  -H "Authorization: Bearer <jwt-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "cách khôi phục phiên bản trước",
    "limit": 10
  }'
```

**Response Example:**
```json
{
  "hits": [
    {
      "entry_id": "doc-saved-model-v1",
      "chunk_id": "kc-2026-12-15-001",
      "text": "Để khôi phục phiên bản trước, hãy sử dụng lệnh rollback...",
      "score": 1.8,
      "compositeScore": 0.95,
      "degraded": false,
      "source": {
        "file": "backend/docs/deployment.md",
        "page": "Rollback Procedures",
        "heading": "## Step 1: Identify Previous Release"
      }
    }
  ],
  "total": 1,
  "degraded": false,
  "request": {
    "query": "cách khôi phục phiên bản trước",
    "model": "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
    "project_id": "proj-sa4e461"
  }
}
```

### 5. HTTP API: `GET /api/v1/kb/vector/stats`

**Description:** Returns vector store statistics and health counters.

**Authentication:** JWT Bearer token required.

**Response Example:**
```json
{
  "totalRows": 15420,
  "rowsWithEmbedding": 15420,
  "staleRows": 0,
  "modelDistribution": {
    "Xenova/paraphrase-multilingual-MiniLM-L12-v2": 15420
  },
  "hnswIndex": {
    "available": true,
    "m": 16,
    "efConstruction": 64
  },
  "pgvectorVersion": "0.8.2"
}
```

### 6. HTTP API: `GET /api/v1/kb/vector/health`

**Description:** Returns liveness probe and degradation status.

**Authentication:** JWT Bearer token required.

**Response Example:**
```json
{
  "status": "healthy",
  "annAvailable": true,
  "skipped": {
    "dimensionMismatch": 0,
    "modelMismatch": 0
  },
  "degraded": false
}
```

---

## Key Elements Table

| Component / API | Type | Description | Authentication |
|-----------------|------|-------------|----------------|
| `mem_search` | MCP Tool | Hybrid search (BM25 + Vector + Graph via RRF) | JWT Bearer token |
| `kb_graph_query` | MCP Tool | Graph query with ranking | JWT Bearer token |
| `find_tools` | MCP Tool | List available tools with semantic threshold | None |
| `POST /api/v1/kb/search` | HTTP API | Hybrid KB search endpoint | JWT Bearer token |
| `GET /api/v1/kb/vector/stats` | HTTP API | Vector store statistics | JWT Bearer token |
| `GET /api/v1/kb/vector/health` | HTTP API | Liveness probe + degrade counters | JWT Bearer token |
| `knowledge_chunk_vector` | DB Table | Chunk-level vectors (384-dim, HNSW index) | Internal |
| `knowledge_chunk_vector.project_id` | DB Column | Tenant isolation predicate (added migration 020) | Internal |
| `knowledge_fts` | DB Table | SQLite FTS5 virtual table (BM25 leg) | Internal |
| `graph_nodes` / `graph_edges` | DB Tables | Graph leg storage with project_id filter | Internal |

---

## Troubleshooting Table

| Issue | Error Code / Symptom | Root Cause | Resolution |
|-------|----------------------|------------|------------|
| Missing project context | `PROJECT_CONTEXT_REQUIRED` (tool), 403 `ISOLATION_VIOLATION` (route) | JWT không có claim `pid` hoặc header `X-Project-Id` trống; quyền truy cập cross-project | Đảm bảo JWT hợp lệ với claim `pid`; kiểm tra `X-Project-Id` header |
| Cross-tenant access attempt | `ISOLATION_VIOLATION` | Project ID bị override trong nested args của `execute_dynamic_tool`; scope keys bị "smuggle" | Reserved scope keys (`_projectContext`, `project_id`, `scope`) bị deep-strip; dùng claim gốc |
| Vector row missing project_id | `KB_CHUNK_PROJECT_ID_MISSING` | Bản ghi vector không có `project_id` stamp | Verify chunk writer đang stamp từ `ScopeContext.projectId`; chạy migration 020 |
| Schema drift detected | `KB_CHUNK_SCHEMA_MISMATCH` | Vector chunk schema lệch với expected dimensions/model | Chạy reconciler health check; áp dụng migration sửa nếu cần |
| Degraded to lexical-only | Response có `degraded: true`, log entry "vector leg error" | Lỗi vector leg: ANN không khả dụng, dimension mismatch, model mismatch | Kiểm tra `GET /api/v1/kb/vector/health`; xem counters `skipped.*` |
| No results on valid query | Rỗng hoặc `total: 0` | Query không khớp bằng bất kỳ leg nào | Xử lý normal — giá trị 0 là kết quả hợp lệ khi không có match |
| HNSW index unavailable | `annAvailable: false` | pgvector extension không cài hoặc HNSW index bị hỏng | Cài pgvector extension; rebuild index qua migration |
| Embedding dimension mismatch | Lỗi "EMBEDDING_DIMENSION_MISMATCH" | Model/embedding không khớp 384 chiều | Dùng đúng model `Xenova/paraphrase-multilingual-MiniLM-L12-v2`; chạy reindex nếu cần |
| Zero-result without error | `total: 0` nhưng không có lỗi | Đây là hành vi mong muốn — zero-result là explicit, không silent | Zero-result do thiếu dữ liệu khớp — không phải lỗi |

---

## Error Codes Reference

| Error Code | Description | Category |
|------------|-------------|----------|
| `PROJECT_CONTEXT_REQUIRED` | Thiếu project context — không thể tiếp cận KB | Client Error |
| `ISOLATION_VIOLATION` | Cố gắng truy cập cross-tenant | Forbidden |
| `KB_CHUNK_PROD_NOT_ALLOWED` | Cố gắng apply migration trên production | Forbidden |
| `KB_CHUNK_SCHEMA_MISMATCH` | Schema vector chunk không khớp | Server Error |
| `KB_CHUNK_PROJECT_ID_MISSING` | Dòng vector thiếu cột project_id | Server Error |
| `KB_VECTOR_NOT_FOUND` | Vector không tồn tại | Not Found |
| `EMBEDDING_DIMENSION_MISMATCH` | Kích thước embedding không khớp | Client Error |
| `KB_CHUNK_MODEL_MISMATCH` | Model embedding không khớp | Client Error |

---

## Configuration Reference

| Configuration | Default | Description |
|---------------|---------|-------------|
| `CODE_INTEL_REQUIRE_AUTH` | `true` | Yêu cầu JWT authentication cho tất cả endpoint |
| `KB_TOKEN_SECRET` | — | Secret key để verify JWT token |
| `CODE_INTEL_API_KEY` | — | API key dùng cho các endpoint không yêu cầu full JWT |
| `EMBEDDING_DIMENSIONS` | `384` | Số chiều của vector embedding |
| `EMBEDDING_MODEL` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | Model ONNX dùng cho query embedding |
| `RRF_K` | `60` | Hằng số RRF fusion (governed, không được chỉnh per-request) |
| `VECTOR_SEARCH_TIMEOUT_MS` | `2000` | Timeout cho vector leg (exact scan) |
| `BM25_SEARCH_TIMEOUT_MS` | `1000` | Timeout cho BM25 leg |
| `GRAPH_SEARCH_TIMEOUT_MS` | `1000` | Timeout cho graph leg |

---

## Architecture Notes

### 3-Leg Hybrid Retrieval

```
query → embed (EmbeddingService) → RACE:
  ├─ Vector leg: cosine similarity on knowledge_chunk_vector
  ├─ BM25 leg: FTS on knowledge_fts (SQLite) / tsvector (PostgreSQL)
  └─ Graph leg: ranked query on graph_nodes
      ↓
RRF fusion (K=60) + composite score → filters (fail-closed) → package → response
```

### Tenant Isolation (AC2.6)

Mọi leg đều gắn predicate `project_id`/`scope` từ JWT. Project khác không xuất hiện trong kết quả bằng bất kỳ leg nào.

### Degrade Path (AC2.10)

Nếu vector leg lỗi → chuyển sang lexical-only **VỚI LOG CẤU TRÚC**. Lỗi không bao giờ silent.

---

## FAQ

**Q1: Sử dụng tool nào để tìm kiếm kiến thức?**
A1: Dùng `mem_search` cho semantic search tổng hợp, hoặc `kb_graph_query` cho graph traversal.

**Q2: Tại sao có thể trả về `degraded: true`?**
A2: Khi vector leg không khả dụng hoặc có lỗi, hệ thống tự động giảm về BM25-only để trả về kết quả, nhưng báo cáo qua log và flag.

**Q3: Project isolation hoạt động như thế nào?**
A3: JWT phải có claim `pid` hoặc header `X-Project-Id`. Giá trị này được dùng làm predicate trong WHERE clause cho mọi leg. Cross-project query bị reject với lỗi.

**Q4: Làm sao để kiểm tra xem vector store có sick không?**
A4: Gọi `GET /api/v1/kb/vector/health` — kiểm tra `annAvailable` và counters `skipped.*`.

**Q5: Tại sao một query trả về số lượng ít kết quả?**
A5: Có thể do filters (scope, project, type, tier, tags, v.v.) hoặc do dữ liệu thực sự không có match. Zero-result là hành vi mong muốn, không phải lỗi.

---

## Version Information

- **Feature:** Hybrid Retrieval for KB (SA4E-461)
- **Version:** 1.56.0
- **Release Date:** 2026-12-20
- **Status:** Implemented and deployed (UAT only — production is ZERO-WRITE)
- **Compatible with:** code-intel engine v2.x

## Bật/tắt tìm kiếm hybrid trong màn hình cấu hình (SA4E-459)

Tìm kiếm hybrid (kết hợp tìm theo từ khoá, theo ý nghĩa và theo đồ thị) được bật/tắt trong màn hình quản trị của backend. Mặc định: **tắt**.

| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Đăng nhập trang quản trị backend (`/admin`) bằng tài khoản có quyền sửa cấu hình | Thấy menu bên trái |
| 2 | Chọn **Configuration**, bấm tab **kbRag** | Thấy dòng `hybridSearchEnabled` với ô đánh dấu và nhãn `source: default` |
| 3 | Đánh dấu ô `hybridSearchEnabled` | Thông báo `✓ hybridSearchEnabled = true (applied, no restart)`; lần tìm kiếm KB tiếp theo dùng hybrid |
| 4 | Bỏ đánh dấu để tắt lại | Thông báo `… = false`; tìm kiếm quay về kiểu cũ |
| 5 | Xem bảng **Recent Changes** | Có dòng `kbRag.hybridSearchEnabled` với giá trị cũ/mới và người sửa |

| Thành phần | Ý nghĩa |
|---|---|
| Ô đánh dấu | Bật/tắt, có hiệu lực ngay, không cần khởi động lại |
| Nhãn `source: …` | Giá trị đang lấy từ đâu: `default` (mặc định), `admin` (đã sửa ở màn hình) |
| Nhãn vàng `set by env KB_HYBRID_SEARCH_ENABLED (locked)` | Máy chủ đặt cố định bằng biến môi trường; ô bị khoá, liên hệ người vận hành |

[SCREENSHOT REQUIRED: chưa chụp được ảnh từ bản build đang chạy trong bước này — đã báo SM để chụp ở Wave D]

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| Ô đánh dấu bị mờ, không bấm được | Biến môi trường đang khoá giá trị | Nhờ người vận hành bỏ biến `KB_HYBRID_SEARCH_ENABLED` |
| Kết quả có ghi `degraded` | Bộ tạo vector tạm lỗi, hệ thống chỉ tìm theo từ khoá | Vẫn dùng được; báo người vận hành nếu kéo dài |
