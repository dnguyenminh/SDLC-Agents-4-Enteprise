# User Guide — Multimodal KB Ingest

> **Dành cho:** Knowledge worker và AI agent sử dụng code-intel MCP server
> **Phiên bản:** 1.56.0 · **Ticket:** SA4E-473 · **Wave 5** (Epic SA4E-459 — KB RAG Pipeline)
> **Trạng thái tài liệu:** Viết theo thiết kế TDD v1.0 (2026-12-22) — tính năng đang trong giai đoạn triển khai (Phase 1–4 hoàn tất: BRD/FSD/TDD/STC). Các ví dụ output bên dưới là **hợp đồng hành vi kỳ vọng** theo TDD §5.1.
> `[EVIDENCE REQUIRED: request/response thật từ bản build đang chạy — bổ sung sau khi Phase 5 (Implementation) + Phase 6 (Testing) hoàn tất]`

---

## 1. Tổng quan (Overview)

### 1.1 Tính năng này làm gì?

**Multimodal KB Ingest** mở rộng công cụ `mem_ingest_file` để nạp tri thức từ **file không phải văn bản thuần** vào Knowledge Base (KB):

- **Trước đây:** KB chỉ index hiệu quả markdown/text. Sơ đồ `.drawio`, ảnh `.png`, PDF scan trong `documents/**` là "vô hình" với tìm kiếm — agent không tra cứu được tri thức nằm trong chúng.
- **Sau khi có tính năng này:** 6 nhóm định dạng binary được **trích xuất thành văn bản** (OCR / VLM / phân tích XML sơ đồ / converter Office), sau đó chunk + embed bằng model ONNX 384-dim chạy local — trở nên **tìm được qua `mem_search`** và **trích dẫn được** nhờ provenance đầy đủ.

Toàn bộ quy trình là **text-first**: media được mô tả bằng text rồi embed text — không dùng image vector (CLIP/ColPali), giữ nguyên kiến trúc local-first của KB.

### 1.2 Định dạng hỗ trợ và đường trích xuất

| Định dạng | Cách xử lý | `extraction_method` | `media_type` |
|-----------|-----------|---------------------|--------------|
| `.drawio` | Phân tích XML → mô tả text (node labels, edges, groups) | `drawio-parse` | `diagram` |
| `.png` `.jpg` `.jpeg` `.gif` `.bmp` `.webp` `.tiff` | OCR LiteParse trước → VLM mô tả khi OCR không đủ | `ocr-liteparse` hoặc `vlm-description` | `image` |
| `.pdf` (có lớp text) | Converter → markdown | `convert-tool` | `pdf-text` |
| `.pdf` (scan) | OCR LiteParse → VLM fallback | `ocr-liteparse` hoặc `vlm-description` | `pdf-scan` |
| `.docx` `.pptx` | Converter → markdown | `convert-tool` | `office-doc` |
| `.xlsx` | Converter → markdown | `convert-tool` | `spreadsheet` |
| `.md` `.txt` `.csv` `.json` `.yaml` `.xml` `.log` | Đọc trực tiếp (hành vi cũ, không đổi) | `direct` | — |

**Hai tầng trích xuất cho scan/ảnh (BR-G3):**

1. **OCR LiteParse chạy trước** — chấp nhận nếu text ≥ 50 ký tự **và** confidence ≥ 0.6.
2. **VLM fallback** — chỉ khi OCR trống, thấp độ tin cậy, hoặc dịch vụ OCR không khả dụng. Phương pháp thực tế dùng luôn được ghi vào provenance.

### 1.3 An toàn — những gì hệ thống tự làm cho bạn

Mỗi file binary được coi là **nội dung không tin cậy** và bắt buộc đi qua các cổng (không có đường tắt):

| Cổng | Ý nghĩa với bạn |
|------|----------------|
| Path safety | File phải nằm trong workspace/allowlist roots — path traversal (`../`, symlink) bị chặn |
| Giới hạn dung lượng | File > 50 MB bị từ chối với lỗi rõ ràng |
| Quarantine (Wave 1) | Nội dung binary bị giữ/sàng lọc trước khi vào chỉ mục — chống prompt injection, data poisoning |
| Masking B-19 (fail-closed) | PII/credential trong text trích xuất bị che trước khi embed; nếu masking lỗi → dừng, không nạp |
| Audit B-22 | Mọi lần ingest đều được ghi log gắn actor |
| Fail loudly | Định dạng không hỗ trợ / file quá lớn / trích xuất rỗng → **lỗi rõ ràng, không bao giờ tạo entry rỗng** |
| Idempotent | Nạp lại cùng file cùng nội dung (trùng `content_hash`) → trả về entry cũ, không nhân bản |

