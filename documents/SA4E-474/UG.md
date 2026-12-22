# User Guide — SA4E-474: Self-Learning Loop for KB

## Overview

**Feature:** Self-Learning Loop — cơ chế tự học của Knowledge Base (KB). Trước đây 3 bảng lõi (`citations`, `quality_scores`, `kb_promotion_queue`) đã có sẵn trong schema nhưng không bao giờ nhận dữ liệu (0 rows). SA4E-474 kết nối chúng thành một vòng lặp khép kín: **mỗi câu trả lời ghi citation thật → mỗi entry được chấm điểm chất lượng từ tín hiệu thật → entry đủ điều kiện vào hàng chờ thăng hạng (promotion queue) do Admin duyệt → outcome feedback điều chỉnh điểm và thứ hạng cho các lần truy vấn sau.**

**Vòng lặp hoạt động thế nào (automatic, không cần thao tác của user):**

1. **Citations** — Mỗi câu trả lời của AI agent được ghi lại kèm nguồn trích dẫn thực tế (chunk / file / page) từ context đã dùng. Nguồn trích luôn lấy từ context thật, **không bao giờ bịa** (AC-H.1).
2. **Quality scores** — Entry được trả lời sẽ nhận điểm chất lượng 0–100 từ 4 tín hiệu thật:

   | Dimension | Trọng số | Ý nghĩa |
   |-----------|---------|---------|
   | Faithfulness | 30% | Câu trả lời có bám sát nguồn trích dẫn không (đo bằng semantic similarity) |
   | Token coverage | 25% | Bao nhiêu % token của câu trả lời được citations che phủ |
   | Outcome | 25% | Phản hồi sử dụng: `success`=100, `partial`=50, `fail`=0 (khởi tạo trung tính = 50) |
   | Confidence | 20% | Điểm retrieval (RRF) + độ tin cậy của generation |

3. **Promotion queue** — Entry USER-scope đủ tiêu chí (tối thiểu 2/4 điều kiện, trong đó quality_score ≥ 70 là điều kiện then chốt) tự động vào hàng chờ `kb_promotion_queue` với trạng thái `PENDING`. **Hệ thống không bao giờ tự nâng scope** — luôn cần Admin duyệt (governance guardrail).
4. **Feedback loop** — Ghi nhận outcome (`mem_outcome`) cập nhật điểm chất lượng → `CompositeScorer` nhân thêm `quality_factor` khi xếp hạng → các lần tìm kiếm sau trả về kết quả liên quan hơn.

**End Users:** KB Curator / Admin (duyệt promotion queue, xem metrics), Operator (giám sát sức khỏe vòng lặp), AI Agent / Developer (gửi outcome feedback qua MCP).

**Requirements:**
- Backend Hono đang chạy (mặc định port 48721); DB SQLite (dev/test) hoặc PostgreSQL (UAT/prod) — mọi luồng ghi/review hoạt động giống nhau trên cả hai engine
- JWT Bearer token với vai trò **KB Curator / Admin** cho các endpoint `/admin/kb/*`
- MCP access tới các tool `mem_outcome`, `mem_promote` (đã có sẵn trong tool surface `memory`)
- Feature phụ thuộc SA4E-461 (Hybrid Retrieval — context có nhãn nguồn) và SA4E-462 (Generation Service — citations thật); bật theo đợt KB RAG Pipeline

> **Ghi chú trạng thái tài liệu:** Các ví dụ request/response dưới đây bám theo hợp đồng API trong TDD v1.0 §3 và FSD v1.1. Cần verify lại với build đang chạy tại UAT trước khi phát hành chính thức.

---

## How to Use

### 1. Xem và duyệt Promotion Queue (Admin Review)

**Description:** Các entry USER-scope đáp ứng tiêu chí thăng hạng (≥ 2 trong 4 điều kiện: citations ≥ 2 (+30), access_count ≥ 5 (+25), quality_score ≥ 70 (+25), cross-agent cites ≥ 2 (+20); tuổi entry ≥ 24h) xuất hiện trong hàng chờ với trạng thái `PENDING`. Admin duyệt từng candidate: **Approve** nâng scope entry (USER → PROJECT), **Reject** đặt cooldown (mặc định 30 ngày) trước khi entry có thể được đề xuất lại.

