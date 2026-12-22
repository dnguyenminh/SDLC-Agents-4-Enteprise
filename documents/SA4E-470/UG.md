# User Guide — CRAG tổng quát cho KB (Retrieval Evaluator + Query Rewrite + Fallback)

> **Dành cho:** User của VS Code extension **SDLC Agents 4 Enterprise** và AI agent gọi tool `mem_search`
> **Phiên bản:** 1.56.0 · **Ticket:** SA4E-470 (Epic SA4E-459 — KB RAG Pipeline, Wave 3)
> **Trạng thái:** ⚠️ **DRAFT theo contract TDD v1.0** — feature đã thiết kế xong (BRD/FSD/TDD v1.0) nhưng **chưa implement** trong build đang chạy. Mọi ví dụ request/response dưới đây là **contract-level từ TDD §5**, chưa phải captured từ app thật.

**Evidence status (chính sách UG Evidence):**
- Deliverable: **API/MCP** (backend retrieval subsystem — không có UI mới, không cần screenshot).
- `[EVIDENCE REQUIRED: ví dụ request/response thật sẽ được capture trên build UAT (KB_HYBRID_SEARCH_ENABLED=1) sau khi DEV implement + deploy UAT, thay thế các ví dụ contract bên dưới]`
- Guide này không tự ý dùng mockup/placeholder để thay thế evidence.

---

## 1. Overview — CRAG làm gì cho bạn

**CRAG (Corrective Retrieval-Augmented Generation)** là lớp "tự kiểm tra chất lượng truy xuất" chạy **phía sau tool `mem_search`**, trước khi hệ thống sinh câu trả lời. Thay vì nhận về kết quả tìm kiếm chất lượng thấp hoặc chuỗi trần `No knowledge found`, bạn được đảm bảo 3 điều:

1. **Kết quả được chấm điểm** — luôn biết độ liên quan của context trước khi dùng.
2. **Truy vấn yếu được viết lại và thử lại** — có giới hạn vòng lặp, không bao giờ chạy trôi.
3. **Khi hết cách, bạn nhận lý do rõ ràng** — kèm danh sách nguồn đã thử, không bao giờ là chuỗi trần không thông tin.

### 1.1 Ba thành phần chính

| # | Thành phần | Làm gì | Mặc định |
|---|-----------|--------|----------|
| 1 | **Retrieval Evaluator** | Chấm điểm độ liên quan của kết quả tìm kiếm (thang 0–1) so với câu hỏi của bạn. Điểm ≥ ngưỡng → **PASS** (trả kết quả kèm điểm); điểm < ngưỡng → **FAIL** (sang bước viết lại) | Ngưỡng **0.65**, chế độ heuristic (nhanh, không tốn LLM) |
| 2 | **Query Rewrite** | Khi FAIL, viết lại câu hỏi và tìm lại — tối đa **3 vòng** (mỗi vòng một chiến lược: 1) mở rộng từ đồng nghĩa, 2) tách câu hỏi đa ý, 3) khái quát hóa từ cụm lên loại), trong ngân sách **500 tokens**. Mỗi vòng được ghi log kèm biến thể + chi phí token | `maxRounds=3`, `tokenBudget=500` |
| 3 | **Fallback Chain** | Khi viết lại vẫn FAIL, thử tuần tự **3 nguồn dự phòng theo thứ tự cố định**: ① KB semantic (pure vector) → ② `code_search`/`search_symbols` (chỉ mục code) → ③ `kb_graph_query` (graph label + 1-hop, **đã bỏ gate "chỉ Pega"** — áp dụng cho toàn KB). Nguồn nào có kết quả trước thì dùng nguồn đó, không thử tiếp nguồn sau | Bật (`CRAG_FALLBACK_ENABLED=true`) |

### 1.2 Hành vi thay đổi so với trước

| Tình huống | TRƯỚC (baseline) | SAU (có CRAG) |
|-----------|------------------|----------------|
| Kết quả tìm được nhưng **yếu** (vài kết quả lỏng lẻo) | Trả về luôn, không kiểm tra | Evaluator chấm điểm; yếu → tự viết lại truy vấn rồi thử lại |
| Fallback nguồn dự phòng | Chỉ chạy khi **0 kết quả** + query khớp pattern Pega | Chạy theo **điểm dưới ngưỡng** — cả kết quả yếu (khác 0) cũng được xử lý; áp dụng cho **toàn KB**, không chỉ Pega |
| Không tìm thấy gì | Chuỗi trần `No knowledge found for "<query>"` — không lý do, không nguồn | **Structured refusal**: `success: false` + lý do + `sourcesTried` (danh sách mọi nguồn đã thử) + đầy đủ trace |
| Xếp hạng kết quả | — | Không đổi: **CompositeScorer vẫn là tie-breaker cuối** — CRAG không re-rank kết quả của bạn |