### 1.4 Giới hạn đã biết (theo thiết kế)

- OCR có thể sai chính tả với scan chất lượng thấp; VLM mô tả mang tính diễn giải (không nguyên văn).
- Không tìm kiếm bằng hình ảnh (không image embedding) — chỉ text.
- PDF layout phức tạp (bảng nhiều cột chồng lấn, đa khối) nằm ngoài phạm vi ticket.
- Ảnh nhúng bên trong file `.drawio` được phát hiện và ghi `has_embedded_images: true` (ref được gửi tiếp qua OCR/VLM).

### 1.5 Giới hạn tài nguyên

| Giới hạn | Mặc định | Cấu hình |
|----------|----------|----------|
| Kích thước file tối đa | 50 MB | `maxFileSizeBytes` |
| Timeout converter | 30 s | `convertTimeoutMs` |
| Timeout OCR (LiteParse) | 30 s | `ocrTimeoutMs` |
| Timeout VLM | 60 s | `vlmTimeoutMs` |
| Ngưỡng chấp nhận OCR | ≥ 50 ký tự và confidence ≥ 0.6 | `minOcrChars`, `minOcrConfidence` |
| Ngôn ngữ OCR mặc định | `eng` | `ocrLanguage` |

---

## 2. Cách dùng (How to Use)

### 2.1 Cú pháp chung

Gọi tool MCP `mem_ingest_file` — cú pháp giống hệt nạp file markdown, chỉ khác **đuôi file** quyết định đường xử lý:

```
mem_ingest_file({
  "file_path": "documents/<đường-dẫn-tương-đối>/ten-file.<ext>",
  "project_id": "<tùy chọn — mặc định dự án hiện tại>",
  "tags": ["<tùy chọn>"]
})
```

**Tham số:**

| Tham số | Bắt buộc | Mô tả |
|---------|----------|-------|
| `file_path` | ✅ | Đường dẫn workspace-relative tới file. Phải nằm trong workspace roots cho phép |
| `project_id` | ❌ | Phạm vi dự án cho multi-tenancy (mặc định: dự án hiện tại) |
| `tags` | ❌ | Mảng tag để phân loại |
| `actor` | ❌ | Định danh actor tường minh (mặc định: suy ra từ session) |
| `base_dir` / `workspace_root` | ❌ | Chế độ giải path theo worktree (SA4E-394) |

### 2.2 Ví dụ theo từng định dạng

#### a) Sơ đồ `.drawio`

```
mem_ingest_file({ "file_path": "documents/SA4E-473/diagrams/architecture.drawio" })
```

Kết quả kỳ vọng — sơ đồ được chuyển thành mô tả text dạng markdown (Nodes / Edges / Groups), giữ nguyên nhãn node và quan hệ cạnh:

```json
{
  "success": true,
  "entry_id": 456,
  "idempotent": false,
  "provenance": {
    "source": "documents/SA4E-473/diagrams/architecture.drawio",
    "media_type": "diagram",
    "extraction_method": "drawio-parse",
    "fetched_at": "2026-12-22T14:30:00+07:00",
    "content_hash": "sha256:a1b2c3d4e5f6...",
    "actor": "user-789",
    "project_id": "proj-123",
    "diagram_nodes": 15,
    "diagram_edges": 18,
    "diagram_groups": 3,
    "has_embedded_images": false
  }
}
```

> Sơ đồ rỗng (không node/edge) vẫn tạo entry kèm ghi chú "Empty diagram" + warning.

#### b) Ảnh `.png`

```
mem_ingest_file({ "file_path": "documents/whiteboard-sprint-24.png", "tags": ["sprint", "notes"] })
```

Hệ thống chạy OCR LiteParse trước. Nếu OCR đạt ngưỡng → dùng text OCR (`ocr-liteparse`). Nếu scan mờ/OCR kém → VLM mô tả (`vlm-description`, kèm `vlm_model`).