**Authentication:** `Authorization: Bearer <jwt-token>` — vai trò KB Curator/Admin.

**Bước 1 — Xem hàng chờ:**

```bash
curl -X GET "http://localhost:48721/admin/kb/promotion-queue?status=PENDING&limit=50" \
  -H "Authorization: Bearer <jwt-token>"
```

| Query Parameter | Type | Required | Mô tả |
|-----------------|------|----------|-------|
| status | string | No | `PENDING` (mặc định) \| `APPROVED` \| `REJECTED` \| `ALL` |
| limit | integer | No | Số dòng mỗi trang (1–200, mặc định 50) |
| offset | integer | No | Vị trí phân trang |

**Response Example:**
```json
{
  "items": [
    {
      "promotion_id": "promo-1703234567-abc123",
      "entry_id": 123,
      "source_tier": "USER",
      "target_tier": "PROJECT",
      "reason": "citations=3; access_count=12; quality=78",
      "score": 80,
      "status": "PENDING",
      "review_comment": null,
      "reviewed_by": null,
      "reviewed_at": null,
      "cooldown_until": null,
      "created_at": "2026-12-22T10:00:00Z"
    }
  ],
  "total": 1
}
```

**Bước 2 — Approve (nâng scope entry):**

```bash
curl -X POST "http://localhost:48721/admin/kb/promotion-queue/promo-1703234567-abc123/approve" \
  -H "Authorization: Bearer <jwt-token>" \
  -H "Content-Type: application/json" \
  -d '{"review_comment": "Approved — high quality entry with strong citations"}'
```

**Response:**
```json
{
  "promotion_id": "promo-1703234567-abc123",
  "status": "APPROVED",
  "entry_scope": "PROJECT"
}
```

**Bước 3 — Reject (từ chối + cooldown):**

```bash
curl -X POST "http://localhost:48721/admin/kb/promotion-queue/promo-1703234567-abc123/reject" \
  -H "Authorization: Bearer <jwt-token>" \
  -H "Content-Type: application/json" \
  -d '{"review_comment": "Insufficient cross-agent citations", "cooldown_days": 14}'
```

**Response:**
```json
{
  "promotion_id": "promo-1703234567-abc123",
  "status": "REJECTED",
  "cooldown_until": "2027-01-05T10:00:00Z"
}
```

| Body Parameter | Type | Required | Validation |
|----------------|------|----------|------------|
| review_comment | string | No | Tối đa 1000 ký tự; tự động mask PII/secret trước khi lưu |
| cooldown_days | integer | No (reject) | 1–365, mặc định 30 |

**Key Behaviors:**
- Chỉ candidate đang `PENDING` mới duyệt được — candidate `APPROVED`/`REJECTED` trả lỗi `409 NOT_PENDING`
- Entry đã archived không thể thăng hạng — trả lỗi `409 ENTRY_ARCHIVED`
- Entry bị REJECTED bị loại khỏi các lần scan tiếp theo cho tới khi hết `cooldown_until` (AC-H.4)
- Review comment được quét PII/credential và mask tự động — không lưu dữ liệu nhạy cảm

### 2. Gửi Outcome Feedback qua MCP `mem_outcome`

**Description:** Đóng vòng lặp học: sau khi dùng một entry (agent hoặc user đánh giá câu trả lời chính xác/không), gọi `mem_outcome` để cập nhật dimension `outcome` (success=100, partial=50, fail=0), tính lại `total_score`, đồng bộ `knowledge_entries.quality_score`, và ảnh hưởng thứ hạng ở các lần truy vấn tiếp theo.

**MCP Tool Call Example:**
```typescript
tools.code_intel.execute_dynamic_tool({
  toolName: "mem_outcome",
  arguments: {
    entry_id: 123,
    outcome: "success",
    context: "Answer was accurate and complete",
    agent_name: "dev-agent"
  }
})
```

**Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| entry_id | number | Yes | ID của knowledge entry |
| outcome | string | Yes | `success` \| `fail` \| `partial` |
| context | string | No | Ghi chú ngữ cảnh sử dụng (tối đa 500 ký tự) |
| agent_name | string | No | Tên agent ghi nhận outcome |

