# User Guide — Generation Service (KB RAG Pipeline)

> **Dành cho:** Developer / KB consumer gọi API backend **SDLC Agents 4 Enterprise**  
> **Phiên bản tài liệu:** 1.0 · **Ticket:** SA4E-462 · **Epic:** SA4E-459 (Wave 4)  
> **Ngày:** 2026-12-23  
> **Trạng thái:** ⚠️ **DRAFT — pre-implementation (chưa có evidence runtime).** Feature chưa được implement. Mọi ví dụ request/response dưới đây là **thiết kế theo TDD SA4E-462 v1.0**, chưa phải output chạy thật. Các vị trí bắt buộc có bằng chứng runtime được đánh dấu `[EVIDENCE REQUIRED: lý do]`.

---

Generation Service là chặng cuối của KB RAG Pipeline. Bạn gửi một câu hỏi, hệ thống lấy context từ Knowledge Base, tự đánh giá "đủ dữ liệu chưa?", rồi trả về **câu trả lời có trích dẫn nguồn (citations)**. Khi KB không đủ dữ liệu, nó **từ chối trung thực** kèm gợi ý — không bao giờ bịa câu trả lời.

---

## 1. Generation Service là gì?

### 1.1 Nó làm gì cho bạn

| Bạn gửi | Bạn nhận |
|---------|----------|
| Một câu hỏi (query), tiếng Việt hoặc English | Câu trả lời grounded — chỉ dựa trên tài liệu trong KB |
| JWT + project context | Citations: mỗi trích dẫn map về file/page/chunk thật, kèm quote nguyên văn |
| (Tuỳ chọn) `options` tinh chỉnh | `loopTrace`: log từng vòng tự tinh chỉnh — thấy được hệ thống đã cố hết sức chưa |

### 1.2 Ai dùng

- **KB consumer / AI agent** — hỏi đáp tri thức qua API, cần kiểm chứng nguồn của từng claim.
- **Developer tích hợp** — gọi `POST /api/v1/generate` từ tool hoặc service của mình.
- **Operator / admin** — theo dõi metrics vòng lặp và tỷ lệ refusal (xem §2.7).

### 1.3 Ba cam kết khi dùng

1. **Câu trả lời có nguồn.** Mỗi claim quan trọng trong answer kèm marker `[1]`, `[2]`… map về file/page/chunk thật. Quote trong citation phải xuất hiện **nguyên văn** trong chunk (verbatim check) — citation bịa sẽ bị loại trước khi trả về.
2. **Vòng lặp đủ-context có giới hạn.** Nếu context lần đầu chưa đủ, hệ thống tự tinh chỉnh tối đa **3 vòng** trong ngân sách token. Không bao giờ lặp vô hạn.
3. **Từ chối trung thực.** KB thiếu dữ liệu → trả refusal `NOT_ENOUGH_CONTEXT` kèm lý do + gợi ý ("Thêm tài liệu về X"). Không suy đoán, không trả answer mơ hồ.

> 🔒 **Bảo mật bạn thấy được:** answer được quét và che PII trước khi trả về; query của bạn không được lưu nguyên văn trong log (chỉ hash + độ dài).

---

## 2. Cách dùng — gọi API `/api/v1/generate`

### 2.1 Điều kiện trước khi gọi

| Cần | Cách gửi | Ghi chú |
|-----|----------|---------|
| JWT hợp lệ | header `Authorization: Bearer <JWT>` | Bắt buộc — thiếu/sai → lỗi xác thực |
| Project context | header `X-Project-Id: <project-id>` | Bắt buộc — thiếu → `PROJECT_CONTEXT_REQUIRED` |
| Query | body JSON, 1–4.000 ký tự | Ký tự điều khiển bị tự động loại bỏ |

### 2.2 Request mẫu (curl)

```bash
BASE_URL="https://<backend-của-bạn>"

curl -s -X POST "$BASE_URL/api/v1/generate" \
  -H "Authorization: Bearer $JWT" \
  -H "X-Project-Id: my-project" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "Làm sao cấu hình index?",
    "options": { "maxTokens": 2000, "temperature": 0.2, "loopRounds": 3 }
  }'
```

> `[EVIDENCE REQUIRED: transcript curl thật trên build có feature (request + response thật) — feature SA4E-462 chưa implement, ví dụ trên là thiết kế theo TDD §5.1]`

### 2.3 Đọc response — thành công (HTTP 200, `success: true`)