#### c) PDF scan

```
mem_ingest_file({ "file_path": "documents/contracts/scan-hop-dong-2026.pdf" })
```

PDF có cả trang text lẫn trang scan (mixed) → text trang thường đọc trực tiếp, trang scan chạy OCR, kết quả được gộp (`page_count` ghi tổng số trang xử lý).

#### d) Tài liệu Office (`.docx` / `.pptx` / `.xlsx`)

```
mem_ingest_file({ "file_path": "documents/specs/URS-v2.docx" })
mem_ingest_file({ "file_path": "documents/metrics/baocao-tuan.xlsx" })
```

Converter MCP (nhóm markdown-exporter) chuyển sang markdown rồi nạp như văn bản thường.

#### e) Markdown/text — hành vi cũ, không đổi

```
mem_ingest_file({ "file_path": "documents/SA4E-473/FSD.md" })
```

### 2.3 Nạp lại (re-ingest) — idempotent

Gọi lại cùng file sau khi nội dung **không đổi** → hệ thống nhận diện trùng `content_hash` và trả về entry cũ:

```json
{
  "success": true,
  "entry_id": 456,
  "idempotent": true
}
```

Nếu nội dung **đã đổi** (hash khác) → xử lý như lần nạp mới, dữ liệu cũ của cùng source được dọn dẹp trước (`deleteStaleIngestFileData`).

### 2.4 Tìm lại kiến thức đã nạp

Sau khi ingest thành công, nội dung tìm được qua tìm kiếm hybrid KB như văn bản thường:

```
mem_search({ "query": "kiến trúc hệ thống node edge", "project_id": "proj-123" })
```

Kết quả trả về kèm `source` = đường dẫn file gốc — dùng để trích dẫn về đúng sơ đồ/scan/Office document.

---

## 3. Bảng Key Elements (thành phần chính)

### 3.1 Thành phần đầu vào

| # | Thành phần | Bắt buộc | Ý nghĩa |
|---|-----------|----------|---------|
| 1 | `file_path` | ✅ | Đường dẫn file tương đối workspace — quyết định toàn bộ đường xử lý qua **đuôi file** |
| 2 | `project_id` | ❌ | Phạm vi dự án — dữ liệu KB tách biệt giữa các dự án |
| 3 | `tags` | ❌ | Phân loại để lọc khi tìm kiếm |
| 4 | `base_dir` + `workspace_root` | ❌ | Chế độ worktree — dùng khi làm việc trong git worktree con |

### 3.2 Trường provenance trong output (bắt buộc trên mọi entry multimodal)

| # | Trường | Kiểu | Ý nghĩa |
|---|--------|------|---------|
| 1 | `source` | string | Đường dẫn file gốc — cơ sở trích dẫn |
| 2 | `media_type` | enum | Loại media: `diagram` \| `image` \| `pdf-text` \| `pdf-scan` \| `office-doc` \| `spreadsheet` |
| 3 | `extraction_method` | enum | Phương pháp trích xuất thực tế: `convert-tool` \| `drawio-parse` \| `ocr-liteparse` \| `vlm-description` \| `direct` |
| 4 | `fetched_at` | ISO 8601 | Thời điểm trích xuất |
| 5 | `content_hash` | string | SHA-256 của text trích xuất — cơ sở idempotency |
| 6 | `actor` | string | Ai/nhân vật nào thực hiện nạp (audit) |
| 7 | `project_id` | string | Phạm vi dự án của entry |
| 8 | `extraction_result_ref` | string | Tóm tắt kết quả: "`{N} chars, hash=sha256:...`" |
| 9 | `tool_versions` | object | Version công cụ đã dùng (converter / OCR / VLM) |
| 10 | `diagram_nodes` / `diagram_edges` / `diagram_groups` | integer | *(chỉ `.drawio`)* Số node / cạnh / nhóm trích xuất được |
| 11 | `has_embedded_images` | boolean | *(chỉ `.drawio`)* Sơ đồ có chứa ảnh nhúng |
| 12 | `ocr_confidence` / `ocr_language` | number / string | *(chỉ OCR)* Điểm tin cậy 0.0–1.0 và ngôn ngữ phát hiện |
| 13 | `vlm_model` / `vlm_prompt_hash` | string | *(chỉ VLM)* Model đã mô tả và hash prompt (tái lập được) |
| 14 | `page_count` | integer | *(chỉ PDF)* Số trang đã xử lý |

