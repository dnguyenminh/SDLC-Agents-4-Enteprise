# User Guide (UG)

## KB Reranker — SA4E-469: Cross-Encoder MiniLM (RRF top-50 → top-10)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-469 |
| Title | [P1] KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness |
| Author | DEV Agent |
| Reviewer | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — thiết kế chốt (TDD v1.0), chờ DEV implement |
| Related BRD | documents/SA4E-469/BRD.md v1.0 |
| Related FSD | documents/SA4E-469/FSD.md v1.0 |
| Related TDD | documents/SA4E-469/TDD.md v1.0 |

> ⚠️ **Trạng thái tài liệu:** Tính đến 2026-12-22, code reranker **chưa được implement** (thư mục `backend/src/modules/memory/engine/hybrid/reranker/` chưa tồn tại; TEST-REPORT toàn trạng thái NOT_RUN). Hướng dẫn dưới đây mô tả **hợp đồng thiết kế chốt trong TDD v1.0** — các ví dụ output là định dạng mong đợi, cần verify lại trên bản build thật sau khi DEV hoàn thành.
> `[EVIDENCE REQUIRED: request/response thật từ server chạy bản build chứa reranker — DEV bổ sung sau khi implement]`

---

## 1. Overview — Reranker là gì, giúp gì cho bạn

**Reranker** là một tầng xếp hạng lại kết quả tìm kiếm trong Knowledge Base. Khi bạn (hoặc AI agent) hỏi một câu hỏi tiếng Việt, hệ thống tìm kiếm hybrid (Wave 2) đã trả về các đoạn văn bản phù hợp theo thứ tự RRF + composite score. Reranker bổ sung một bước **đánh giá ngữ nghĩa sâu** bằng mô hình cross-encoder:

- **Mô hình:** `Xenova/ms-marco-MiniLM-L6-v2` (ONNX, lượng tử hóa q8, chạy CPU — không cần GPU).
- **Cửa sổ:** lấy **top-50** kết quả tốt nhất sau RRF → chấm điểm từng cặp (câu hỏi, đoạn văn) → trả về **top-10** theo mức liên quan ngữ nghĩa.
- **Vấn đề nó giải quyết:** với câu hỏi tiếng Việt paraphrase (nói cách khác so với tài liệu), đoạn văn đúng có thể bị "chôn" dưới những đoạn trùng từ khóa nhưng sai ngữ nghĩa. Cross-encoder đọc cặp câu-hỏi/đoạn-văn cùng nhau nên xếp hạng đúng hơn nhiều.

**Bạn được gì:**

| Lợi ích | Chi tiết |
|---------|----------|
| Kết quả chính xác hơn | Mục tiêu NDCG@10 tăng ≥ +10% so với chỉ RRF (gate benchmark) |
| Không mất kết quả, không lỗi 500 | Mọi lỗi (thiếu model, timeout, lỗi inference) → tự động quay về thứ tự RRF + log cảnh báo |
| Nhanh, có cache | Ngân sách p95 ≤ 500 ms; kết quả cache theo hash câu hỏi trong 5 phút — câu lặp lại trả gần như tức thì |
| An toàn dữ liệu | Log chỉ chứa hash câu hỏi + điểm số — **không bao giờ** ghi nội dung câu hỏi/đoạn văn/PII |
| Không ảnh hưởng luồng khác | Chỉ áp dụng cho đường KB document; tìm kiếm code (`search_symbols`) giữ nguyên |

**Phạm vi áp dụng:**

| Đường tìm kiếm | Có rerank? |
|----------------|-----------|
| KB document path (search API, `get_curated_context`) | ✅ Có |
| Code path (`search_symbols`) | ❌ Không — giữ nguyên |

---

## 2. How to Use — Hướng dẫn sử dụng

### 2.1 Bật / tắt và cấu hình

Reranker **bật mặc định** (`KB_RERANK_ENABLED=true`). Cấu hình qua biến môi trường:

| Biến môi trường | Mặc định | Ý nghĩa |
|-----------------|----------|---------|
| `KB_RERANK_ENABLED` | `true` | Bật/tắt reranker. Đặt `0`/`false` để tắt ngay (rollback khẩn cấp, không cần restart code) |
| `KB_RERANK_MODEL_ID` | `Xenova/ms-marco-MiniLM-L6-v2` | Model cross-encoder |
| `KB_RERANK_QUANTIZATION` | `q8` | `q8` (nhanh, mặc định) hoặc `fp32` (chính xác hơn, chậm hơn) |
| `KB_RERANK_TOP_K` | `50` | Số kết quả đầu vào (cửa sổ trên) |
| `KB_RERANK_OUTPUT_LIMIT` | `10` | Số kết quả trả về (cửa sổ dưới) |
| `KB_RERANK_TIMEOUT_MS` | `500` | Ngân sách latency p95 (ms) — vượt → fallback RRF |
| `KB_RERANK_CACHE_ENABLED` | `true` | Bật/tắt cache theo hash câu hỏi |
| `KB_RERANK_CACHE_TTL_MS` | `300000` | TTL cache (5 phút) |
| `KB_RERANK_BATCH_SIZE` | `16` | Kích thước batch khi chấm điểm |
| `KB_ONNX_CACHE_DIR` | `./.onnx-cache` | Thư mục chứa model ONNX (phải có sẵn model trước khi chạy offline) |

### 2.2 Dùng qua REST API — `POST /api/v1/memory/search`

API giữ nguyên cách gọi như trước (JWT bắt buộc, port mặc định `48721`). Bạn không cần truyền gì thêm — rerank tự động áp dụng khi bật.

**Request:**

```bash
curl -s -X POST http://localhost:48721/api/v1/memory/search \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $JWT" \
  -d '{"query": "cách cấu hình cổng MCP server", "limit": 10}'
```

**Response (định dạng mong đợi — trường mới in đậm):**

```json
{
  "data": {
    "results": [
      {
        "id": "1234",
        "title": "Cấu hình MCP Wrapper Server",
        "score": 0.94,
        "rerankScore": 0.94,
        "rerankLatencyMs": 12,
        "degraded": false,
        "matchType": "hybrid"
      }
    ],
    "degraded": false,
    "degrade_reason": null,
    "total_candidates": 50,
    "stages": { "retrievalMs": 118, "fusionMs": 9, "rerankMs": 342, "pagingMs": 2 },
    "cacheInfo": { "queryHash": "a1b2c3d4e5f6...", "cacheHit": false }
  },
  "error": null
}
```

**Đọc kết quả thế nào:**

- `rerankScore` (0–1, cao hơn = liên quan hơn) — điểm cross-encoder của từng kết quả. Nếu rerank bị tắt/degraded, trường này không có giá trị.
- `stages.rerankMs` — thời gian tầng rerank. Câu hỏi lặp lại trong 5 phút → cache hit, gần như 0 ms.
- `cacheInfo.cacheHit: true` — kết quả lấy từ cache (nhanh, đúng thứ tự như lần trước).
- `degraded: true` + `degrade_reason` — rerank **không** chạy, bạn vẫn nhận kết quả theo thứ tự RRF cũ (xem bảng mục 3.2 để xử lý).

> Gọi lần thứ hai với **cùng câu hỏi** (không đổi config/model) sẽ thấy `cacheHit: true` và `rerankMs ≈ 0` — đây là hành vi đúng, không phải lỗi.

### 2.3 Dùng qua MCP tools

| Tool | Rerank? | Ghi chú cho người dùng |
|------|---------|------------------------|
| `get_curated_context` | ✅ Có (KB path) | Kết quả xếp hạng ngữ nghĩa tốt hơn; response có thêm metadata rerank |
| `search_symbols` | ❌ Không | Tìm code — hành vi giữ nguyên như Wave 2 |

Không cần thay đổi cách gọi tool nào — rerank trong suốt với caller.