```json
{
  "success": true,
  "answer": "Để cấu hình index, bạn cần... [1] Bước tiếp theo... [2]",
  "citations": [
    { "index": 1, "entryId": "...", "sourceFile": "guide.md", "quote": "..." },
    { "index": 2, "entryId": "...", "sourceFile": "api.md", "pageNumber": 3, "quote": "..." }
  ],
  "loopTrace": [{ "round": 1, "evaluatorScore": 0.82, "action": "ACCEPT", "tokensUsed": 450 }],
  "latencyMs": 1240
}
```

Cách đọc nhanh:

- Số `[1]`, `[2]` trong `answer` khớp với `citations[].index` — dùng nó để tra nguồn của từng câu.
- `loopTrace` cho biết hệ thống chấm điểm độ đủ dữ liệu bao nhiêu vòng; `action: "ACCEPT"` ngay vòng 1 nghĩa là lần truy vấn đầu đã đủ.
- `latencyMs` là tổng thời gian xử lý (ms).

> `[EVIDENCE REQUIRED: response JSON thật từ server đang chạy để thay thế JSON minh hoạ — chưa có evidence runtime]`

### 2.4 Đọc response — từ chối (refusal)

KB thiếu dữ liệu → vẫn HTTP 200, nhưng `success: false`. Đây **không phải lỗi hệ thống** — là hành vi trung thực theo thiết kế:

```json
{
  "success": false,
  "refusal": {
    "code": "NOT_ENOUGH_CONTEXT",
    "message": "Chưa có đủ tài liệu để trả lời câu hỏi này.",
    "evaluatorScore": 0.41,
    "suggestion": "Thêm tài liệu về cấu hình index vào Knowledge Base."
  },
  "latencyMs": 2100
}
```

Bạn nên đọc `refusal.suggestion`, bổ sung tài liệu tương ứng vào KB, rồi hỏi lại.

### 2.5 Các tham số chính (`options`)

| Tham số | Kiểu | Mặc định | Ý nghĩa |
|---------|------|----------|---------|
| `options.maxTokens` | integer | 2000 | Giới hạn độ dài câu trả lời sinh ra |
| `options.temperature` | number | 0.2 | Mức sáng tạo của LLM — để thấp để answer ổn định, bám nguồn |
| `options.loopRounds` | integer | 3 (tối đa 3) | Số vòng tự tinh chỉnh khi context chưa đủ |

Giới hạn vòng lặp (theo TDD §7.1): tối đa **3 vòng**, ngân sách **2.000 tokens** cho toàn bộ vòng lặp — vượt ngân sách → dừng ngay và chuyển sang refusal.

> ℹ️ **Ghi chú nguồn:** bản FSD v1.0 nháp ghi token budget 4.000; TDD v1.0 (2026-12-23, §7.1) đã chốt 2.000 — UG này theo TDD.

### 2.6 Ví dụ luồng điển hình

Tình huống: hỏi về cấu hình, nhận answer, kiểm chứng nguồn.

| Bước | Thao tác | Kết quả mong đợi |
|------|----------|------------------|
| 1 | Gọi `POST /api/v1/generate` với câu hỏi | HTTP 200, `success: true`, `answer` chứa marker `[1]` |
| 2 | Đọc `citations` — lấy `sourceFile` + `pageNumber` + `quote` ứng với `[1]` | Biết chính xác tài liệu nào, trang nào chứa câu gốc |
| 3 | Mở file theo `sourceFile`, tìm `quote` | Quote xuất hiện nguyên văn → tin được answer |
| 4 | Hỏi lại y nguyên câu hỏi | Trả nhanh hơn — kết quả được cache 5 phút cho cùng query + project |
| 5 | (Tuỳ chọn) bật streaming để nhận từng token khi sinh | Nhận answer dạng SSE thay vì chờ trọn gói — xem §5 FAQ |

### 2.7 Các endpoint khác

| Endpoint | Method | Dùng khi nào |
|----------|--------|--------------|
| `/api/v1/generate` | POST | Luồng chính — generate đồng bộ |
| `/api/v1/generate/:id` | GET | Lấy kết quả job generate bất đồng bộ |
| `/api/v1/generate/metrics` | GET | Admin: loop metrics, refusal rate (cần JWT quyền admin) |

> `[EVIDENCE REQUIRED: endpoint async (:id) — quyết định async generation còn deferred (OI-07, jobs table đã thiết kế sẵn); endpoint metrics cần chạy thật với quyền admin để lấy mẫu output]`

---

## 3. Bảng tham chiếu trường (Key Elements)

### 3.1 Request

| Trường | Kiểu | Bắt buộc | Mô tả |
|--------|------|----------|-------|
| `query` | string | ✅ | Câu hỏi ngôn ngữ tự nhiên, 1–4.000 ký tự |
| `options` | object | ❌ | Tuỳ chọn tinh chỉnh — xem bảng §2.5 |
| header `Authorization` | Bearer JWT | ✅ | Token truy cập |
| header `X-Project-Id` | string | ✅ | Project context — dữ liệu KB được cách ly theo project |