### 3.3 Đọc hiểu `extraction_method` — chọn text nào tin hơn

| Giá trị | Độ tin cậy văn bản | Lưu ý khi dùng |
|---------|--------------------|----------------|
| `direct` / `convert-tool` | Cao — gần nguyên văn | Dùng bình thường |
| `drawio-parse` | Cao với nhãn/quan hệ | Không mô tả hình học, màu sắc, icon |
| `ocr-liteparse` | Trung bình–cao (kèm `ocr_confidence`) | Confidence < 0.6 đã rơi xuống VLM rồi |
| `vlm-description` | Diễn giải | Text là *mô tả* — đối chiếu file gốc khi trích dẫn số liệu quan trọng |

---

## 4. Xử lý sự cố (Troubleshooting)

### 4.1 Bảng mã lỗi (hợp đồng theo TDD §3.4)

| Mã lỗi | Thông báo | Khi nào xảy ra | Cách xử lý |
|--------|-----------|----------------|------------|
| `PATH_UNSAFE` | File path is outside allowed workspace roots | Đường dẫn ra ngoài workspace/allowlist, có `../`, symlink escape | Dùng path workspace-relative; kiểm tra `base_dir`/`workspace_root` |
| `FILE_NOT_FOUND` | File not found: {path} | File không tồn tại | Kiểm tra lại đường dẫn, đúng tương đối workspace |
| `FILE_TOO_LARGE` | File size {size} bytes exceeds limit {limit} bytes | File > 50 MB | Nén/tách file, hoặc yêu cầu admin tăng `maxFileSizeBytes` |
| `UNSUPPORTED_FORMAT` | Format {ext} is not supported for ingestion | Đuôi file ngoài danh sách hỗ trợ | Chuyển đổi sang định dạng hỗ trợ trước |
| `NO_CONVERTER_TOOL` | No converter tool available for {format} | MCP server không có tool converter cho định dạng này | Cài/kích hoạt nhóm tool markdown-exporter trong MCP; kiểm tra `find_tools("convert ... to markdown")` |
| `CONVERT_TIMEOUT` | Conversion timed out after {timeout}s | Converter vượt 30 s | Thử lại với file nhỏ hơn; kiểm tra tải MCP server |
| `NO_DRAWIO_TOOL` | No draw.io conversion tool available | Không tìm thấy tool draw.io qua `find_tools` | Đảm bảo draw.io tooling/MCP drawio khả dụng |
| `DRAWIO_PARSE_FAILED` | Failed to parse draw.io XML: {reason} | XML lỗi/không xuất được | Mở file bằng draw.io desktop, lưu lại (Fix XML), nạp lại |
| `OCR_SERVICE_UNAVAILABLE` | OCR service unavailable; attempting VLM fallback | LiteParse health check thất bại | Hệ thống **tự chuyển sang VLM** — không cần làm gì; khởi động LiteParse để quay lại OCR |
| `OCR_TIMEOUT` | OCR timed out after {timeout}s; attempting VLM fallback | OCR vượt 30 s | Tự chuyển VLM; scan nhiều trang nên tách nhỏ |
| `VLM_UNAVAILABLE` | VLM service unavailable / Both unavailable | Không tìm thấy VLM tool | Nếu OCR đã cho text → vẫn thành công; nếu không → xem `EXTRACTION_FAILED` |
| `VLM_TIMEOUT` | VLM description timed out after {timeout}s | VLM vượt 60 s (khi OCR cũng đã lỗi) | Thử lại; kiểm tra VLM provider trong MCP |
| `EXTRACTION_FAILED` | Both OCR and VLM failed to extract content | Cả OCR lẫn VLM đều thất bại | Kiểm tra file có thực sự chứa nội dung đọc được; thử scan lại chất lượng cao hơn |
| `EMPTY_EXTRACTION` | Converter returned empty content | Kết quả trích xuất rỗng/toàn whitespace | Kiểm tra file không phải ảnh trống; nạp lại |
| `QUARANTINE_REJECTED` | Content rejected by security quarantine | Quarantine chặn nội dung đáng ngờ | Liên hệ security reviewer xem hold; **không cố bypass** |
| `MASKING_FAILED` | Content masking failed; ingestion aborted | B-19 fail-closed kích hoạt | Kiểm tra log masking; nạp bản đã làm sạch dữ liệu nhạy cảm |
| `INDEXING_FAILED` | Failed to index content into vector store | Lỗi embed/vector store | Kiểm tra embedding service; thử lại |
| `IDEMPOTENT_REINGEST` | File already ingested with same content (hash match) | Nạp lại nội dung trùng | Không phải lỗi — entry cũ được trả về |