### 2.4 Chạy benchmark offline — `npm run benchmark:reranker`

Dành cho QA/DevOps để kiểm chứng chất lượng trước khi deploy (chạy **offline**, không cần network — model phải có sẵn trong `KB_ONNX_CACHE_DIR`):

```bash
# Chạy đầy đủ: baseline (không rerank) vs reranked
npm run benchmark:reranker

# Các tuỳ chọn
npm run benchmark:reranker -- --fixture=benchmark/fixtures/reranker-vi-paraphrase-v1.json
npm run benchmark:reranker -- --output=documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/
npm run benchmark:reranker -- --baseline-only   # chỉ đo baseline
npm run benchmark:reranker -- --rerank-only     # chỉ đo có rerank
npm run benchmark:reranker -- --network-check   # FAIL nếu phát hiện network (bắt buộc offline)
npm run benchmark:reranker -- --threshold=500   # ghi đè ngưỡng p95 (ms)
```

**Mã exit:**

| Exit | Ý nghĩa |
|------|---------|
| `0` | Tất cả gate PASS — có thể deploy |
| `1` | Gate FAIL (NDCG/recall/latency) — báo cáo đã ghi tại thư mục output, đọc nguyên nhân trong báo cáo |
| `2` | Lỗi fixture / phát hiện network / môi trường — không phải lỗi chất lượng |

**Gate chất lượng (đánh trên ≥30 câu hỏi paraphrase tiếng Việt):**

| Gate | Ngưỡng |
|------|--------|
| NDCG@10 | Tăng tương đối ≥ +10% so với baseline |
| recall@10 | Suy giảm ≤ 2% |
| p95 rerank latency | ≤ 500 ms (theo `KB_RERANK_TIMEOUT_MS`) |

### 2.5 Tắt nhanh / rollback

Không cần rollback code — mọi tình huống đều tắt bằng biến môi trường rồi restart server:

```bash
# Tắt hoàn toàn reranker
KB_RERANK_ENABLED=0

# Chỉ tắt cache (khi nghi cache cho kết quả cũ)
KB_RERANK_CACHE_ENABLED=0

# Giảm ngân sách latency
KB_RERANK_TIMEOUT_MS=300
```

---

## 3. Key Elements

### 3.1 Trường trong response tìm kiếm

| Trường | Kiểu | Ý nghĩa | Khi nào có giá trị |
|--------|------|---------|--------------------|
| `results[].rerankScore` | number (0–1) | Điểm liên quan ngữ nghĩa cross-encoder (cao hơn = liên quan hơn) | Rerank chạy thành công |
| `results[].rerankLatencyMs` | number | Latency chấm điểm từng kết quả (ms) | Rerank chạy thành công |
| `results[].degraded` | boolean | `true` = kết quả này đi qua fallback (thứ tự RRF gốc) | Luôn có khi rerank stage được kích hoạt |
| `results[].degradeReason` | string | Lý do fallback (xem 3.2) | Khi `degraded: true` |
| `stages.rerankMs` | number | Tổng thời gian tầng rerank (ms) | Rerank bật |
| `cacheInfo.queryHash` | string | SHA-256 của (câu hỏi chuẩn hoá + model + config) — dùng để tra log | Rerank bật |
| `cacheInfo.cacheHit` | boolean | `true` = trả từ cache, không chạy model | Rerank bật |
| `degrade_reason` | string/null | Tổng hợp mọi tầng degraded, vd `"VECTOR_LEG_FAILED;RERANK_MODEL_UNAVAILABLE"` | Khi có tầng nào degraded |

### 3.2 Lý do degrade (`degradeReason`) và ý nghĩa