**Expected Behavior:**
- Dimension `outcome` được cập nhật; các dimension khác giữ nguyên; `total_score` được tính lại theo trọng số
- Ghi nhận outcome cho entry chưa từng được chấm điểm: tạo row mới (các dimension khác = trung tính), sẽ cập nhật đủ khi có câu trả lời tiếp theo

### 3. Kích hoạt Promotion Scan qua MCP `mem_promote`

**Description:** Promotion scanner tự chạy theo lịch (mặc định mỗi 6 giờ); cần quét ngay thì dùng `mem_promote` — hoặc để duyệt trực tiếp qua MCP thay vì REST.

**MCP Tool Call Example:**
```typescript
// Quét candidate ngay lập tức
tools.code_intel.execute_dynamic_tool({
  toolName: "mem_promote",
  arguments: { action: "scan", limit: 50 }
})

// Duyệt qua MCP
tools.code_intel.execute_dynamic_tool({
  toolName: "mem_promote",
  arguments: { action: "approve", entry_id: 123, reviewer: "admin-01", comment: "Quality 85, 3 citations" }
})
```

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| action | string | Yes | `scan` \| `list` \| `approve` \| `reject` \| `request_shared` \| `promote_on_merge` |
| entry_id | number | (approve/reject) | Entry cần duyệt |
| ticket_key | string | (promote_on_merge) | Thăng hạng toàn bộ entry USER của ticket lên PROJECT |
| reviewer / comment / reason | string | No | Thông tin review (PII-free) |
| limit | number | No | Số candidate tối đa khi scan |

### 4. Xem Loop Metrics (giám sát sức khỏe vòng lặp)

**Description:** 4 chỉ số đo lường vòng lặp tự học (AC-H.6): số citations đã ghi, số entry đã được chấm điểm, số candidate promotion theo trạng thái, và promote rate.

```bash
curl -X GET "http://localhost:48721/admin/kb/loop-metrics" \
  -H "Authorization: Bearer <jwt-token>"
```

**Response Example:**
```json
{
  "citations_recorded": 1247,
  "entries_scored": 892,
  "promotion_candidates": {
    "pending": 12,
    "approved": 45,
    "rejected": 8
  },
  "promote_rate": 84.9,
  "computed_at": "2026-12-22T10:30:00Z"
}
```

**Đọc chỉ số:**

| Chỉ số | Ý nghĩa | Cách đọc |
|--------|---------|----------|
| citations_recorded | Tổng số dòng trong bảng `citations` | 0 = loop chưa ghi citation nào → kiểm tra Generation Service (SA4E-462) đã wired chưa |
| entries_scored | Tổng số dòng trong bảng `quality_scores` | Tăng chậm so với citations là bình thường (mỗi entry 1 row, mỗi answer nhiều citations) |
| promotion_candidates | Số candidate theo `pending/approved/rejected` | `pending` cao kéo dài → cần Admin duyệt; kiểm tra hàng chờ |
| promote_rate | = approved / (approved + rejected) × 100 | ≥ 80% tốt; thấp nghĩa là scanner đề xuất quá rộng — xem lại tiêu chí/review |
| computed_at | Thời điểm tính metrics | Real-time từ DB (không cache quá 5 phút) |

---

## Key Elements Table