### 3.2 Response — thành công

| Trường | Kiểu | Bắt buộc | Mô tả |
|--------|------|----------|-------|
| `success` | boolean | ✅ | `true` = có answer |
| `answer` | string | ✅ khi thành công | Câu trả lời, chứa marker `[n]` trỏ tới citations |
| `citations` | array | ✅ khi thành công | Danh sách nguồn — xem §3.3 |
| `loopTrace` | array | ✅ | Log từng vòng: `round`, `evaluatorScore`, `action` (`ACCEPT`/`RETRY`/`REFUSE`), `tokensUsed` |
| `latencyMs` | number | ✅ | Tổng thời gian xử lý (ms) |

### 3.3 Citation — phần tử của `citations[]`

| Trường | Kiểu | Bắt buộc | Mô tả |
|--------|------|----------|-------|
| `index` | number | ✅ | Khớp với marker `[n]` trong `answer` |
| `entryId` | string | ✅ | ID entry trong Knowledge Base |
| `chunkId` | string | ✅ | ID chunk — vị trí chính xác trong entry |
| `sourceFile` | string | ✅ | Đường dẫn file nguồn |
| `pageNumber` | number | ❌ | Số trang (chỉ với tài liệu phân trang) |
| `quote` | string | ✅ | Trích nguyên văn từ chunk — dùng để verify nhanh trong file |

### 3.4 Refusal — khi `success: false`

| Trường | Kiểu | Bắt buộc | Mô tả |
|--------|------|----------|-------|
| `refusal.code` | string | ✅ | `NOT_ENOUGH_CONTEXT` hoặc `ALL_ROUNDS_FAILED` |
| `refusal.message` | string | ✅ | Thông điệp tiếng Việt hiển thị cho người dùng cuối |
| `refusal.evaluatorScore` | number | ✅ | Điểm đủ-context cuối cùng (0–1, ngưỡng chấp nhận 0.65) |
| `refusal.suggestion` | string | ❌ | Gợi ý hành động — vd "Thêm tài liệu về X vào KB" |

---

## 4. Xử lý sự cố (Troubleshooting)

### 4.1 Bảng error codes

| Code | HTTP | Nguyên nhân | Bạn cần làm gì |
|------|------|-------------|----------------|
| `NOT_ENOUGH_CONTEXT` | 200 (refusal) | Context chấm điểm dưới ngưỡng 0.65 sau đủ 3 vòng tinh chỉnh — KB không có đủ dữ liệu cho câu hỏi | Không phải lỗi. Đọc `suggestion`, bổ sung tài liệu vào KB rồi hỏi lại; hoặc đặt câu hỏi rộng hơn |
| `ALL_ROUNDS_FAILED` | 200 (refusal) | Cả 3 vòng đều gặp lỗi từ LLM | Thử lại sau vài phút. Lặp lại liên tục → liên hệ platform team (kiểm tra LLM provider) |
| `TOKEN_BUDGET_EXCEEDED` | 200 (refusal) | Vòng lặp dùng quá 2.000 tokens | Câu hỏi quá phức tạp hoặc context quá dài — chia nhỏ câu hỏi, thu hẹp phạm vi, rồi hỏi lại |
| `GENERATION_TIMEOUT` | 504 | LLM xử lý quá 30 giây | Chờ vài phút rồi thử lại; giảm `maxTokens`. Kéo dài → báo ops |
| `LLM_UNAVAILABLE` | 503 | Provider LLM trả lỗi 5xx sau 2 lần retry | "Dịch vụ AI tạm thời không khả dụng" — đợi vài phút thử lại; liên hệ platform team nếu kéo dài |
| `PROJECT_CONTEXT_REQUIRED` | 400 | Thiếu header `X-Project-Id` | Thêm header `X-Project-Id: <project-id>` vào request |
| `ISOLATION_VIOLATION` | 403 | Truy cập chéo project — JWT không có quyền với project khai báo trong header | Dùng JWT của đúng project; kiểm tra `X-Project-Id` khớp với token |

### 4.2 Tra cứu nhanh hiện tượng

| Hiện tượng | Khả năng cao là | Xử lý |
|-----------|-----------------|-------|
| Response trả rất nhanh, nội dung giống lần gọi trước | Cache hit (TTL 5 phút cho cùng query + project) — hành vi đúng | Không cần làm gì; nếu vừa thêm tài liệu mới vào KB, đợi cache hết hạn rồi hỏi lại |
| `citations` có citation bị "mất" so với marker trong answer | Citation không verify được đã bị loại tự động (verbatim check) | Kiểm tra `sourceFile`/`chunkId`; nếu ảnh hưởng nhiều → báo ops kèm `loopTrace` |