| Mã | Ý nghĩa | Kết quả bạn nhận được | Việc cần làm |
|----|---------|----------------------|--------------|
| `RERANK_MODEL_UNAVAILABLE` | Thiếu file model trong cache, hoặc model load lỗi | Thứ tự RRF gốc + `degraded: true` | Bổ sung model vào `KB_ONNX_CACHE_DIR` (mục 4) |
| `RERANK_TIMEOUT` | Rerank vượt ngân sách `KB_RERANK_TIMEOUT_MS` | Thứ tự RRF gốc | Tăng timeout, giảm `KB_RERANK_TOP_K`, hoặc giữ `q8` thay `fp32` |
| `RERANK_INFERENCE_ERROR` | Lỗi runtime ONNX khi chấm điểm (vd hết bộ nhớ) | Thứ tự RRF gốc | Xem log `reranker-service` ở mức warn; giảm `KB_RERANK_BATCH_SIZE` |
| `RERANK_DISABLED` | Reranker bị tắt qua config | Thứ tự RRF gốc, không warn bất thường | Bật lại bằng `KB_RERANK_ENABLED=1` nếu muốn |

> **Nguyên tắc an toàn:** rerank **không bao giờ** làm request lỗi 500 hay mất kết quả — mọi lỗi đều trả đủ kết quả theo thứ tự RRF cũ.

### 3.3 Log audit — `rerank_audit` (pino, mức info)

Mỗi lần rerank (hoặc fallback) ghi một dòng JSON, phục vụ theo dõi latency/cache/tỷ lệ degrade:

```json
{
  "level": 30,
  "time": 1703251200000,
  "name": "reranker-service",
  "msg": "rerank_audit",
  "queryHash": "a1b2c3d4...",
  "rerankLatencyMs": 342,
  "cacheHit": false,
  "degraded": false,
  "scoreBefore": [0.85, 0.82, 0.79, 0.77, 0.75],
  "scoreAfter": [0.94, 0.91, 0.88, 0.85, 0.83],
  "inputCount": 50,
  "outputCount": 10
}
```

| Trường | Ý nghĩa |
|--------|---------|
| `queryHash` | Hash SHA-256 — dùng để đối chiếu giữa các request mà **không** lộ nội dung câu hỏi |
| `rerankLatencyMs` | Tổng thời gian tầng rerank |
| `cacheHit` | `true` = trả từ cache |
| `degraded` | `true` = đã fallback (kèm `degradeReason`) |
| `scoreBefore` / `scoreAfter` | Top-5 điểm trước (RRF) và sau (cross-encoder) — theo dõi độ dịch chuyển xếp hạng |
| `inputCount` / `outputCount` | Số ứng viên vào (≤50) / ra (≤10) |

> 🔒 Log **không bao giờ** chứa: câu hỏi gốc, nội dung đoạn văn, email/SĐT/ID (PII). Kiểm thử tự động scan log theo gate này (AC-C.7) — nếu bạn thấy nội dung văn bản trong log rerank, đó là defect, báo Dev/QA.

### 3.4 Chỉ số vận hành cần theo dõi

| Chỉ số | Nguồn | Ngưỡng cảnh báo |
|--------|-------|-----------------|
| `rerank_latency_ms_p95` | Tổng hợp log `rerank_audit` | > `KB_RERANK_TIMEOUT_MS` |
| `rerank_cache_hit_rate` | Tổng hợp log | < 50% (bất thường) |
| `rerank_degrade_rate` | Tổng hợp log | > 5% số request |
| `rerank_score_delta` | `scoreBefore` vs `scoreAfter` | Theo dõi drift chất lượng |

Health check: `GET /health` — nếu reranker bật, readiness kiểm tra `reranker.isHealthy()` (thử load model với timeout); model không khả dụng → trạng thái degraded.

---

## 4. Troubleshooting