> **Lưu ý trên bản build hiện tại:** trước khi tính năng được triển khai xong, lỗi binary không chuyển đổi được trả ở dạng `{ "status": "unconvertible", "file": "...", "reason": "no-tool|convert-failed|empty-result|schema-error|timeout" }` và lỗi path trả dạng `Error: ...` từ path gate. Bảng trên là hợp đồng lỗi có cấu trúc sẽ áp dụng từ bản chứa SA4E-473.

### 4.2 Vấn đề thường gặp

| # | Hiện tượng | Nguyên nhân | Cách xử lý |
|---|-----------|-------------|-----------|
| 1 | Nạp `.drawio` thành công nhưng thiếu thông tin hình học/màu | Thiết kế text-first — chỉ giữ labels, edges, groups | Xem trực quan file gốc khi cần chi tiết hình học |
| 2 | Nạp `.png` chụp bảng trắng cho text "lạc quan" nhưng sai chi tiết | OCR trên ảnh chất lượng thấp | Chụp lại độ phân giải cao, cắt gọn vùng chữ; hoặc chấp nhận `ocr_confidence` thấp |
| 3 | Trích dẫn số liệu từ PDF scan sai | VLM mô tả mang tính diễn giải | Đối chiếu file gốc; ưu tiên nguồn `direct`/`convert-tool` |
| 4 | Ingest cùng file 2 lần tạo 2 entry khác nhau | Nội dung file đã đổi giữa 2 lần (hash khác) | Bình thường — version mới thay cũ; kiểm tra `fetched_at` |
| 5 | File PDF lớn bị từ chối ngay | Vượt 50 MB | Tách trang hoặc nén trước khi nạp |
| 6 | Mọi binary đều báo `no-tool` | MCP orchestration server chưa chạy / thiếu tool converter | Kiểm tra MCP server (port theo `.code-intel/settings.json`), chạy `find_tools("convert")` để xác nhận |

### 4.3 FAQ

**Q: Tôi có cần làm gì khác khi nạp file binary so với file markdown không?**
A: Không. Cùng một tool `mem_ingest_file`, cùng tham số. Hệ thống tự định dạng → trích xuất → bảo mật → index.

**Q: Nội dung binary có bị lưu file gốc vào KB không?**
A: Không bao giờ. Chỉ **text trích xuất** được chunk + embed; file gốc không được lưu trong KB.

**Q: VLM fallback có làm KB phụ thuộc dịch vụ LLM remote không?**
A: Không. Embedding vẫn ONNX local 384-dim; VLM chỉ tham gia bước trích xuất khi OCR không đủ, và không ảnh hưởng tới health của KB search.

**Q: Làm sao biết entry của tôi là OCR hay VLM?**
A: Đọc `provenance.extraction_method` trong output (`ocr-liteparse` hoặc `vlm-description`).

---

## 5. Tài liệu liên quan

| Tài liệu | Vị trí |
|----------|--------|
| BRD v1.0 | `documents/SA4E-473/BRD.md` (+ `BRD-v1.0-SA4E-473.docx`) |
| FSD v1.0 | `documents/SA4E-473/FSD.md` |
| TDD v1.0 | `documents/SA4E-473/TDD.md` (+ `TDD-v1-SA4E-473.docx`) |
| Test Plan / Cases | `documents/SA4E-473/STP.md`, `STC.md` |
| Epic | `documents/SA4E-459/BRD.md` — Epic SA4E-459 (KB RAG Pipeline) |

---

*UG v1.0 — DEV Agent — 2026-12-22. Nội dung bám theo TDD v1.0 §3–§5 và FSD v1.0 §3; bổ sung evidence từ bản build chạy thật khi Phase 5/6 hoàn tất.*