### 1.3 Ai dùng và khi nào

| Đối tượng | Cách dùng |
|-----------|----------|
| AI agent (BA/QA/DEV) | Gọi MCP tool `mem_search` như thường lệ — CRAG chạy tự động phía sau |
| User VS Code extension | Kết quả search trong panel Knowledge Base có metadata chấm điểm/trace khi bật `includeMetadata` |
| Admin / Platform | Bật-tắt, chỉnh ngưỡng qua biến môi trường (mục 2.4); xem audit log CRAG (mục 4.3) |

> **Điều kiện kích hoạt:** toàn bộ corrective path chạy sau gate H6 — `KB_HYBRID_SEARCH_ENABLED=1`. **Production mặc định OFF (dark)**; UAT và Dev bật ON. Tắt flag = tắt CRAG ngay lập tức, không cần revert code.

---

## 2. How to Use

Bạn **không cần gọi CRAG trực tiếp** — nó tự chạy bên trong `mem_search`. Những gì bạn kiểm soát được liệt kê dưới đây.

### 2.1 Gọi qua MCP tool `mem_search` (agent)

**Input (schema không đổi so với trước — chỉ thêm tham số `includeMetadata`):**

```json
{
  "query": "cách viết lại query khi retrieval yếu trong CRAG",
  "projectId": "proj-SA4E-470",
  "limit": 10,
  "includeMetadata": true
}
```

| Tham số | Bắt buộc | Ý nghĩa |
|---------|----------|---------|
| `query` | ✅ | Câu hỏi tự nhiên (tiếng Việt/Anh), 1–500 ký tự |
| `projectId` | ✅ | Phạm vi dự án — **thiếu là bị chặn ngay** (mục 4, lỗi `PROJECT_CONTEXT_REQUIRED`) |
| `limit` | ❌ | Số kết quả tối đa 1–50, mặc định 10 |
| `includeMetadata` | ❌ | `true` để nhận trace CRAG (điểm evaluator, các vòng rewrite, fallback) trong response |

**Output — trường hợp 1: PASS ngay vòng đầu (evaluator đạt ngưỡng):**

```json
{
  "success": true,
  "data": {
    "results": [
      {
        "id": "123",
        "summary": "Query Rewrite sinh biến thể khi evaluator FAIL...",
        "score": 0.9234,
        "matchType": "hybrid",
        "compositeScore": 0.847,
        "cragTrace": { "evaluatorScore": 0.78, "rewriteTrace": [], "fallbackTrace": [] }
      }
    ]
  },
  "error": null
}
```

**Output — trường hợp 2: FAIL vòng 1, rewrite PASS vòng sau:**

```json
{
  "success": true,
  "data": {
    "results": ["..."],
    "cragTrace": {
      "evaluatorScore": 0.72,
      "rewriteTrace": [
        {
          "round": 1,
          "originalQuery": "cach tao flow pega",
          "rewrittenQuery": "tao moi Rule-Obj-Flow trong Pega",
          "tokenCost": 45,
          "strategyUsed": "synonym_expansion"
        }
      ],
      "fallbackTrace": []
    }
  }
}
```

**Output — trường hợp 3: hết mọi nguồn → structured refusal (không bao giờ là chuỗi trần):**

```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "NOT_ENOUGH_DATA",
    "message": "Khong du du lieu lien quan. Da thu: hybrid_rrf, rewrite_round_1, rewrite_round_2, rewrite_round_3, kb_semantic, code_search, kb_graph_query. Ly do: evaluator score 0.280 < threshold 0.650, rewrite exhausted (3 rounds), fallback chain exhausted."
  }
}
```

`[EVIDENCE REQUIRED: capture response thật cho cả 3 trường hợp trên build UAT]`

### 2.2 Gọi qua HTTP (client không dùng MCP)

```
POST /api/v1/memory/search
Authorization: Bearer <JWT>
Content-Type: application/json
```

Body và response **giống hệt** schema `mem_search` ở mục 2.1.

### 2.3 Đọc trace CRAG trong kết quả