| Vấn đề | Triệu chứng | Nguyên nhân | Cách xử lý |
|--------|-------------|-------------|------------|
| Rerank không chạy | `degraded: true`, `degradeReason: "RERANK_MODEL_UNAVAILABLE"` trong response | Thiếu file model ONNX trong `KB_ONNX_CACHE_DIR` (chưa pre-cache, hoặc Docker image không COPY cache) | Đưa model `Xenova/ms-marco-MiniLM-L6-v2` (q8) vào `KB_ONNX_CACHE_DIR`; với Docker: `COPY .onnx-cache /app/.onnx-cache`; restart server |
| Rerank chậm, hay timeout | `degradeReason: "RERANK_TIMEOUT"`, `rerankMs` > ngưỡng | p95 vượt ngân sách (CPU chậm, window lớn, dùng fp32) | Giữ `KB_RERANK_QUANTIZATION=q8`; giảm `KB_RERANK_TOP_K` (vd 30); tăng `KB_RERANK_TIMEOUT_MS` nếu chấp nhận; kiểm tra tải CPU |
| Kết quả giống hệt trước khi bật reranker | `stages.rerankMs` không xuất hiện, không có `rerankScore` | Reranker đang tắt (`KB_RERANK_ENABLED=0`) hoặc request đi vào code path (`search_symbols`) | Kiểm tra biến môi trường; xác nhận bạn đang gọi KB path (`POST /api/v1/memory/search` / `get_curated_context`), không phải `search_symbols` |
| Nghi cache cho kết quả cũ | Thứ tự không đổi dù KB đã cập nhật, `cacheHit: true` | Cache TTL 5 phút theo hash câu hỏi — thiết kế đúng | Chờ hết TTL, hoặc đặt `KB_RERANK_CACHE_ENABLED=0` rồi restart |
| Benchmark exit code 1 | Báo cáo ghi "gate failure" | NDCG@10 < +10%, recall@10 giảm > 2%, hoặc p95 > ngưỡng | Đọc báo cáo tại `--output` (mặc định `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/`); nếu NDCG không đạt → ghi nhận nguyên nhân + đề xuất (không hạ assertion); cân nhắc tạm `KB_RERANK_ENABLED=0` |
| Benchmark exit code 2 | Lỗi ngay khi khởi động | Thiếu fixture (cần ≥30 câu VI), phát hiện network, hoặc thiếu model offline | Kiểm tra `benchmark/fixtures/reranker-vi-paraphrase-v1.json` tồn tại; chạy kèm `--network-check` để xác nhận; bổ sung model cache |
| Log bị nghi lộ dữ liệu | Thấy câu hỏi/văn bản trong log rerank | Defect (vi phạm log hygiene) | Báo Dev/QA kèm `queryHash` + timestamp; gate AC-C.7 yêu cầu 0 findings — không tự vá vội |
| Cache hit rate thấp | `rerank_cache_hit_rate` < 50% | Câu hỏi đa dạng (bình thường), hoặc TTL quá ngắn | Nếu workload lặp nhiều: tăng `KB_RERANK_CACHE_TTL_MS`; nếu do diversity → không cần xử lý |
| Server health degraded sau deploy | `GET /health` trả trạng thái degraded | `reranker.isHealthy()` fail — model không load được | Kiểm tra quyền đọc `KB_ONNX_CACHE_DIR`, phiên bản model đúng id/quantization; tạm `KB_RERANK_ENABLED=0` để trả về RRF thuần |

---

## 5. Tài liệu tham khảo

| Tài liệu | Đường dẫn |
|----------|-----------|
| BRD — bối cảnh kinh doanh, 8 AC | `documents/SA4E-469/BRD.md` |
| FSD — use case, business rules (FR-BR-01..14) | `documents/SA4E-469/FSD.md` |
| TDD — thiết kế kỹ thuật, config, interface | `documents/SA4E-469/TDD.md` |
| STP/STC — kế hoạch + test case | `documents/SA4E-469/STP.md`, `STC.md` |
| Fixture benchmark | `benchmark/fixtures/reranker-vi-paraphrase-v1.json` |
| Thư mục evidence | `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` |

---

*UG v1.0 — SA4E-469 — viết 2026-12-22 bởi DEV Agent theo hợp đồng thiết kế TDD v1.0. Cần cập nhật lại các ví dụ output bằng evidence thật sau khi DEV implement xong (xem ghi chú `[EVIDENCE REQUIRED]`).*