| Component / API | Type | Description | Authentication |
|-----------------|------|-------------|----------------|
| `GET /admin/kb/promotion-queue` | HTTP API | Liệt kê candidate thăng hạng (lọc theo status, phân trang) | JWT — KB Curator/Admin |
| `POST /admin/kb/promotion-queue/{promotion_id}/approve` | HTTP API | Duyệt candidate → nâng scope entry (USER → PROJECT) | JWT — KB Curator/Admin |
| `POST /admin/kb/promotion-queue/{promotion_id}/reject` | HTTP API | Từ chối candidate → đặt cooldown (1–365 ngày, mặc định 30) | JWT — KB Curator/Admin |
| `GET /admin/kb/loop-metrics` | HTTP API | 4 chỉ số sức khỏe vòng lặp + promote_rate | JWT — KB Curator/Admin/Operator |
| `mem_outcome` | MCP Tool | Ghi outcome feedback (success/fail/partial) → cập nhật quality score | MCP session |
| `mem_promote` | MCP Tool | Kích hoạt scan / duyệt promotion trực tiếp qua MCP | MCP session |
| `citations` | DB Table | Mỗi citation = 1 câu trả lời trỏ tới nguồn thật (entry_id, cited_by, context chunk/file/page) — unique (entry_id, cited_by, context) | Internal (async write) |
| `quality_scores` | DB Table | Điểm chất lượng 0–100 theo entry + breakdown 4 dimensions (JSON) | Internal (async write) |
| `kb_promotion_queue` | DB Table | Hàng chờ thăng hạng: PENDING → APPROVED/REJECTED + cooldown_until | Internal + Admin review |
| `knowledge_entries.quality_score` | DB Column | Điểm denormalized đồng bộ từ `quality_scores` — đầu vào cho promotion rules và ranking | Internal |
| `quality_factor` (CompositeScorer) | Ranking Strategy | Nhân tố xếp hạng mới: quality 0 → hệ số 0.5, quality 50 → 1.0 (trung tính), quality 100 → 1.5 | Internal |
| PII/Secret Masking (Wave-1') | Protection | Mọi ghi vào loop (citations context, dimensions, reason, review_comment) đều qua `PiiDetector` + `CredentialDetector` + `ContentMasker` | Internal |

**Tiêu chí promotion (tham khảo khi duyệt):** citations ≥ 2 (+30 điểm) · access_count ≥ 5 (+25) · quality_score ≥ 70 (+25) · cross-agent cites ≥ 2 (+20) — cần tối thiểu 2 điều kiện đạt và tổng điểm đạt ngưỡng. `autoApproveToProject` luôn `false`.

---

## Troubleshooting Table

| Issue | Error Code / Symptom | Root Cause | Resolution |
|-------|----------------------|------------|------------|
| Không duyệt được candidate | `409 NOT_PENDING` — "Only PENDING candidates can be reviewed" | Candidate đã APPROVED/REJECTED từ trước | Xem lại danh sách với `?status=PENDING`; mỗi candidate chỉ duyệt một lần |
| Approve thất bại dù entry hợp lệ | `409 ENTRY_ARCHIVED` — "Entry is archived; cannot promote" | Entry đã bị archive sau khi vào hàng chờ | Bỏ qua candidate này; chọn Reject với comment "Entry archived" nếu cần ghi nhận |
| Không tìm thấy candidate | `404 PROMOTION_NOT_FOUND` | `promotion_id` sai hoặc entry đã bị xóa (cascade) | Lấy lại `promotion_id` từ `GET /admin/kb/promotion-queue` |
| Comment bị từ chối | `400 VALIDATION_ERROR` — "Comment too long (max 1000 characters)" | `review_comment` vượt 1000 ký tự | Rút gọn comment; lưu chi tiết ở nơi khác nếu cần |
| Cooldown bị từ chối | `400 VALIDATION_ERROR` — "Cooldown must be 1-365 days" | `cooldown_days` ngoài khoảng 1–365 | Dùng giá trị trong khoảng; bỏ qua tham số để dùng mặc định 30 |
| Entry bị từ chối cứ quay lại hàng chờ | Candidate REJECTED xuất hiện lại sau khi scan | Cooldown đã hết hạn (`cooldown_until` < now) — hành vi đúng | Reject lại với `cooldown_days` dài hơn nếu entry vẫn chưa đạt |
| Không bao giờ có candidate nào | Queue trống, metrics `promotion_candidates: 0` | Entry chưa đạt ≥ 2/4 tiêu chí; tuổi entry < 24h; hoặc `citations`/`quality_scores` đang 0 rows (loop chưa wired) | Kiểm tra `GET /admin/kb/loop-metrics`; xác nhận SA4E-461/SA4E-462 đã tích hợp; đợi đủ 24h tuổi entry |
| Metrics toàn số 0 | `citations_recorded: 0`, `entries_scored: 0` | Vòng lặp chưa được kích hoạt — upstream (retrieval/generation) chưa ghi evidence | Xác nhận Generation Service truyền `evidenceIds` + signals vào dispatcher; kiểm tra log `citations.recorded` / `quality.scored` |
| Thang điểm không thay đổi | `total_score` giống nhau mọi entry | vi phạm BR-QS-06 (constant score là defect) | Báo defect — score phải biến thiên theo tín hiệu; kèm `entry_id` + `dimensions` JSON làm bằng chứng |
| Lỗi xác thực khi gọi admin API | `401 UNAUTHORIZED` / `403 FORBIDDEN` | Thiếu/ sai JWT; token không mang vai trò KB Curator/Admin | Cấp JWT đúng vai trò; Operator chỉ gọi được `loop-metrics`, không duyệt được queue |
| Ghi citation thất bại im lặng | Response trả `skipped` > 0 | Evidence ID không map được sang `retrieval_evidence` hoặc chunk không tồn tại | Soi evidence IDs từ retrieval; đảm bảo Hybrid Retrieval đã ghi `retrieval_evidence` (SA4E-461) |
| Lỗi hệ thống khi ghi/scoring | `500 INTERNAL_ERROR` | Lỗi DB / embedding service | Writes là async fire-and-forget — không ảnh hưởng câu trả lời; quality scoring retry 1 lần; xem log Pino để traced theo `X-Request-ID` |

### Error Codes Reference

| Error Code | HTTP | Description | Category |
|------------|------|-------------|----------|
| `VALIDATION_ERROR` | 400 | Body/tham số không hợp lệ (comment > 1000 ký tự, cooldown ngoài 1–365, outcome ngoài enum) | Client Error |
| `ENTRY_NOT_FOUND` | 404 | `entry_id` không tồn tại trong `knowledge_entries` | Not Found |
| `PROMOTION_NOT_FOUND` | 404 | `promotion_id` không tồn tại trong hàng chờ | Not Found |
| `NOT_PENDING` | 409 | Chỉ candidate `PENDING` mới được duyệt | Conflict |
| `ENTRY_ARCHIVED` | 409 | Entry đã archived — không thể thăng hạng | Conflict |
| `UNAUTHORIZED` | 401 | Thiếu/ sai JWT token | Auth |
| `FORBIDDEN` | 403 | Vai trò không đủ (cần KB Curator/Admin) | Auth |
| `INTERNAL_ERROR` | 500 | Lỗi DB / embedding (có retry, async — không block câu trả lời) | Server Error |

### Logs

| Log Location | Content | Useful For |
|--------------|---------|------------|
| stdout / Docker logs (Pino) | `citations.recorded`, `quality.scored`, `quality.updated`, `promotion.queued`, `promotion.reviewed` — kèm entry_id, counts | Truy vết vòng lặp; đếm recorded/skipped |
| Pino WARN | Faithfulness fallback = 50 khi embedding service down; cooldown default 30 ngày khi tính lỗi | Phát hiện degraded mode |
| Pino ERROR | DB write failures (async, đã retry), masking failure fallback `[MASKED]` | Debug lỗi ghi loop |

### FAQ

**Q: Hệ thống có tự động nâng scope entry không?**
A: Không bao giờ. `autoApproveToProject = false` là guardrail bắt buộc — mọi lần thăng hạng USER → PROJECT đều phải qua một người duyệt (Approve API hoặc `mem_promote` approve).

**Q: Điểm quality ban đầu của entry chưa từng có outcome là bao nhiêu?**
A: Dimension `outcome` khởi tạo trung tính = 50. Sau khi có feedback `mem_outcome`, nó thành 100 (success) / 50 (partial) / 0 (fail) và `total_score` được tính lại.

**Q: Tại sao citation của tôi bị `skipped`?**
A: Citation chỉ ghi khi evidence tồn tại trong `retrieval_evidence` và chunk/file/page hợp lệ. Nguồn trích luôn là context thật dùng để tạo câu trả lời — không bao giờ tự tạo citation.

**Q: Rejected entry bao giờ được đề xuất lại?**
A: Sau khi `cooldown_until` hết hạn (mặc định 30 ngày, cấu hình được 1–365 ngày khi reject).

**Q: Metrics có được cache không?**
A: Không — metrics query trực tiếp từ DB (COUNT aggregates), phản ánh trạng thái hiện tại (không cache quá 5 phút theo BR-MET-04).

---

## Related Documents

| Document | Location |
|----------|----------|
| BRD | documents/SA4E-474/BRD.md |
| FSD | documents/SA4E-474/FSD.md |
| TDD | documents/SA4E-474/TDD.md |
| Test Data | documents/SA4E-474/testdata/ (admin-review, promotion-queue, quality-scoring, citation CSVs) |
| Jira | https://jiraassist.atlassian.net/browse/SA4E-474 |