| Trường bạn thấy | Cách đọc |
|-----------------|----------|
| `evaluatorScore` (0–1) | Độ liên quan của context so với câu hỏi. Cao hơn ngưỡng (mặc định 0.65) → dùng được |
| `evaluatorVerdict` | `PASS` / `FAIL` so với `evaluatorThreshold` |
| `rewriteTrace[]` | Các vòng viết lại đã thử: `round`, `rewrittenQuery`, `strategyUsed` (`synonym_expansion` / `query_decomposition` / `hypernym_generalization`), `tokenCost` |
| `fallbackTrace[]` | Các nguồn dự phòng đã thử: `leg` (`kb_semantic` / `code_search` / `kb_graph_query`), `resultsFound`, `sourceUsed` |
| `matchType` của kết quả | `hybrid` = pipeline chính; `vector_fallback` / `code_fallback` / `graph_fallback` = đến từ nguồn dự phòng tương ứng — bạn biết chính xác câu trả lời đến từ đâu |
| `contributing[]` | Các leg (bm25/vector/graph/code) đã góp phần tạo ra kết quả này |

### 2.4 Bật / tắt và chỉnh cấu hình (biến môi trường)

| Biến môi trường | Mặc định | Ý nghĩa |
|-----------------|----------|---------|
| `KB_HYBRID_SEARCH_ENABLED` | `0` (OFF) | **Tổng công tắc**: OFF = không hybrid, không CRAG (prod dark); ON = hybrid + CRAG active |
| `CRAG_EVALUATOR_THRESHOLD` | `0.65` | Ngưỡng PASS của evaluator. Hạ xuống → dễ PASS hơn (nhiều kết quả, kém chọn lọc); nâng lên → khắt khe hơn |
| `CRAG_EVALUATOR_MODE` | `heuristic` | `heuristic` (nhanh, mặc định) hoặc `llm` (grader LLM, timeout cứng 2s, lỗi tự rơi về heuristic) |
| `CRAG_REWRITE_MAX_ROUNDS` | `3` | Số vòng viết lại tối đa |
| `CRAG_REWRITE_TOKEN_BUDGET` | `500` | Tổng ngân sách token cho toàn bộ vòng viết lại |
| `CRAG_FALLBACK_ENABLED` | `true` | `false` = dừng ở bước viết lại, không chạy fallback chain |

**Thứ tự flag:** `KB_HYBRID_SEARCH_ENABLED=0` → không CRAG; `=1` → CRAG active; nếu đồng thời `CRAG_FALLBACK_ENABLED=false` → chỉ evaluator + rewrite (không fallback).

**Rollback khẩn cấp:** đặt `KB_HYBRID_SEARCH_ENABLED=0` — hiệu lực ngay, không cần revert code, không đụng dữ liệu.

---

## 3. Key Elements Table

Bảng tra cứu nhanh mọi thành phần bạn sẽ gặp khi dùng CRAG.

### 3.1 Thành phần hệ thống

| Thành phần | Vai trò | Bạn tương tác thế nào |
|------------|---------|----------------------|
| Retrieval Evaluator | Chấm điểm 0–1, so ngưỡng, ghi verdict | Xem qua `evaluatorScore`/`evaluatorVerdict` trong response |
| Query Rewriter | Sinh tối đa 3 biến thể truy vấn trong ngân sách token | Xem qua `rewriteTrace[]`; nhận thấy khi kết quả đến từ biến thể câu hỏi khác với câu gốc |
| Fallback Chain | Thử 3 nguồn dự phòng theo thứ tự cố định | Xem qua `fallbackTrace[]` và `matchType: *_fallback` |
| CompositeScorer | Xếp hạng cuối (tie-breaker) — **giữ nguyên, CRAG không re-rank** | Không thay đổi so với trước |
| Governed Audit | Ghi mọi quyết định CRAG kèm actor (B-22), query đã hash — không PII (B-19) | Admin xem bảng `memory_audit` (mục 4.3) |

### 3.2 Tham số `mem_search` liên quan CRAG

| Tham số | Bắt buộc | Mặc định | Ghi chú |
|---------|----------|----------|---------|
| `query` | ✅ | — | 1–500 ký tự, không ký tự điều khiển |
| `projectId` | ✅ | — | Bắt buộc (fail-closed IC-52); mọi leg CRAG đều bọc scope project này |
| `limit` | ❌ | 10 | 1–50 |
| `includeMetadata` | ❌ | `false` | Bật để nhận `evaluatorScore`, `rewriteTrace`, `fallbackTrace` |
| `type`, `tags`, `module`, `scope`, `source_prefix`, `max_context_tokens` | ❌ | — | Bộ lọc giữ nguyên hành vi cũ |