> `[EVIDENCE REQUIRED: xác minh hành vi lỗi thật trên build chạy (status code, message, format body lỗi) — bảng trên là thiết kế theo TDD §3.7, chưa có evidence runtime]`

---

## 5. Câu hỏi thường gặp (FAQ)

**Hỏi: Sao hệ thống trả "không đủ dữ liệu" trong khi tôi chắc tài liệu đã có trong KB?**  
Đáp: Điểm đủ-context (0–1) phải đạt ≥ 0.65 mới sinh answer. Nếu chunk liên quan quá ngắn, quá ít, hoặc từ khoá trong câu hỏi không khớp tài liệu, điểm sẽ thấp. Thử: đặt câu hỏi dùng đúng thuật ngữ trong tài liệu, hoặc xem `suggestion` để bổ sung tài liệu rõ hơn.

**Hỏi: Citation `[1]` trong answer mà mở file không thấy quote?**  
Đáp: Có thể file nguồn đã được cập nhật sau khi index. `chunkId` cho biết vị trí chunk thời điểm index. Nếu xảy ra thường xuyên, báo ops kèm `entryId` + `chunkId`.

**Hỏi: Có nhận answer dạng streaming (từng token) được không?**  
Đáp: Có — thiết kế hỗ trợ SSE trên cùng endpoint `POST /api/v1/generate`. `[EVIDENCE REQUIRED: streaming SSE cần chạy thật để chụp mẫu event stream — chưa implement]`

**Hỏi: Tối đa bao nhiêu vòng tự tinh chỉnh? Có bao giờ treo không?**  
Đáp: Tối đa 3 vòng, và có ngân sách 2.000 tokens chặn cứng. Hết giới hạn mà vẫn thiếu dữ liệu → trả refusal, không treo.

**Hỏi: Cùng một câu hỏi hai người ở hai project khác nhau hỏi thì sao?**  
Đáp: Kết quả cách ly theo project (`X-Project-Id`). Project A không thấy dữ liệu của project B; cache cũng tách theo project.

---

## 6. Bằng chứng runtime cần bổ sung (sau khi implement)

UG này ở trạng thái pre-implementation. Trước khi chuyển sang **Active**, các vị trí sau phải được điền bằng bằng chứng từ build chạy thật (theo UG Evidence Policy — không dùng mockup/placeholder):

| # | Vị trí trong UG | Bằng chứng cần | Lý do |
|---|-----------------|----------------|-------|
| 1 | §2.2 — curl request | Transcript request/response thật trên build có feature | Feature chưa implement |
| 2 | §2.3 — response thành công | JSON thật thay JSON minh hoạ | Chưa có evidence runtime |
| 3 | §2.7 — endpoint `:id` + `metrics` | Mẫu output thật (async còn deferred — OI-07) | Quyết định async chưa chốt |
| 4 | §4 — error codes | Log/status code thật cho từng mã lỗi | Bảng là thiết kế theo TDD §3.7 |
| 5 | §5 — streaming SSE | Mẫu event stream thật | Streaming chưa chạy |
| 6 | Screenshot UI | Không áp dụng — Wave 4 là backend-only, không có UI mới | Theo FSD/TDD scope |

---

## 7. Tài liệu liên quan

| Tài liệu | Nội dung |
|----------|----------|
| `documents/SA4E-462/BRD.md` | Yêu cầu nghiệp vụ + acceptance criteria AC3.1–AC3.9 |
| `documents/SA4E-462/FSD.md` | Đặc tả chức năng (FR-W4-01…09) |
| `documents/SA4E-462/TDD.md` | Thiết kế kỹ thuật — nguồn của mọi schema trong UG này |
| `documents/SA4E-462/RUN-LOG.md` | Lịch sử thực hiện ticket |

## 8. Cập nhật 2026-12-24 (SA4E-459 Wave D)

Các mục `[EVIDENCE REQUIRED]` ở trên vẫn giữ nguyên có chủ đích: máy chạy đợt này không có LLM không-production (đã kiểm biến `LLM_*` trong `backend/.env*` và shell, Ollama tại 127.0.0.1:11434 không chạy). Mọi luồng của Generation Service đã được kiểm bằng LLM giả (89 test đạt, xem TEST-REPORT). Cách lấy bằng chứng thật: `.agents/tasks/sa4e-459-complete/user-actions.md`, mục U-C1.
