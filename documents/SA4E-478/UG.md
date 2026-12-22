# User Guide — KB Web Ingest

> **Dành cho:** User / AI Agent ingest nội dung web vào Knowledge Base, và SM/Admin quản lý danh mục nguồn web
> **Phiên bản:** 1.56.0 (feature flag `web_ingest.enabled`) · **Ticket:** SA4E-478 (AC1.8)
> **Tài liệu tham chiếu:** TDD v1.0 (`TDD.md` §5 Interface Design) · FSD v1.0 · BRD v1.0

> ⛔ **TRẠNG THÁI BẰNG CHỨNG (UG Evidence Policy):** Tính năng **chưa được implement** (chưa có code `web-ingest` trong `backend/src`, RUN-LOG #4 chờ SM duyệt scope). Mọi ví dụ request/response dưới đây là **hành vi dự kiến theo TDD v1.0**, KHÔNG phải kết quả bắt được từ bản build đang chạy. Mỗi ví dụ mang cờ `[EVIDENCE REQUIRED]` — phải thay bằng request/response thật ngay khi DEV implement xong và server UAT chạy được. KHÔNG dùng tài liệu này làm bằng chứng nghiệm thu trước khi cờ được thay.

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-478 (Story, id 14366) |
| Title | [P2] KB Web Ingest (AC1.8): allowlist domain crawl → markdown + provenance URL/fetched_at/content_hash |
| Author | DEV Agent |
| Reviewer | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — design-stage (feature chưa implement; toàn bộ ví dụ là expected theo TDD v1.0) |
| Related BRD | `documents/SA4E-478/BRD.md` v1.0 |
| Related FSD | `documents/SA4E-478/FSD.md` v1.0 |
| Related TDD | `TDD-v1-SA4E-478.docx` (TDD.md v1.0) |

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | DEV Agent | Initial document — viết từ thiết kế TDD v1.0, cờ [EVIDENCE REQUIRED] toàn bộ ví dụ |

---

## 1. Overview

**KB Web Ingest** cho phép bạn đưa nội dung một trang web vào Knowledge Base (KB) một cách **có kiểm soát**:

1. Bạn gửi một URL tới API.
2. Hệ thống kiểm tra domain của URL có nằm trong **danh sách trắng (allowlist)** do SM/Admin duyệt hay không — không có thì từ chối ngay, **trước khi** gọi ra mạng.
3. URL hợp lệ → hệ thống tải trang an toàn (chặn SSRF, giới hạn redirect ≤ 5, timeout, giới hạn 10 MB, chỉ nhận HTML/plain text).
4. Nội dung HTML được chuyển thành **markdown** (loại bỏ script/style/iframe/form).
5. Nội dung chạy qua bộ hardening Wave 1: **che PII/credential trước khi embed (B-19)**, vào **quarantine với trust tier thấp nhất `web` (AC4.4)**, mọi bước ghi **audit log với actor (B-22)**, cách ly theo project (AC4.6).
6. Nội dung được chunk + embed (ONNX 384-dim) và lưu vào KB.

**Mỗi entry web đều mang "provenance" đầy đủ** — bạn luôn tra cứu đượcentry đến từ đâu:

| Trường | Ý nghĩa |
|--------|---------|
| `url` | Địa chỉ gốc của trang web |
| `fetched_at` | Thời điểm tải trang (ISO 8601 UTC) |
| `content_hash` | SHA-256 (64 ký tự hex) của nội dung thô đã tải |
| `source` | Mã nguồn trong danh mục (hoặc `manual`) |
| `trust_tier` | Cố định `web` — mức tin cậy thấp nhất, entry bắt buộc qua quarantine |
| `actor` | Người/agent thực hiện request |

**Giới hạn quan trọng:**

| Giới hạn | Chi tiết |
|----------|----------|
| Chỉ domain trong allowlist | Không phải crawler web mở; không đi theo link |
| Chỉ fetch tĩnh (HTML) | Trang cần JavaScript sẽ bị từ chối rõ ràng (`WEB_INGEST_JS_REQUIRED`) |
| Re-fetch cùng URL là idempotent | Nội dung không đổi → không tạo entry mới; nội dung đổi → entry cũ chuyển `superseded` |
| Chỉ chạy trên UAT | `sa4e_db_uat`; prod `sa4e_db` zero-write đến khi User duyệt |
| Không có giao diện UI | Toàn bộ thao tác qua REST API |

**Ai dùng được gì:**

| Vai trò | Quyền |
|---------|-------|
| User / Agent (thành viên project) | Ingest URL vào project của mình, xem history của project |
| SM / Admin | Toàn quyền trên + quản lý allowlist (CRUD) |

---

## 2. How to Use

**Thông số kết nối (theo TDD §7.4 Runtime Profile):**

| Tham số | Giá trị |
|---------|---------|
| Base URL | `http://localhost:3000` (đổi bằng biến môi trường `PORT`) |
| API prefix | `/api/v1` (TDD v1.0 chuẩn hoá; FSD v1.0 cũ dùng `/api` — theo TDD) |
| Auth | Header `Authorization: Bearer <JWT>` |
| Phân quyền admin | Role `sm` hoặc `admin` trong JWT |
| Health check | `GET /health` |

> ⚠️ Feature flag `web_ingest.enabled` mặc định **false** — SM phải bật trong `backend/config/web-ingest.yaml` trước khi dùng.

### 2.1 (SM/Admin) Thêm domain vào allowlist

Chỉ domain có trong allowlist mới được ingest. Đây là bước bắt buộc đầu tiên.

**Request:**

```bash
curl -X POST http://localhost:3000/api/v1/admin/web-ingest/allowlist \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "domain": "docs.example.com",
    "source_id": "example-docs",
    "priority": 100,
    "enabled": true,
    "notes": "Tài liệu sản phẩm Example"
  }'
```

| Tham số | Bắt buộc | Quy tắc |
|---------|----------|---------|
| `domain` | ✅ | Chỉ hostname, **không** scheme `http://`, **không** path; khớp chính xác (không wildcard) |
| `source_id` | ✅ | Mã nguồn trong danh mục — sẽ xuất hiện trong provenance `source` |
| `priority` | ✅ | Số nhỏ = ưu tiên cao hơn (mặc định hệ thống dùng 100) |
| `enabled` | — | Mặc định `true`; đặt `false` để tạm tắt mà không xoá |
| `notes` | — | Ghi chú tự do |

**Response dự kiến (theo TDD):**

```json
{
  "id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "domain": "docs.example.com",
  "source_id": "example-docs",
  "priority": 100,
  "enabled": true,
  "notes": "Tài liệu sản phẩm Example",
  "created_at": "2026-12-22T09:00:00.000Z",
  "created_by": "sm-agent",
  "updated_at": "2026-12-22T09:00:00.000Z",
  "updated_by": "sm-agent"
}
```

`[EVIDENCE REQUIRED: curl thật lên server UAT sau khi implement — chụp status code + body]`

**Các thao tác còn lại trên allowlist:**

| Thao tác | Lệnh | Ghi chú |
|----------|------|---------|
| Xem danh sách | `GET /api/v1/admin/web-ingest/allowlist` | Trả về mảng entry |
| Cập nhật | `PATCH /api/v1/admin/web-ingest/allowlist/:id` | Body: các trường cần đổi, ví dụ `{"enabled": false}` |
| Xoá | `DELETE /api/v1/admin/web-ingest/allowlist/:id` | Xoá vĩnh viễn |

`[EVIDENCE REQUIRED: 1 request/response thật cho mỗi thao tác CRUD]`

> 💡 Allowlist được cache 300 giây (cấu hình `allowlist.cache_ttl_seconds`); thay đổi CRUD sẽ làm cache tự invalidate ngay.

### 2.2 Ingest một URL vào KB

**Request:**

```bash
curl -X POST http://localhost:3000/api/v1/projects/prj-abc123/web-ingest \
  -H "Authorization: Bearer $JWT" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://docs.example.com/guide/getting-started",
    "source_id": "example-docs"
  }'
```

| Tham số | Bắt buộc | Mô tả |
|---------|----------|-------|
| `url` | ✅ | URL HTTP(S) hợp lệ (RFC 3986); hostname phải nằm trong allowlist |
| `source_id` | — | Mã nguồn danh mục; bỏ qua thì provenance `source` = `manual` |
| `metadata` | — | Object tuỳ ý, lưu kèm entry |

**Response thành công (201):**

```json
{
  "success": true,
  "entry_id": "b1e8f3a2-4c5d-4e6f-8a9b-0c1d2e3f4a5b",
  "chunks_created": 12,
  "provenance": {
    "url": "https://docs.example.com/guide/getting-started",
    "fetched_at": "2026-12-22T09:05:31.000Z",
    "content_hash": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    "source": "example-docs",
    "trust_tier": "web",
    "actor": "user-alice"
  }
}
```

`[EVIDENCE REQUIRED: curl thật — 201 + body có đủ 6 trường provenance non-null]`

Sau khi ingest thành công, entry nằm ở trạng thái **quarantined** với `trust_tier = web`. Entry chỉ được index/phục vụ tìm kiếm sau khi được duyệt khỏi quarantine (cơ chế AC4.4 sẵn có của Wave 1).

### 2.3 Re-fetch cùng URL — hành vi idempotent

Gọi lại API với **cùng URL + cùng project**:

| Tình huống | Kết quả |
|------------|---------|
| Nội dung trang **không đổi** (content_hash trùng) | Trả về `entry_id` cũ, `chunks_created: 0` — **0 entry trùng lặp** |
| Nội dung trang **đã đổi** (content_hash khác) | Entry cũ chuyển `status: superseded`; tạo entry mới + chunk + vector mới; `fetched_at`, `content_hash` mới |
| Hai request cùng lúc (race) | DB unique index xử lý → 1 bên nhận lỗi 409 `WEB_INGEST_PROVENANCE_CONFLICT`, gọi lại sẽ thành công |

`[EVIDENCE REQUIRED: 2 lần POST cùng URL — lần 2 status 'unchanged' / 'superseded' theo kịch bản]`

### 2.4 Xem lịch sử ingest

**Request:**

```bash
curl "http://localhost:3000/api/v1/projects/prj-abc123/web-ingest/history?status=active&limit=50" \
  -H "Authorization: Bearer $JWT"
```

| Query param | Giá trị |
|-------------|---------|
| `source_id` | Lọc theo nguồn danh mục |
| `status` | `active` \| `superseded` \| `quarantined` \| `rejected` |
| `from_date` / `to_date` | ISO 8601 — lọc theo `fetched_at` |
| `limit` | Mặc định 50, tối đa 200 |
| `offset` | Phân trang |

**Response dự kiến (200):**

```json
{
  "items": [
    {
      "entry_id": "b1e8f3a2-4c5d-4e6f-8a9b-0c1d2e3f4a5b",
      "url": "https://docs.example.com/guide/getting-started",
      "source_id": "example-docs",
      "status": "quarantined",
      "fetched_at": "2026-12-22T09:05:31.000Z",
      "content_hash": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "chunks_count": 12,
      "actor": "user-alice"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}
```

`[EVIDENCE REQUIRED: response thật với ít nhất 1 entry có provenance đầy đủ]`

### 2.5 Kiểm tra hệ thống sẵn sàng

```bash
# 1. Server sống
curl -s http://localhost:3000/health
# Kỳ vọng: {"status":"ok","modules":{...}}

# 2. Feature đã bật
grep -A1 "web_ingest" backend/config/web-ingest.yaml
# Kỳ vọng: enabled: true

# 3. Module xuất hiện trong trạng thái hệ thống
curl -s http://localhost:3000/api/v1/admin/status -H "Authorization: Bearer $JWT"
# Kỳ vọng: web-ingest module xuất hiện (TDD §7.2 bước 5)
```

`[EVIDENCE REQUIRED: output thật của /health và /api/v1/admin/status trên build chứa feature]`

---

## 3. Key Elements

**3.1 Các điểm chạm API:**

| # | Thành phần | Endpoint | Ai dùng | Dùng để |
|---|-----------|----------|---------|---------|
| 1 | Web Ingest | `POST /api/v1/projects/:projectId/web-ingest` | User/Agent | Ingest 1 URL vào KB |
| 2 | Ingest History | `GET /api/v1/projects/:projectId/web-ingest/history` | User/Agent | Tra provenance + trạng thái entry |
| 3 | Allowlist List | `GET /api/v1/admin/web-ingest/allowlist` | SM/Admin | Xem danh mục domain |
| 4 | Allowlist Create | `POST /api/v1/admin/web-ingest/allowlist` | SM/Admin | Thêm domain |
| 5 | Allowlist Update | `PATCH /api/v1/admin/web-ingest/allowlist/:id` | SM/Admin | Sửa/tạm tắt domain |
| 6 | Allowlist Delete | `DELETE /api/v1/admin/web-ingest/allowlist/:id` | SM/Admin | Xoá domain |

**3.2 Trường provenance (bắt buộc non-null trên mọi entry web):**

| # | Trường | Kiểu / Giá trị | Ý nghĩa |
|---|--------|----------------|---------|
| 1 | `url` | string | URL gốc đã ingest |
| 2 | `fetched_at` | ISO 8601 UTC | Thời điểm fetch |
| 3 | `content_hash` | SHA-256 hex, 64 ký tự | Dấu vân tay nội dung — cơ sở idempotency |
| 4 | `source` | source_id hoặc `manual` | Nguồn trong danh mục |
| 5 | `trust_tier` | `web` (cố định) | Mức tin cậy thấp nhất → bắt buộc quarantine |
| 6 | `actor` | string | Principal đã xác thực |

**3.3 Giá trị `status` của entry:**

| Status | Ý nghĩa |
|--------|---------|
| `active` | Đang phục vụ tìm kiếm (đã qua quarantine clearance) |
| `quarantined` | Đang chờ duyệt — chưa index |
| `superseded` | Đã bị thay thế bởi lần fetch mới hơn (nội dung URL đã đổi) |
| `rejected` | Bị từ chối (không nằm trong allowlist / vi phạm policy) |

**3.4 Cấu hình chính (`backend/config/web-ingest.yaml`):**

| Nhóm | Tham số | Mặc định | Ý nghĩa |
|------|---------|----------|---------|
| Flag | `web_ingest.enabled` | `false` | Công tắc toàn cục của tính năng |
| Flag | `web_ingest.allow_js_pages` | `false` | Trang cần JS — luôn từ chối ở V1 |
| Allowlist | `allowlist.cache_ttl_seconds` | `300` | Thời gian cache danh sách domain |
| Fetch | `fetch.timeout_connect_ms` | `5000` | Timeout kết nối |
| Fetch | `fetch.timeout_read_ms` | `30000` | Timeout đọc |
| Fetch | `fetch.max_response_bytes` | `10485760` (10 MB) | Giới hạn kích thước phản hồi |
| Fetch | `fetch.allowed_content_types` | `text/html`, `application/xhtml+xml`, `text/plain` | Loại nội dung được chấp nhận |
| Fetch | `fetch.max_redirects` | `5` | Giới hạn số lần redirect (mỗi bước được kiểm lại) |
| Retry | `fetch.retry.max_retries` | `2` | Số lần thử lại (backoff 1s, 2s) khi 5xx/timeout |
| Retention | `retention.artefacts_days` | `30` | Giữ HTML thô bao lâu (SM quyết định — BRD Q3) |
| Retention | `retention.provenance_years` | `7` | Giữ provenance |
| Mass-insert | `mass_insert.threshold` / `window_ms` | `50` / `300000` | >50 entry cùng nguồn trong 5 phút → audit cảnh báo (không chặn) |

---

## 4. Troubleshooting

### 4.1 Bảng mã lỗi (theo TDD §5.1.1)

| Mã lỗi | HTTP | Nguyên nhân | Cách xử lý |
|--------|------|-------------|------------|
| `WEB_INGEST_DOMAIN_NOT_ALLOWED` | 403 | Domain không nằm trong allowlist — bị chặn **trước khi** gọi mạng | Thêm domain qua API allowlist (mục 2.1) hoặc dùng URL đã duyệt |
| `WEB_INGEST_SSRF_BLOCKED` | 403 | URL trỏ tới IP nội bộ/private/metadata (vd `169.254.169.254`) | Chỉ dùng URL public đã duyệt — hành vi bảo mật đúng, không khắc phục |
| `WEB_INGEST_DNS_REBINDING` | 403 | Domain phân giải sang IP bị cấm sau khi kiểm allowlist | Báo SM/Admin kiểm tra domain — có thể bị tấn công DNS rebinding |
| `WEB_INGEST_REDIRECT_CHAIN_EXCEEDED` | 400 | Chuỗi redirect dài hơn 5 bước | Dùng URL đích cuối cùng trực tiếp |
| `WEB_INGEST_REDIRECT_DOMAIN_BLOCKED` | 403 | Redirect trỏ tới domain không nằm trong allowlist | Thêm domain đích vào allowlist, hoặc dùng URL không redirect |
| `WEB_INGEST_TIMEOUT` | 408 | Trang trả lời quá chậm (connect 5s / read 30s) | Thử lại sau; nếu trễ kéo dài, báo Admin kiểm tra nguồn |
| `WEB_INGEST_RESPONSE_TOO_LARGE` | 413 | Phản hồi vượt 10 MB | Dùng URL trang cụ thể thay vì trang tổng hợp lớn |
| `WEB_INGEST_UNSUPPORTED_CONTENT_TYPE` | 415 | Nội dung không phải HTML/XHTML/plain text (vd PDF, ảnh) | Tính năng chỉ nhận trang HTML — PDF/ảnh thuộc story khác (SA4E-473) |
| `WEB_INGEST_ENCODING_ERROR` | 400 | Không xác định được encoding | Báo URL cho Admin kiểm tra |
| `WEB_INGEST_FETCH_FAILED` | 502 | Nguồn lỗi sau khi đã retry (2 lần, backoff 1s/2s) | Thử lại sau vài phút; kiểm tra nguồn còn sống không |
| `WEB_INGEST_JS_REQUIRED` | 422 | Trang bắt buộc JavaScript mới có nội dung | Ngoài phạm vi V1 (fetch tĩnh) — tìm phiên bản text/static của trang |
| `WEB_INGEST_CONVERSION_FAILED` | 500 | HTML rỗng/malformed sau khi lược bỏ script/style | Báo URL — nội dung sau chuyển đổi không đủ để tạo entry |
| `WEB_INGEST_HARDENING_FAILED` | 500 | Lỗi pipeline hardening Wave 1 (B-19/AC4.4/B-22/AC4.6) | Không tạo entry nào (fail-closed) — xem log, báo Dev |
| `WEB_INGEST_PROVENANCE_CONFLICT` | 409 | Hai request ingest cùng URL chạy đồng thời | Gọi lại 1 lần nữa — sẽ trả kết quả idempotent |

### 4.2 Sự cố thường gặp

| # | Hiện tượng | Nguyên nhân | Cách xử lý |
|---|-----------|-------------|-----------|
| 1 | Mọi request trả 401/403 ngay lập tức | Thiếu/sai JWT, hoặc role không đủ với endpoint `/admin/*` | Cấp JWT hợp lệ; endpoint allowlist cần role `sm`/`admin` |
| 2 | Trả lỗi "feature not available" / route 404 | `web_ingest.enabled` đang `false` | SM bật flag trong `backend/config/web-ingest.yaml` rồi khởi động lại backend |
| 3 | Ingest xong nhưng không tìm thấy nội dung khi search | Entry đang `quarantined` (trust tier `web`) | Chờ/duyệt quarantine clearance theo quy trình AC4.4; kiểm tra `status` qua history |
| 4 | Ingest 2 lần tạo 2 entry | (Không xảy ra trong thiết kế) — nếu thấy, kiểm tra `content_hash` 2 entry có khác nhau không | content_hash khác là hành vi đúng (supersede); trùng hash mà vẫn 2 entry → báo lỗi |
| 5 | Lỗi 503/429 liên tục | Rate limiter hoặc server quá tải | Thử lại với backoff; giới hạn tần suất ingest hàng loạt |
| 6 | Cảnh báo `mass_insert_detected` trong audit | >50 entry cùng nguồn trong 5 phút | Đây là cảnh báo quan sát (không chặn) — rà soát kịch bản ingest hàng loạt |

### 4.3 Logs & kiểm chứng

| Nơi xem | Nội dung | Hữu ích khi |
|---------|----------|-------------|
| stdout backend (pino) | Log mỗi bước pipeline với `traceId`, `projectId`, `actor` | Trace 1 request cụ thể |
| `audit_log` / `memory_audit` | Sự kiện `web_ingest_rejected`, `web_ingest_ssrf_blocked`, `web_ingest_completed`, `mass_insert_detected`… đều có `actor` (B-22) | Điều tra từ chối/anomaly |
| `GET /api/v1/projects/:id/web-ingest/history` | Trạng thái + provenance từng entry | Người dùng tự kiểm tra |

### 4.4 FAQ

**Q: Tôi có thể ingest bất kỳ trang web nào không?**
A: Không. Chỉ domain trong allowlist do SM/Admin duyệt. Đây là thiết kế an toàn chủ đích (không crawler mở, không SSRF).

**Q: Sao entry của tôi không xuất hiện trong kết quả tìm kiếm?**
A: Entry web vào KB ở trạng thái `quarantined` với trust tier thấp nhất. Nó chỉ được index sau khi qua quarantine clearance. Kiểm tra `status` trong history.

**Q: Re-fetch có tạo trùng lặp không?**
A: Không. Cùng URL + cùng nội dung (content_hash trùng) → trả về entry cũ. Nội dung đổi → entry cũ `superseded`, tạo entry mới.

**Q: Trang cần JavaScript thì sao?**
A: V1 chỉ fetch tĩnh; trang JS trả lỗi `WEB_INGEST_JS_REQUIRED` (BRD Q1 — mặc định ngoài phạm vi).

**Q: Dữ liệu nhận dạng cá nhân (PII) trong trang web có bị lưu không?**
A: Trước khi chunk/embed, PII và credential được che (B-19). Sau ingest, vector/search_log/cache/audit được quát tra — mục tiêu 0 finding (AC1.8.6).

**Q: Khi nào prod được ghi?**
A: Chưa. Toàn bộ chạy trên `sa4e_db_uat`; prod `sa4e_db` zero-write đến khi User duyệt (constraint K1).

---

## 5. Appendix

### 5.1 Glossary

| Thuật ngữ | Định nghĩa |
|-----------|------------|
| Allowlist | Danh sách domain được SM/Admin phê duyệt để ingest |
| Provenance | Bộ 6 trường truy xuất nguồn gốc của entry (url, fetched_at, content_hash, source, trust_tier, actor) |
| Trust tier | Mức tin cậy của nội dung; `web` là thấp nhất → bắt buộc quarantine |
| Quarantine | Trạng thái cách ly — entry tồn tại nhưng chưa được index/phục vụ tìm kiếm |
| Superseded | Trạng thái entry bị thay thế bởi lần fetch mới hơn của cùng URL |
| SSRF | Server-Side Request Forgery — tấn công dụ server gọi tới địa chỉ nội bộ; bị chặn bởi nhiều lớp |
| Idempotent | Gọi lại nhiều lần với cùng đầu vào cho cùng kết quả, không tạo bản sao |

### 5.2 Related Documents

| Document | Location |
|----------|----------|
| BRD | `documents/SA4E-478/BRD.md` v1.0 |
| FSD | `documents/SA4E-478/FSD.md` v1.0 |
| TDD | `documents/SA4E-478/TDD.md` v1.0 (export: `TDD-v1-SA4E-478.docx`) |
| STP / STC | `documents/SA4E-478/STP.md`, `STC.md` |
| Test IDs | `T-AC1.8-DEDICATED-01..08` |

### 5.3 Bằng chứng còn thiếu (evidence gaps — phải đóng sau khi implement)

| # | Mục | Bằng chứng cần |
|---|-----|----------------|
| 1 | 2.1 | curl thật POST/PATCH/DELETE allowlist lên server UAT (status + body) |
| 2 | 2.2 | curl thật POST web-ingest → 201 + provenance 6/6 non-null |
| 3 | 2.3 | 2 lần POST cùng URL → `unchanged` / `superseded` |
| 4 | 2.4 | Response history thật |
| 5 | 2.5 | Output thật `/health` + `/api/v1/admin/status` có web-ingest module |
| 6 | — | Test ID `T-AC1.8-DEDICATED-01..08` PASS trên UAT (`documents/SA4E-478/evidence/`) |

> ⛔ UG này KHÔNG hoàn thành cho đến khi các gap ở mục 5.3 được thay bằng bằng chứng thật từ bản build chạy được (UG Evidence Policy §8 — Hard failures).