### 3.3 Mã lỗi trong response

| `error.code` | Khi nào xảy ra | Ý nghĩa với bạn |
|--------------|----------------|-----------------|
| `NOT_ENOUGH_DATA` | Evaluator FAIL + hết vòng rewrite + hết fallback chain | KB chưa có dữ liệu liên quan — xem `sourcesTried` để biết đã thử những gì (điều kiện chia sẻ policy với SA4E-462 phía generation) |
| `PROJECT_CONTEXT_REQUIRED` | Thiếu/không hợp lệ `projectId` | Lỗi **caller**, không phải "không có kết quả" — bổ sung projectId rồi gọi lại; CRAG không hề được chạy |

### 3.4 Audit events (cho admin)

| Operation trong `memory_audit` | Ghi khi nào | Trường chính |
|-------------------------------|-------------|--------------|
| `CRAG_EVALUATOR` | Mỗi lần chấm điểm | actor, queryHash, projectId, score, verdict, threshold, mode, resultCount |
| `CRAG_REWRITE` | Mỗi vòng viết lại | actor, round, originalQueryHash, rewrittenQueryHash, tokenCost, strategy |
| `CRAG_FALLBACK` | Mỗi leg fallback | actor, leg, resultsFound, sourceUsed |
| `CRAG_FALLBACK_ERROR` | Một leg lỗi | actor, leg, error |
| `CRAG_REFUSAL` | Hết mọi nguồn | actor, reason, sourcesTried, evaluatorScore, rewriteRounds, fallbackLegsAttempted |

> Log write là **non-blocking** — lỗi ghi audit không làm fail search của bạn.

---

## 4. Troubleshooting

### 4.1 Sự cố thường gặp

| # | Hiện tượng | Nguyên nhân | Cách xử lý |
|---|-----------|-------------|-----------|
| 1 | `PROJECT_CONTEXT_REQUIRED` | Thiếu `projectId` hoặc project không tồn tại trong registry | Thêm `projectId` hợp lệ vào lời gọi. Đây là lỗi phía caller — CRAG bị chặn trước khi chạy |
| 2 | `NOT_ENOUGH_DATA` — "Không đủ dữ liệu liên quan. Đã thử: ..." | KB không có nội dung liên quan sau toàn bộ corrective loop (điểm < ngưỡng, hết 3 vòng rewrite, hết 3 nguồn fallback) | (a) Nạp/ingest tài liệu liên quan vào KB của project; (b) thử diễn đạt câu hỏi khác — chính xác hơn; (c) admin hạ `CRAG_EVALUATOR_THRESHOLD` nếu muốn nới lỏng (đổi lại là kết quả kém chọn lọc hơn) |
| 3 | "Tìm kiếm không khả dụng lúc này" | H6 OFF (`KB_HYBRID_SEARCH_ENABLED=0`) và legacy path không cấu hình | Bật `KB_HYBRID_SEARCH_ENABLED=1` (UAT/Dev) hoặc kiểm tra cấu hình legacy path |
| 4 | Trace báo `tokenBudgetExceeded` / rewrite dừng sớm | Ngân sách 500 tokens cạn trước khi hết 3 vòng | Admin tăng `CRAG_REWRITE_TOKEN_BUDGET`; hoặc đơn giản hóa câu hỏi (câu hỏi quá dài/đa ý) |
| 5 | Kết quả có `matchType: code_fallback` hoặc `graph_fallback` | Hybrid + rewrite yếu → fallback chain thắng ở leg code/graph | **Bình thường** — đó là dữ liệu thật từ nguồn dự phòng. Nếu thường xuyên xảy ra với một chủ đề: cân nhắc nạp thêm docs KB cho chủ đề đó |
| 6 | Câu hỏi Pega trước đây có fallback giờ không? | Gate Pega đã **bị xóa** — fallback giờ áp dụng cho toàn KB theo thứ tự cố định | Không cần hành động; query Pega vẫn chạy bình thường (đã có test regression T-ACD.2.2) |
| 7 | Search chậm hơn trước | CRAG thêm latency: evaluator ≤50ms, mỗi vòng rewrite ≤30ms, mỗi leg fallback ≤200ms (p95); tổng thêm ≤800ms p95 | Nếu vượt ngưỡng: kiểm tra metrics `crag.total_added_latency.p95`; rollback nhanh bằng `KB_HYBRID_SEARCH_ENABLED=0` |
| 8 | Nghi ngờ kết quả "bịa" | — | **Không thể xảy ra theo design** (T-ACD.6.2): hệ thống chỉ trả kết quả thật hoặc structured refusal. Nếu thấy bất thường, báo SM kèm `queryHash` + timestamp từ audit log |

