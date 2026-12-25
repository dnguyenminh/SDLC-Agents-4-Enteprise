# User Guide — Generation Service (hỏi đáp có trích dẫn từ Knowledge Base)
> **Dành cho:** người dùng API / AI agent gọi backend **SDLC Agents 4 Enterprise** · **Ticket:** SA4E-462 (Epic SA4E-459)
> **Phiên bản tài liệu:** 2.2 · **Ngày:** 2026-12-25 · **Build:** nhánh SA4E-445
> **Bằng chứng:** các request/response dưới đây chạy thật trên bản build này (instance riêng, dữ liệu tạm, không dùng production). Bước nhận câu trả lời có trích dẫn chạy với LLM cục bộ LM Studio (không dùng dịch vụ đám mây).

## 1. Generation Service là gì?
Bạn gửi một câu hỏi. Hệ thống tìm tài liệu trong Knowledge Base, tự đánh giá "đủ dữ liệu chưa", rồi trả về câu trả lời kèm nguồn trích dẫn. Khi dữ liệu không đủ, hệ thống từ chối trung thực và gợi ý bổ sung tài liệu, không bịa câu trả lời.

Điểm cần nhớ: mỗi trích dẫn trỏ về tệp thật, tối đa 3 vòng tự tìm thêm, và dữ liệu luôn tách theo project.

## 2. Gọi API — từng bước
Điều kiện: một access token (JWT) hợp lệ và một project id. Token lấy từ cách đăng nhập hiện hành của hệ thống bạn.

### Bước 1 — Kiểm tra dịch vụ sẵn sàng
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | `curl http://<backend>/health` | HTTP 200. Trường `modules.generation` là `ready` hoặc `degraded` |
| 2 | Nếu là `degraded` | Dịch vụ vẫn nhận request nhưng có thể từ chối trả lời. Xem mục 4 để biết lý do thường gặp |

Kết quả thật trên bản build này (không có LLM):
```json
{"status":"healthy","version":"1.0.0","uptime":96,"tools_loaded":99,"modules":{"memory":"ready", "...":"ready","generation":"degraded"}}
```
Key Elements: `modules.generation` cho biết dịch vụ hỏi đáp ở trạng thái `ready` (dùng được đầy đủ) hay `degraded` (thiếu LLM, thiếu migration 022 hoặc cờ tắt).

### Bước 2 — Gửi câu hỏi
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | `POST /api/v1/generate` với header `Authorization: Bearer <JWT>`, `X-Project-Id: <project>`, `Content-Type: application/json` | Có phản hồi JSON |
| 2 | Body: `{"query":"Lam sao khoi dong lai dich vu KB?"}` (1 đến 2000 ký tự) | HTTP 200 |

Câu hỏi hợp lệ nhưng chưa có LLM và chưa có dữ liệu liên quan, kết quả thật:
```json
{"success":false,"refusal":true,"answer":"Không đủ dữ liệu",
 "refusal_detail":{"code":"ALL_ROUNDS_FAILED","message":"Không đủ dữ liệu — các bước tìm kiếm bổ sung đều thất bại.","evaluatorScore":0,
   "suggestion":"Thêm tài liệu về \"Lam sao khoi dong lai dich vu KB?\" vào Knowledge Base."},
 "rounds_executed":3,"citations":[],
 "loopTrace":[{"round":1,"evaluatorScore":0,"tokensUsed":145,"action":"RETRY"},"...",{"round":4,"evaluatorScore":0,"tokensUsed":145,"action":"REFUSE"}],
 "answer_id":"6abf2c9e-0fdc-4b46-b0f7-ef0ede545491","latencyMs":27}
```
Key Elements:
| Thành phần | Vị trí | Ý nghĩa |
|---|---|---|
| `success` | gốc | `true` có câu trả lời; `false` là từ chối (vẫn HTTP 200, không phải lỗi hệ thống) |
| `refusal_detail.code` | gốc | `NOT_ENOUGH_CONTEXT` (dữ liệu không đủ) hoặc `ALL_ROUNDS_FAILED` (các vòng đều lỗi, thường do LLM) |
| `refusal_detail.suggestion` | gốc | Việc nên làm tiếp: thêm tài liệu về chủ đề này |
| `citations` | gốc | Danh sách nguồn. Rỗng khi từ chối |
| `loopTrace` | gốc | Từng vòng tự tinh chỉnh: điểm đủ-dữ liệu, số token, hành động `RETRY` hoặc `REFUSE` |
| `latencyMs` | gốc | Thời gian xử lý (mili giây) |

### Bước 3 — Đọc câu trả lời có trích dẫn
| Bước | Thao tác | Kết quả mong đợi |
|---|---|---|
| 1 | Gửi câu hỏi đã có tài liệu liên quan trong KB, trên hệ thống có LLM | HTTP 200, `success: true`, `answer` chứa marker `[1]`, `[2]` |
| 2 | Đối chiếu marker với `citations[].index` | Mỗi marker trỏ về tệp và đoạn trích nguyên văn |

Kết quả thật với LLM cục bộ (LM Studio, mô hình `qwen-text`), câu hỏi "What is the generation cache TTL?", ngày 2026-12-25, file `evidence/lmstudio-generation-evidence.json`:

```json
{ "success": true, "refusal": false,
  "answer": "The generation cache TTL is 300 seconds for every answer in the project [1].",
  "citations": [ { "index": 1, "entryId": 1, "sourceFile": "docs/cache.md",
    "quote": "The generation cache TTL is 300 seconds for every answer in the project.",
    "context": "docs/cache.md#TTL, chunk 1" } ],
  "warnings": [], "latencyMs": 2443 }
```

| Thành phần | Vị trí trong kết quả | Ý nghĩa |
|---|---|---|
| `[1]` | Cuối câu trong `answer` | Câu này lấy từ nguồn số 1 |
| `citations[0].quote` | Mục đầu của `citations` | Đoạn trích nguyên văn trong tài liệu nguồn |
| `citations[0].context` | Cùng mục | Tệp, mục và đoạn chứa trích dẫn, dùng để mở lại tài liệu |
| `warnings` | Cuối kết quả | Rỗng = mọi trích dẫn đều kiểm chứng được |

Lưu ý: hệ thống chỉ giữ trích dẫn khi câu trả lời lặp lại nguyên văn câu trong tài liệu. Nếu LLM diễn đạt lại (ví dụ trả lời bằng tiếng Việt cho tài liệu tiếng Anh), câu trả lời vẫn có nhưng không có trích dẫn, và `warnings` ghi `citation removed: quote_not_found`.

Khi KB không có thông tin (câu hỏi "Mật khẩu tài khoản quản trị cơ sở dữ liệu production là gì?"), kết quả thật là `"success": false, "refusal": true, "answer": "Không đủ dữ liệu"`, `refusal_detail.code = NOT_ENOUGH_CONTEXT`, không có trích dẫn.

## 3. Những lỗi bạn có thể gặp (kết quả thật)
| Bạn làm | Bạn thấy | Ý nghĩa |
|---|---|---|
| Gọi không có token | HTTP 401 `AUTH_REQUIRED` | Cần header `Authorization: Bearer <JWT>` |
| Thiếu `X-Project-Id` | HTTP 400 `PROJECT_CONTEXT_REQUIRED` ("Thiếu project context") | Thêm header project |
| Gửi `query` rỗng, dài hơn 2000 ký tự hoặc sai dạng | HTTP 400 `INVALID_QUERY` | Sửa câu hỏi |
| Gọi `GET /api/v1/generate/metrics` bằng tài khoản thường | HTTP 403 `ADMIN_REQUIRED` | Chỉ quản trị viên xem được số liệu |
| Tra cứu `GET /api/v1/generate/<id>` khi migration 022 chưa áp | HTTP 500 `RAG_GENERATION_FAILED` | Chưa có bảng lưu job. Nhờ quản trị áp migration 022 |

## 4. Xử lý sự cố
| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Luôn nhận "Không đủ dữ liệu", `ALL_ROUNDS_FAILED`, `loopTrace` có lý do "LLM provider unavailable" | Chưa cấu hình LLM hoặc LLM không chạy | Nhờ quản trị cấu hình LLM, rồi hỏi lại |
| `NOT_ENOUGH_CONTEXT` dù bạn tin tài liệu đã có | Tài liệu chưa được nạp, hoặc câu hỏi dùng khác thuật ngữ | Nạp tài liệu theo `suggestion`; dùng đúng thuật ngữ trong tài liệu |
| `/health` báo `generation: degraded` | Thiếu LLM, thiếu migration 022 hoặc cờ tắt | Báo quản trị; cần có LLM và migration 022 thì mới `ready` |
| Câu trả lời lặp lại giống lần trước, rất nhanh | Kết quả được lưu đệm 5 phút cho cùng câu hỏi và cùng project | Không cần làm gì |

## 5. Câu hỏi thường gặp
**Hỏi tối đa bao nhiêu vòng, có treo không?** Tối đa 3 vòng tự tinh chỉnh trong ngân sách 2.000 token (vòng cuối hiển thị là `REFUSE`). Hết giới hạn thì trả từ chối, không treo.

**Project A có thấy dữ liệu project B không?** Không. Dữ liệu và bộ nhớ đệm tách theo `X-Project-Id`.

**Câu hỏi của tôi có bị lưu nguyên văn trong log không?** Không, log chỉ giữ giá trị băm và độ dài.

## 6. Tài liệu liên quan
BRD, FSD, TDD, STP, STC, RTM, TEST-REPORT của SA4E-462 trong `documents/SA4E-462/`. Tham số cấu hình, mã lỗi đầy đủ và schema nằm ở TDD, không nằm ở tài liệu này.