### 4.2 Kiểm tra sức khỏe

| Endpoint | Kiểm tra | Kỳ vọng |
|----------|----------|---------|
| `GET /health` | Process còn sống | 200 OK |
| `GET /api/v1/memory/health` | DB + Vector + Graph + Embedding service | Các thành phần reachable; ONNX model loaded hoặc hash fallback active |

### 4.3 Logs & audit

| Nơi xem | Nội dung | Hữu ích khi |
|---------|----------|-------------|
| stdout/file (Pino JSON, service `retrieval-evaluator` / `query-rewriter` / `fallback-chain`) | Điểm, verdict, ngưỡng, số vòng, leg — query đã hash (`queryHash`), không PII | Debug hành vi search cụ thể |
| Bảng `memory_audit` — operation `CRAG_*` | Audit có actor attribution (B-22), retention 1 năm | Truy vết ai gọi gì, khi nào; đối soát evidence |
| Metrics `crag.*` (verdict.pass_rate, rewrite.rounds_avg, fallback.exhaustion_rate, refusal.rate) | Telemetry vận hành | Admin đánh giá chất lượng truy xuất theo thời gian |

### 4.4 FAQ

**Hỏi: Tôi có phải đổi cách gọi `mem_search` không?**
Đáp: Không. Schema input giữ nguyên; chỉ có `includeMetadata` là mới (tùy chọn). Behavior thay đổi phía sau.

**Hỏi: CRAG có làm thay đổi thứ tự kết quả không?**
Đáp: Không. CompositeScorer vẫn là tie-breaker cuối; CRAG chỉ quyết định *chấp nhận / viết lại / fallback*, không re-rank.

**Hỏi: Production có bật CRAG không?**
Đáp: Chưa — prod giữ `KB_HYBRID_SEARCH_ENABLED=0` (dark launch). Bật chỉ sau khi User duyệt deploy prod (theo ràng buộc ZERO-WRITE + C8 của Wave 2).

**Hỏi: Dữ liệu KB có bị ghi đè bởi CRAG không?**
Đáp: Không. CRAG chỉ **đọc**. Trace CRAG chỉ tồn tại trong response (tạm thời) và audit log — không có bảng/schema mới nào chạm dữ liệu vector/KB.

**Hỏi: Muốn "dễ" hơn cho evaluator?**
Đáp: Hạ `CRAG_EVALUATOR_THRESHOLD` (ví dụ 0.55). Ngưỡng thấp = ít refusal, chấp nhận context yếu hơn. Đang có kế hoạch calibrate ngưỡng mặc định 0.65 trên dữ liệu UAT (OI-470.2).

---

## 5. Tài liệu liên quan

| Tài liệu | Vị trí |
|----------|--------|
| BRD v1.0 | `documents/SA4E-470/BRD.md` |
| FSD v1.0 | `documents/SA4E-470/FSD.md` |
| TDD v1.0 (contract nguồn của guide này) | `documents/SA4E-470/TDD.md` |
| Test plan / test cases | `documents/SA4E-470/STP.md` · `STC.md` |
| Quy tắc evidence UG | `.opencode/rules/sdlc/ug-evidence.md` |

### Thuật ngữ nhanh

| Thuật ngữ | Nghĩa |
|-----------|-------|
| CRAG | Corrective RAG — chấm điểm truy xuất, viết lại truy vấn, fallback trước khi sinh câu trả lời |
| Evaluator threshold | Ngưỡng điểm PASS (mặc định 0.65) |
| Fallback leg | Một nguồn dự phòng trong chuỗi: `kb_semantic` → `code_search` → `kb_graph_query` |
| Structured refusal | Response `success: false` kèm lý do + `sourcesTried` + trace — thay thế chuỗi trần cũ |
| H6 flag | `KB_HYBRID_SEARCH_ENABLED` — công tắc gate cho hybrid + CRAG (dark mặc định) |

---

*UG v1.0-DRAFT — soạn bởi DEV Agent theo TDD v1.0 (2026-12-22). Cần cập nhật lại các ví dụ bằng evidence thật từ build UAT sau khi implement (xem Evidence status ở đầu file).*
