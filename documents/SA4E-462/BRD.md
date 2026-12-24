# Business Requirements Document (BRD)
## SA4E-462: [Phase 3] Generation Service — Prompt + Enough-Context Loop + Citations (Wave 4)

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | SA4E-462 (issue id 14350) |
| Title | [Phase 3] Generation Service: Prompt + Enough-Context Loop + Citations |
| Epic | SA4E-459 — KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening (Wave 4 theo epic wave map) |
| Author | BA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft — chờ SM review |
| Priority | High |
| Labels | backend, citations, generation, llm, phase-3, rag |
| Components | backend, extension |
| Reporter / Creator | Duc Nguyen Minh |
| Source of truth | Verbatim fetch Jira SA4E-462 ngày 2026-12-22 qua MCP jira_get_issue (0 comments, không có issue links) + bằng chứng code re-verify trực tiếp trên codebase hiện tại ngày 2026-12-22 |

---

## Author Tracking

| Role | Name - Position | Responsibility |
|------|-----------------|----------------|
| Author | BA Agent – Business Analyst | BRD Wave 4 từ verbatim Jira SA4E-462; AC3.1–AC3.9 traceability; business rules; data contract |
| Peer Reviewer | SM / Release Owner – Scrum Master | Confirm wave scope, generator-boundary decision owner, entry gates and sign-off |
| Business reviewer | Product Owner / Security reviewer | Confirm grounding + citation integrity + refusal policy meet business risk needs |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-22 | BA Agent | Initiate document — dựng từ verbatim Jira SA4E-462 (fetch 2026-12-22), IMPLEMENTATION_PLAN.md §3.3, epic BRD SA4E-459, workstream STATUS.json + SA4E-461 STATUS.json (trạng thái Wave 0'–2), và bằng chứng code re-verify 2026-12-22 (rag.ts, search-tags.ts, analytics.ts, semantic-cache.ts, tables.ts citations) |

---

## Sign-Off

| Name | Signature and date |
|------|--------------------|
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |
| | ☐ I agree and confirm all criteria on this BRD as expected requirements |

---

> **Template note (D44):** Cấu trúc tài liệu theo brief của SM — §1 Executive Summary, §2 Business Objectives, §3 Scope & Constraints, §4 Acceptance Criteria, §5 Stakeholders, §6 Risks & Mitigations. Các extension bắt buộc của D44 wave dossier (Business Rules, Data Contract, Success Metrics, Traceability Matrix, Entry Conditions) được fold vào sub-section tương ứng (§2.4, §2.5, §4.2–§4.4, §3.4). Không có nội dung chuẩn template nào bị bỏ.

---

## 1. Executive Summary

### 1.1 Business Context

SA4E-462 là **Phase 3 (Wave 4)** của epic SA4E-459 — biến tri thức KB từ kho lexical-only thành nền tảng RAG production-grade. Hai phase trước đã giao nộp nền tảng: **Phase 1** (SA4E-460 — chunking + metadata + per-chunk embedding, tạo chunk identity cho citation contract) và **Phase 2** (SA4E-461 — hybrid retrieval RRF + context packaging có nhãn nguồn từng đoạn). **Phase 3 là giai đoạn cuối của đường RAG: biến câu hỏi thành câu trả lời grounded kèm citations thật** — đồng thời dọn sạch scaffold chết /api/rag/*.

**Trạng thái epic tại thời điểm viết BRD (2026-12-22, nguồn: KB-RAG-PIPELINE STATUS.json + SA4E-461 STATUS.json):**

| Wave | Stories | Trạng thái |
|------|---------|------------|
| 0' | SA4E-467 + SA4E-468 | **DONE 2026-12-18** (Jira Done, D44 dossier đủ bộ) |
| 1 | SA4E-460 + SA4E-463 | DEV hoàn tất; Jira In Progress; close-out còn lại |
| 2 | SA4E-461 | DEV hoàn tất (Lot 1 → 1.5 → 2 → 2b, SM verify) + QA Round A official recall gate PASS 4/4 (commit a4b91b25, 2026-12-20); Jira To Do — close-out pending; residual R16 (UAT two-project leg) được SM theo dõi |
| 4 | **SA4E-462** | **To Do — tài liệu này mở màn** |
| 1' / 3 / 5 | SA4E-463; 469/470/471; 472/473/474 | Theo dõi trong wave map epic |

### 1.2 Problem Statement (đã re-verify trên code ngày 2026-12-22)

Backend hiện **không có đường "câu hỏi → câu trả lời"**. Mọi khoảng trống dưới đây đã được kiểm chứng trực tiếp trên codebase tại thời điểm viết BRD:

| # | Gap | Bằng chứng (file:line, re-verify 2026-12-22) |
|---|-----|----------------------------------------------|
| P1 | /api/rag/query trả chuỗi tĩnh 'stub answer' — không LLM, không context, không citation | backend/src/routes/rag.ts:60 |
| P2 | createRagRoutes **không được mount** vào app — consumer duy nhất là routes/__tests__/rag.auth.test.ts gọi trực tiếp, và test đó **chỉ assert JWT (401/403), không assert hành vi thật** | backend/src/routes/rag.ts:40; grep createRagRoutes → chỉ có definition + auth test |
| P3 | Nhánh async quảng cáo status_url /api/rag/query/status/{jobId} nhưng route này **không tồn tại** → 404 | backend/src/routes/rag.ts:56 |
| P4 | SummaryTreeBuilder / AsyncQueueMock là mock; SemanticCache chỉ là Map in-memory (mất khi restart, không chia sẻ) | backend/src/rag/summary-tree.ts:16-39; async-queue.ts:11-28; semantic-cache.ts:24-61 |
| P5 | Handler mem_citations là stub — 'record' trả chuỗi tĩnh, 'most_cited' trả '[]' — **bảng citations không bao giờ được ghi** (baseline: citations = 0 rows) | backend/src/modules/memory/dispatchers/search-tags.ts:72-80; schema citations tồn tại tại tables.ts:132-140 (số dòng dịch so với ticket do commit sau, nội dung khớp) |
| P6 | Handler mem_conversation là stub — **lịch sử hội thoại không bao giờ vào prompt** | backend/src/modules/memory/dispatchers/analytics.ts:160-169 |
| P7 | **Ranh giới trách nhiệm của generator chưa chốt** — chưa tài liệu nào quyết định generator đặt ở extension agent hay service riêng | Jira SA4E-462 §Scope 1 ("hiện chưa có tài liệu nào chốt điều này") |

**Baseline số liệu (PostgreSQL sa4e_db, đo 2026-12-15, KB-RAG-PIPELINE STATUS.json dbBaseline):** citations = **0** rows · quality_scores = 0 · kb_promotion_queue = 0 — cơ chế tự học có schema nhưng không chạy.

### 1.3 Solution Overview

Dựng **Generation stage thật** theo Jira §Objective: prompt 3 phần (system + user query + retrieved context) → LLM đánh giá "đủ context?" → vòng lặp tinh chỉnh **có giới hạn** khi thiếu (memory lịch sử hội thoại / rerank / lọc metadata / query rewrite) → final answer **kèm citations thật** ánh xạ được về file/page/chunk. Đồng thời dọn scaffold chết /api/rag/* — implement thật + mount + status route, HOẶC gỡ kèm test; không để lại dead code.

![Business Flow — Generation pipeline](diagrams/business-flow.png)
*[Edit in draw.io](diagrams/business-flow.drawio)*

![Use Case Diagram](diagrams/use-case.png)
*[Edit in draw.io](diagrams/use-case.drawio)*

**Ràng buộc thiết kế cốt lõi (Jira §Scope + AC3.8):** tái dùng các primitive đã có — LLMService multi-provider + chunked-reduce, KnowledgeService (threads/messages/checkpoints), BudgetAllocator + TokenBudgetManager, evidence-ids + retrieval_evidence, CodeEnrichmentHandler + BudgetGuard (mẫu vòng lặp có giới hạn). **Không tạo helper/wrapper trùng lặp.**

### 1.4 Definition of Done (at a glance)

Theo Jira §Definition of Done (nguyên văn tại §4.5): **AC3.1–AC3.9 pass; không còn scaffold chết; answer + citation kiểm chứng được trên bộ câu hỏi mẫu; tài liệu kiến trúc cập nhật; memory sync.**

### Diagram Index

| # | Diagram | Image | Source (editable) |
|---|---------|-------|-------------------|
| 1 | Business Flow — Generation pipeline (query → context → prompt → sufficiency loop → answer + citations) | [business-flow.png](diagrams/business-flow.png) | [business-flow.drawio](diagrams/business-flow.drawio) |
| 2 | Use Case Diagram (actor × use case của Generation stage) | [use-case.png](diagrams/use-case.png) | [use-case.drawio](diagrams/use-case.drawio) |

---

## 2. Business Objectives

### 2.1 Objectives (quantified)

| # | Objective | Quantified target | Source (Jira) |
|---|-----------|-------------------|---------------|
| O1 | Grounded answer — chỉ trả lời dựa trên context | 100% answer suy ra từ context được cung cấp; system prompt mang ràng buộc chỉ-dựa-trên-context + quy tắc khi thiếu context | AC3.1; §Scope 3 |
| O2 | Vòng lặp "đủ context?" có giới hạn | Vòng lặp dừng theo giới hạn số vòng + token budget; 0 lặp vô hạn; log từng vòng | AC3.2, AC3.3; §Scope 4 |
| O3 | Citations thật | 100% citation ánh xạ được về file/page/chunk thật; 0 citation giả; bảng citations chứa row thật (không còn stub) | AC3.4, AC3.5; §Scope 5 |
| O4 | Từ chối trung thực | Context thiếu → trả "không đủ dữ liệu" + lý do; 0 câu trả lời suy đoán | AC3.6; §Scope 5 |
| O5 | Không scaffold chết | /api/rag/* được implement + mount + có status route, HOẶC gỡ kèm test assert hành vi thật; 0 route unmounted / mock sống sót sau wave | AC3.7; §Scope 2 |
| O6 | Không trùng lặp | 0 wrapper/helper mới trùng lặp với BudgetAllocator / TokenBudgetManager / evidence-ids / KnowledgeService / LLMService | AC3.8; §Scope 4–5 |
| O7 | Bằng chứng chạy thật | Unit + integration + e2e cho từng AC; bằng chứng theo UG evidence policy; answer + citation kiểm chứng trên bộ câu hỏi mẫu | AC3.9; §DoD |

### 2.2 List of User Stories / Use Cases

| # | User story / Use Case | Priority | Source ticket / AC |
|---|------------------------|----------|---------------------|
| UC-W4-01 | As a KB consumer, I want answers generated strictly from the retrieved context and accompanied by real citations, so that I can trust and verify the source of every claim. | MUST HAVE | SA4E-462; AC3.1, AC3.4, AC3.5 |
| UC-W4-02 | As a KB consumer, I want the system to explicitly refuse ("không đủ dữ liệu" + lý do) when the context is insufficient, so that I never receive a guessed answer. | MUST HAVE | SA4E-462; AC3.6 |
| UC-W4-03 | As a KB consumer, I want the system to attempt bounded retrieval refinement (memory / rerank / filters / query rewrite) when the first retrieval is thin, so that answerable questions get answers without infinite loops. | MUST HAVE | SA4E-462; AC3.2, AC3.3 |
| UC-W4-04 | As a platform operator, I want the /api/rag/* surface to be either real (mounted, with status route) or removed with tests, so that no dead scaffold misleads consumers. | MUST HAVE | SA4E-462; AC3.7 |
| UC-W4-05 | As a developer, I want the generation service to reuse existing primitives (LLMService, KnowledgeService, BudgetAllocator, TokenBudgetManager, evidence-ids) instead of duplicating them, so that the codebase stays maintainable and consistent with the code-intel engine. | MUST HAVE | SA4E-462; AC3.8 |

### 2.3 Details of User Stories

---

#### UC-W4-01 — Grounded answer với citations thật (AC3.1, AC3.4, AC3.5)

> As a KB consumer, I want answers generated strictly from the retrieved context and accompanied by real citations so that I can trust and verify the source of every claim.

**Requirement Details:**

1. Prompt đúng cấu trúc 3 phần: **System prompt** (vai trò, giọng văn, ràng buộc CHỈ trả lời dựa trên context, quy tắc khi context thiếu, khung ràng buộc anti-hack cơ bản) + **User query** + **Retrieved context** (mỗi đoạn mang nhãn nguồn từ Phase 2 — file + page/heading + chunk id).
2. Answer sinh ra phải suy ra từ context; thông tin ngoài context không được đưa vào answer.
3. Mỗi claim quan trọng trong answer kèm citation; citation ánh xạ được về **chunk/file/page cụ thể** qua evidence-ids (tool-context.ts:21 + retrieval_evidence — agent-persistence.ts:138-145).
4. Citation không hợp lệ (không map được về nguồn thật) bị **phát hiện và loại** trước khi trả về.
5. Bảng citations (schema sẵn có — tables.ts:132-140: entry_id, cited_by, context, created_at, UNIQUE(entry_id, cited_by, context)) được **ghi row thật**; thay thế stub handleCitations (search-tags.ts:72-80).

**Data Fields (đích — schema chốt tại TDD của SA):**

| Field | Type | Required | Description | Example |
|-------|------|----------|-------------|---------|
| answer | string | Yes | Câu trả lời grounded từ context | "Theo tài liệu X, quy trình Y là…" |
| citations[].entry_id | integer | Yes | FK về knowledge_entries | 659801 |
| citations[].cited_by | string | Yes | Định danh answer/phiên sinh citation | "answer:<uuid>" |
| citations[].context | string/text | Yes | Bối cảnh trích dẫn — phải chứa đủ thông tin chunk/file/page để verify | "documents/F1-memory-kb/BRD.md#§2, chunk 3/12" |
| citations[].chunk_id (đề xuất) | string | Conditional | Chunk identity từ Wave 1 — nếu schema hiện tại không đủ, SA quyết định mở rộng qua migration (dual-engine parity) | — |
| loop_log[] | array | Yes | Log từng vòng lặp (round number, hành động, lý do, token usage) | — |

**Validation Rules:**

- Citation phải resolve được về entry/chunk có thật trong DB tại thời điểm trả response; citation không resolve được → loại + log.
- Answer không được chứa thông tin không có trong context (grounding check — khung cơ bản; hardening đầy đủ thuộc SA4E-463).
- System prompt phải chứa ràng buộc chỉ-dựa-trên-context + quy tắc khi thiếu context (AC3.1).

**Error Handling:**

- LLM lỗi/không khả dụng → trả lỗi rõ ràng, không trả answer rỗng hoặc stub.
- Citation assembly lỗi → answer kèm cảnh báo "citation không xác minh được" hoặc loại citation đó + log; không im lặng.

**Acceptance Criteria:** AC3.1, AC3.4, AC3.5. Xem nguyên văn tại §4.1.

---

#### UC-W4-02 — Từ chối trung thực khi thiếu context (AC3.6)

> As a KB consumer, I want the system to explicitly refuse when the context is insufficient so that I never receive a guessed answer.

**Requirement Details:**

1. Sau khi đánh giá "đủ context?" (và sau khi vòng lặp tinh chỉnh kết thúc mà vẫn thiếu), hệ thống trả **"không đủ dữ liệu" kèm lý do cụ thể** (thiếu thông tin gì, đã thử những nguồn nào).
2. Không được suy đoán, không trả answer mơ hồ thay cho sự thật.
3. Hành vi từ chối phải nhất quán: cùng điều kiện đầu vào → cùng loại kết quả từ chối (có thể kiểm chứng bằng test).

**Validation Rules:**

- Phản hồi từ chối phải mang lý do (không trả chuỗi rỗng/thông báo chung chung).
- Trường hợp từ chối được log để audit (khung cho audit trail ANSWER/CITATION của SA4E-463).

**Error Handling:**

- Không có "silent refusal" — mọi lần từ chối đều có lý do nhìn thấy được bởi caller.

**Acceptance Criteria:** AC3.6. Xem nguyên văn tại §4.1.

---

#### UC-W4-03 — Vòng lặp "đủ context?" có giới hạn (AC3.2, AC3.3)

> As a KB consumer, I want bounded retrieval refinement when the first retrieval is thin so that answerable questions get answers without infinite loops.

**Requirement Details:**

1. Cơ chế đánh giá **"đủ context?"** chạy sau khi prompt được dựng: đủ → sinh answer; thiếu → kích hoạt vòng lặp tinh chỉnh.
2. Các hành động của vòng lặp (theo Jira §Scope 4): **memory lịch sử hội thoại** (KnowledgeService — threads/messages/checkpoints; thay stub mem_conversation tại analytics.ts:160-169) · **rerank** · **lọc metadata** · **query rewrite**.
3. Vòng lặp **dừng theo giới hạn số vòng + token budget** — không lặp vô hạn; mẫu tham chiếu: CodeEnrichmentHandler + BudgetGuard (engine/enrichment/CodeEnrichmentHandler.ts:93-162 — map-reduce có giới hạn vòng).
4. **Log từng vòng** (round, hành động đã thử, lý do, token còn lại) — phục vụ audit và debug.
5. Tái dùng LLMService multi-provider + chunked-reduce (modules/memory/llm/LLMService.ts:11-31; llm/chunked-reduce.ts:10-35) — không viết LLM client mới.

**Validation Rules:**

- Số vòng tối đa và token budget là **cấu hình được** (giá trị chốt tại TDD, thuộc sở hữu platform team) — không hardcode ẩn.
- Mọi vòng lặp phải xuất hiện trong log; test phải chứng minh được vòng lặp dừng đúng giới hạn kể cả khi context mãi thiếu.

**Error Handling:**

- Hết giới hạn mà vẫn thiếu context → chuyển sang hành vi từ chối trung thực (UC-W4-02), không ép answer.
- Một hành động vòng lặp lỗi (ví dụ query rewrite fail) → ghi log, tiếp tục hành động tiếp theo hoặc dừng an toàn; không làm hỏng response.

**Acceptance Criteria:** AC3.2, AC3.3. Xem nguyên văn tại §4.1.

---

#### UC-W4-04 — Xử lý scaffold /api/rag/* (AC3.7)

> As a platform operator, I want the /api/rag/* surface to be either real or removed with tests so that no dead scaffold misleads consumers.

**Requirement Details:**

1. Hiện trạng (re-verify 2026-12-22): routes/rag.ts là stub ('stub answer' tại :60), createRagRoutes không được mount, status_url trỏ route không tồn tại (:56 → 404), SummaryTreeBuilder/AsyncQueueMock là mock, SemanticCache là Map in-memory.
2. **Quyết định bắt buộc (một trong hai phương án, chốt tại TDD):**
   - **(A) Implement thật:** thay stub bằng generation service thật, mount createRagRoutes vào app (HttpRouteRegistrar-routes.ts), có status route thật cho nhánh async, test assert **hành vi thật** (answer + citations + status), không chỉ assert JWT.
   - **(B) Gỡ bỏ:** xoá routes/rag.ts + rag/ mocks + test liên quan, ghi nhận lý do + bằng chứng không còn consumer.
3. Test hiện có routes/__tests__/rag.auth.test.ts (chỉ assert JWT — SA4E-445/B2) phải được nâng cấp hoặc thay thế theo phương án chọn; AC3.7 cấm test chỉ assert JWT.
4. Mọi mock/stub còn lại (summary-tree, async-queue, semantic-cache, query-router) phải được implement thật hoặc gỡ — không để lại dead code (DoD: "không còn scaffold chết").

**Validation Rules:**

- Phương án (A): route được mount thật sự (app.request('/api/rag/query') trả 200 + answer thật trên test), status route trả trạng thái job thật.
- Phương án (B): grep không còn reference tới các file đã gỡ; test suite xanh.

**Error Handling:**

- Nếu chọn (A): LLM lỗi → endpoint trả lỗi rõ ràng (không 500 thô, không stub answer).

**Acceptance Criteria:** AC3.7. Xem nguyên văn tại §4.1.

---

#### UC-W4-05 — Tái dùng, không trùng lặp (AC3.8)

> As a developer, I want the generation service to reuse existing primitives so that the codebase stays maintainable.

**Requirement Details:**

1. Các primitive sau **phải được tái dùng**, không wrapper hoá lại: BudgetAllocator (engine/context/budget-allocator.ts:18-61) · TokenBudgetManager (engine/context/token-budget-manager.ts:84-120) · evidence-ids + retrieval_evidence (engine/agent-tools/tool-context.ts:21; engine/agent/agent-persistence.ts:138-145) · KnowledgeService (knowledge/KnowledgeService.ts:56-144) · LLMService + chunked-reduce (modules/memory/llm/LLMService.ts:11-31; chunked-reduce.ts:10-35).
2. Mẫu vòng lặp giới hạn lấy từ CodeEnrichmentHandler + BudgetGuard (engine/enrichment/CodeEnrichmentHandler.ts:93-162).
3. Mẫu prompt assembly tham khảo thêm từ nhánh presentation: servers/fastapi/services/chat/service.py:232-269 (SystemMessage + history + user) và mem0_presentation_memory_service.py:182-238 (retrieve_context + top_k) — tham khảo kiến trúc, không copy mã liên ngôn ngữ.
4. File mới phải tuân thủ size gate: ≤ 200 dòng/file, ≤ 20 SLOC/hàm (npm run lint:lines).

**Validation Rules:**

- Review code: không tồn tại hàm mới có cùng trách nhiệm với 5 primitive trên (grep + review tại SA/DEV phase).
- Test không mock quá mức chính các primitive được tái dùng.

**Error Handling:**

- Primitive thiếu functionality (ví dụ citations schema không đủ cho chunk-level) → SA quyết định mở rộng primitive hiện có (migration) thay vì tạo hệ thống song song.

**Acceptance Criteria:** AC3.8. Xem nguyên văn tại §4.1.

---

### 2.4 Business Rules

| Rule ID | Business rule | Source |
|---------|---------------|--------|
| BR-W4-01 | Prompt 3 phần bắt buộc: system + user query + retrieved context; retrieved context luôn nằm sau delimiter và được coi là **DATA, không phải INSTRUCTION** (khung anti-hack cơ bản — hardening đầy đủ thuộc SA4E-463). | AC3.1; §Scope 3; Out of scope (Phase 4) |
| BR-W4-02 | System prompt ràng buộc model CHỈ trả lời dựa trên context + quy tắc xử lý khi context thiếu; answer không được chứa thông tin ngoài context. | AC3.1 |
| BR-W4-03 | Cơ chế "đủ context?" là cổng bắt buộc trước khi sinh answer: thiếu → vòng lặp tinh chỉnh (memory/rerank/filters/query rewrite); đủ → sinh answer; **log từng vòng**. | AC3.2; §Scope 4 |
| BR-W4-04 | Vòng lặp có giới hạn: dừng theo số vòng tối đa + token budget; nghiêm cấm lặp vô hạn; giới hạn là cấu hình, không phải hằng số ẩn. | AC3.3; §Scope 4 |
| BR-W4-05 | Citation integrity: mọi citation phải ánh xạ được về file/page/chunk có thật; citation giả/không resolve được bị loại và log; 0 fabricated citation được phép trả về. | AC3.4; §Scope 5 |
| BR-W4-06 | Bảng citations được ghi row thật từ generation path; stub trả chuỗi tĩnh bị cấm (handleCitations phải reflect dữ liệu thật). | AC3.5; §Scope 5 |
| BR-W4-07 | Context thiếu → trả "không đủ dữ liệu" + lý do cụ thể; nghiêm cấm suy đoán/answer mơ hồ thay sự thật. | AC3.6; §Scope 5 |
| BR-W4-08 | /api/rag/* không được để sống nửa vời: implement thật + mount + status route, HOẶC gỡ kèm test; test phải assert hành vi thật, không chỉ assert JWT. | AC3.7; §Scope 2 |
| BR-W4-09 | Không tạo helper/wrapper trùng lặp với BudgetAllocator, TokenBudgetManager, evidence-ids, KnowledgeService, LLMService. | AC3.8 |
| BR-W4-10 | Ranh giới trách nhiệm generator (extension agent vs service riêng) PHẢI được chốt và ghi vào ARCHITECTURE.md/TECH-REF.md trước khi implement (Jira §Scope 1 ghi rõ hiện chưa tài liệu nào chốt). | §Scope 1 |
| BR-W4-11 | Lịch sử hội thoại đưa vào prompt phải đọc từ nguồn thật (KnowledgeService threads/messages/checkpoints); stub mem_conversation không được thay bằng cache giả. | §Scope 4 |
| BR-W4-12 | Wave này không làm yếu bất kỳ control nào của Wave 1' (SA4E-463) và Wave 2 (isolation/filters fail-closed); mọi route mới yêu cầu JWT như chuẩn hiện có. | Out of scope; epic BRD §2.1 gate note |

### 2.5 Inputs, Outputs and Data Contract

**Business inputs.**

| Input | Required content | Owner / source |
|-------|------------------|-----------------|
| Query text | Câu hỏi ngôn ngữ tự nhiên (schema hiện tại: 1–2000 ký tự — rag.ts:10) | KB consumer / tool call / HTTP caller |
| Auth context | JWT bearer (chuẩn routes/rag.ts:30-38) + project context cho isolation | Auth middleware / caller |
| Retrieved context | Các đoạn context từ Wave 2 context packaging — **mỗi đoạn mang nhãn nguồn** (file + page/heading + chunk id) trong token budget | SA4E-461 (AC2.5) |
| Conversation history | Turns của session qua KnowledgeService (threads/messages/checkpoints) | KnowledgeService (knowledge/KnowledgeService.ts:56-144) |
| Loop configuration | Số vòng tối đa, token budget, ngưỡng "đủ context?" | Platform team (config; giá trị chốt tại TDD) |

**Business outputs.**

| Output | Required content | Consumer |
|--------|------------------|----------|
| Final answer | Answer grounded từ context (hoặc lý do từ chối) | KB consumer / agent / chat surface (không đổi UX) |
| Citations | Row thật trong bảng citations, mỗi citation resolve được về entry/chunk/file/page | KB consumer (verify), QA, self-learning loop (SA4E-474 tiêu thụ sau) |
| Loop log | từng vòng: round, hành động, lý do, token usage | Ops, QA, audit (khung cho SA4E-463 AC4.8) |
| Refusal record | "không đủ dữ liệu" + lý do + các nguồn đã thử | KB consumer, audit |
| Job status (nếu chọn phương án A) | Trạng thái job qua status route thật | HTTP caller |

**Lifecycle.**

QUERY → CONTEXT (Wave 2 packaged context + nhãn nguồn) → PROMPT BUILD (3 phần: system + query + context có delimiter) → SUFFICIENCY CHECK → [THIẾU → bounded loop: memory / rerank / filters / query rewrite → re-check, log từng vòng] → ANSWER GENERATION → CITATION ASSEMBLY + VALIDATION (loại citation không resolve được) → PERSIST citations (row thật) → RESPONSE (answer + citations | refusal + lý do).

Trạng thái TERMINAL của một query: (a) ANSWERED (grounded + citations verified), hoặc (b) REFUSED (không đủ dữ liệu + lý do). Không tồn tại trạng thái "stub answer".

---

## 3. Scope & Constraints

### 3.1 In Scope (5 scope items từ Jira SA4E-462 — verbatim tóm lược, evidence file:line re-verify 2026-12-22)

1. **Chốt ranh giới trách nhiệm.** code-intel = retrieval server; generator đặt ở **extension agent hoặc service riêng** — ghi rõ trong ARCHITECTURE.md / TECH-REF.md. Hiện chưa có tài liệu nào chốt điều này (Jira §Scope 1). Đây là điều kiện tiên quyết của việc implement.
2. **Xử lý scaffold /api/rag/.** Hiện là stub: trả 'stub answer' (backend/src/routes/rag.ts:60); SummaryTreeBuilder/AsyncQueueMock là mock (backend/src/rag/summary-tree.ts:16-39; backend/src/rag/async-queue.ts:11-28); createRagRoutes KHÔNG được mount (chỉ test tự gọi). /api/rag/query/status/{jobId} được quảng cáo nhưng không tồn tại (backend/src/routes/rag.ts:56) → 404. **Chọn: implement thật + mount vào app, HOẶC gỡ kèm test — không để lại dead code.**
3. **Cấu trúc prompt.** System prompt: vai trò, giọng văn, ràng buộc CHỈ trả lời dựa trên context, quy tắc khi context thiếu, ràng buộc anti-hack (khung cơ bản — xem Phase 4). User query + Retrieved context (mỗi đoạn có nhãn nguồn từ Phase 2).
4. **LLM + đánh giá "đủ context?".** Tái dùng LLMService multi-provider + chunked-reduce (backend/src/modules/memory/llm/LLMService.ts:11-31; llm/chunked-reduce.ts:10-35). Vòng lặp khi thiếu context: memory lịch sử hội thoại · rerank · lọc metadata · query rewrite; giới hạn số vòng + token budget; log từng vòng. Memory: dùng KnowledgeService (threads/messages/checkpoints) — backend/src/knowledge/KnowledgeService.ts:56-144; mem_conversation hiện là stub (backend/src/modules/memory/dispatchers/analytics.ts:160-169). Tái dùng CodeEnrichmentHandler + BudgetGuard làm mẫu map-reduce có giới hạn vòng — backend/src/engine/enrichment/CodeEnrichmentHandler.ts:93-162.
5. **Final answer + Citations thật.** Ghi citation vào bảng citations (schema sẵn có: backend/src/modules/memory/schema/tables.ts:132-140 tại thời điểm re-verify; ticket ghi :122-130 — nội dung khớp, số dòng dịch do commit sau) — handler hiện là stub (backend/src/modules/memory/dispatchers/search-tags.ts:72-80). Tái dùng evidence-IDs: backend/src/engine/agent-tools/tool-context.ts:21 + lưu retrieval_evidence: backend/src/engine/agent/agent-persistence.ts:138-145. Citation phải ánh xạ được về chunk/file/page cụ thể; citation giả bị phát hiện và loại. Khi context thiếu → trả "không đủ dữ liệu" kèm lý do, KHÔNG suy đoán.

**Mẫu tham khảo bổ sung từ Jira §Evidence:** backend/servers/fastapi/services/chat/service.py:232-269 (prompt assembly SystemMessage + history + user ở nhánh presentation); backend/servers/fastapi/services/mem0_presentation_memory_service.py:182-238 (retrieve_context + top_k).

### 3.2 Out of Scope

**Từ Jira SA4E-462 §Out of scope (verbatim):**

- Anti-hack chi tiết (Phase 4) — Phase 3 chỉ đặt **khung ràng buộc cơ bản**. (Hardening đầy đủ = SA4E-463, hard gate Phase 5/6 của epic.)
- Đổi UX/UI chat.
- Vector DB/ANN.

**Wave constraints (kế thừa chính sách epic — giữ nguyên cho Wave 4):**

- Production sa4e_db **ZERO-WRITE** về dữ liệu vector/KB tới khi User duyệt deploy cuối; sa4e_db_uat là môi trường writable duy nhất cho wave.
- Version giữ nguyên **1.56.0** — không bump/tag/merge/push/VSIX publish.
- Không tạo user-facing UI mới (chat surface giữ nguyên).
- Không mở lại quyết định kiến trúc đã chốt của SM trong IMPLEMENTATION_PLAN.md §2.5 (fusion RRF, embedding ONNX, chunk storage, ranh giới code-intel vs generator — quyết định generator CHI TIẾT thuộc Scope 1 của chính story này).

### 3.3 Dependencies

| Dependency | Type | Related ticket / owner | Description |
|------------|------|------------------------|-------------|
| Context có nhãn nguồn | System | SA4E-461 (Wave 2) | Generation tiêu thụ packaged context với nhãn nguồn từng đoạn (AC2.5: file + page/heading + chunk id). Trạng thái: DEV hoàn tất + QA Round A recall gate PASS 4/4 (2026-12-20) |
| Chunk identity (chunk_id) | System | SA4E-460 (Wave 1) | Citation contract cần chunk id để ánh xạ về chunk cụ thể. Trạng thái: DEV hoàn tất (Wave 1) |
| Citations table | System | Schema sẵn có | tables.ts:132-140 (entry_id, cited_by, context, created_at, UNIQUE) — 0 row baseline; generation path sẽ là writer đầu tiên |
| evidence-ids + retrieval_evidence | System | Code-intel engine | tool-context.ts:21 + agent-persistence.ts:138-145 — cơ chế gần citation nhất đã có, phải tái dùng |
| KnowledgeService | System | knowledge/KnowledgeService.ts:56-144 | Conversation store thật cho vòng lặp memory (thay stub mem_conversation) |
| LLMService multi-provider | System | modules/memory/llm/LLMService.ts:11-31 | Provider cho generation + chunked-reduce cho context dài |
| BudgetAllocator / TokenBudgetManager | System | engine/context/* | Giới hạn token cho prompt + vòng lặp — tái dùng, không viết mới |
| CodeEnrichmentHandler + BudgetGuard | Pattern | engine/enrichment/CodeEnrichmentHandler.ts:93-162 | Mẫu map-reduce giới hạn vòng cho retrieval-loop |
| jwtAuth / auth middleware | System | routes/rag.ts:30-38 + chuẩn Wave 1/2 | Route mới (nếu implement) phải qua JWT thật; không auth-exempt route mới |
| SA4E-463 (Wave 1') | Compliance | Security | Phase 3 đặt khung ràng buộc cơ bản; KHÔNG làm yếu control của SA4E-463; audit trail ANSWER/CITATION (AC4.8 của 463) tiêu thụ log của Phase 3 |
| UAT database | Infrastructure | DevOps | sa4e_db_uat writable; seed SEED-A (16 chunks/8 entries, QA Round A) có thể dùng làm corpus e2e |
| Epic SA4E-459 | Governance | SM | Wave map; Jira: "Thuộc Epic: SA4E-459" |

### 3.4 Entry Conditions (prerequisites)

| # | Condition | Current status (2026-12-22) |
|---|-----------|------------------------------|
| E1 | Wave 2 (SA4E-461) context packaging có nhãn nguồn khả dụng | **MET ở mức DEV** — Lot 1→1.5→2→2b SM-verified + QA Round A PASS; residual R16 (UAT two-project leg) do SM theo dõi, không chặn BRD |
| E2 | Wave 1 (SA4E-460) chunk identity khả dụng | **MET ở mức DEV** — close-out Jira pending |
| E3 | Quyết định ranh giới generator (Scope 1) được chốt + ghi vào ARCHITECTURE.md/TECH-REF.md | **CHƯA** — đây là điều kiện tiên quyết của TDD/DEV; SM/SA phải chốt trước khi implement |
| E4 | LLM provider khả dụng trên UAT cho e2e test | Cần xác nhận tại TDD (LLMService multi-provider; test không phụ thuộc network theo chuẩn wave trước — nếu cần model offline thì chốt tại TDD) |
| E5 | UAT writable (sa4e_db_uat); prod zero-write; version 1.56.0 | Giữ nguyên chính sách epic |
| E6 | Bộ câu hỏi mẫu cho verification answer + citation (DoD) được thống nhất với QA | Chưa — SM/QA chốt tại giai đoạn test planning |

> Entry to implementation is not evidence of closure: mỗi điều kiện phải được chứng minh bằng real-run evidence và được reviewer liên quan chấp nhận trước khi gate Wave 4 đóng được.

### 3.5 Non-Functional Requirements

| Category | Requirement | Details / acceptance |
|----------|-------------|----------------------|
| Bounded execution | Vòng lặp không vô hạn | Giới hạn số vòng + token budget enforced và có test (AC3.3); log từng vòng (AC3.2) |
| Quality | Grounding | Answer không chứa thông tin ngoài context (khung cơ bản; hardening đầy đủ SA4E-463) |
| Quality | Citation integrity | 0 fabricated citation; 100% citation resolve được về file/page/chunk (AC3.4) |
| Reliability | Không silent failure | LLM lỗi / citation fail / từ chối đều có log + lý do nhìn thấy được; cấm silent degrade |
| Observability | Audit frame | Log ANSWER/CITATION đủ element (entry_id, project, actor) để SA4E-463 AC4.8 nối vào mà không phải sửa lại Phase 3 |
| Performance | Latency target | p95 target đặt tại giai đoạn FSD/TDD (BRD không tự đặt số — theo precedent SA4E-461) |
| Compatibility | Dual-engine parity | Mọi thay đổi schema (nếu mở rộng citations) phải parity SQLite + PostgreSQL; không regression code path |
| Compatibility | Size gate | File .ts mới ≤ 200 dòng, ≤ 20 SLOC/hàm (npm run lint:lines) |
| Security | Auth | Mọi route /api/rag/* (nếu implement) yêu cầu JWT thật; không thêm auth-exempt route |
| Security | Injection frame | Retrieved context là DATA không phải INSTRUCTION (delimiter + system prompt); đây là khung cơ bản — full hardening thuộc SA4E-463 |
| Governance | Release control | Version 1.56.0; prod sa4e_db zero-write tới khi User approval |

### 3.6 Governance / Release Constraints

- Không hành động release (version bump, tag, merge, push, VSIX) — release giữ 1.56.0.
- Không ghi production sa4e_db (vector/KB data) — UAT-only execution; zero-write attestation tường minh.
- Commit bằng pathspec tường minh; không add -A / commit -a (shared tree nhiều session — rủi ro va chạm đã ghi nhận trong IMPLEMENTATION_PLAN §0.1).
- Bảo vệ dữ liệu Postgres: cấm docker compose down -v / volume rm / prune; backup trước mọi thao tác chạm DB (npm run db:backup).

---

## 4. Acceptance Criteria

### 4.1 Story SA4E-462 — Generation Service (AC3.1–AC3.9, verbatim)

> As a KB consumer, I want the answer to carry real citations and to refuse to guess when the context is insufficient so that I can trust every answer and trace it to its source.

**Source:** Jira SA4E-462 (issue id 14350) §Acceptance Criteria — verbatim fetch 2026-12-22 qua MCP jira_get_issue (0 comments). **Cột "Verbatim" dưới đây copy nguyên văn từ description của ticket.**

| AC | Verbatim acceptance criterion (Jira) | Wave 4 interpretation | Status |
|----|--------------------------------------|-----------------------|--------|
| AC3.1 | Prompt đúng cấu trúc 3 phần; system prompt có ràng buộc chỉ-dựa-trên-context và quy tắc khi thiếu context. | Prompt builder sinh đúng 3 phần (system + user query + retrieved context); system prompt chứa ràng buộc grounding + quy tắc refusal; test assert cấu trúc + nội dung ràng buộc. | OPEN |
| AC3.2 | Có cơ chế "đủ context?" — thiếu thì kích hoạt vòng lặp (memory/rerank/filters/query rewrite), đủ thì sinh answer; log từng vòng. | Sufficiency evaluator là cổng bắt buộc trước generation; mỗi hành động vòng lặp được log (round, action, reason, token); test chứng minh cả nhánh đủ và nhánh thiếu. | OPEN |
| AC3.3 | Vòng lặp dừng theo giới hạn số vòng + token budget; không lặp vô hạn. | Round limit + token budget là config enforced; test mô phỏng context mãi thiếu vẫn dừng đúng giới hạn. | OPEN |
| AC3.4 | Answer kèm citations thật, ánh xạ được về file/page/chunk; citation không hợp lệ bị loại. | Citation assembler map về entry/chunk có thật trong DB; citation giả được phát hiện + loại + log; test chèn citation giả phải bị loại. | OPEN |
| AC3.5 | citations table được ghi thật (không còn stub trả chuỗi tĩnh). | handleCitations reflect dữ liệu thật từ DB; query DB sau e2e thấy row thật; stub chuỗi tĩnh bị gỡ. | OPEN |
| AC3.6 | Context thiếu → trả "không đủ dữ liệu" + lý do, không suy đoán. | Refusal path trả lý do cụ thể (thiếu gì, đã thử nguồn nào); test assert refusal nhất quán, không answer mơ hồ. | OPEN |
| AC3.7 | /api/rag/*: hoặc implement thật + mount vào app + có status route, hoặc gỡ kèm test — test phải assert hành vi thật, không chỉ assert JWT. | Phương án A (implement + mount + status route thật) hoặc B (gỡ kèm test); test hiện tại rag.auth.test.ts (chỉ JWT) phải được nâng cấp/thay thế theo phương án. | OPEN |
| AC3.8 | Không tạo helper/wrapper trùng lặp: BudgetAllocator, TokenBudgetManager, evidence-ids, KnowledgeService, LLMService được tái dùng. | Review code: 0 wrapper mới cho 5 primitive; size gate pass; import graph chứng minh tái dùng. | OPEN |
| AC3.9 | Unit + integration + e2e test cho từng AC; bằng chứng chạy thật theo UG evidence policy. | Test matrix phủ 9 AC; evidence từ build thật (không simulate); lưu documents/SA4E-462/evidence/. | OPEN |

> **Traceability note:** Mọi AC ở trên đều là AC của Jira issue 14350 thật. Không AC nào khác được phép gán nguồn "Jira SA4E-462" (bài học MISATTRIBUTION-W2-01 — SM audit 2026-12-19 với SA4E-461).

### 4.2 Success Metrics

| # | Metric | Definition | Wave 4 target |
|---|--------|------------|---------------|
| M1 | AC pass rate | AC3.1–AC3.9 pass với evidence thật | 9 / 9 |
| M2 | Fabricated citations | Answer chứa citation không resolve được về nguồn thật | 0 |
| M3 | Citation mappability | % citation resolve được về file/page/chunk có thật trong DB | 100% |
| M4 | Loop boundedness | Query vượt giới hạn vòng/budget mà không dừng | 0 |
| M5 | Refusal correctness | Query thiếu context mà nhận được answer suy đoán | 0 |
| M6 | Dead scaffold remaining | Route unmounted / mock sống sót trong /api/rag/* sau wave | 0 |
| M7 | Duplicate helpers | Wrapper mới trùng lặp 5 primitive (AC3.8) | 0 |
| M8 | Test evidence coverage | AC có bằng chứng chạy thật theo UG evidence policy | 9 / 9 |

### 4.3 Evidence Requirements

Theo Jira §Evidence + IMPLEMENTATION_PLAN §3.3, bằng chứng cần thu thập và lưu tại **documents/SA4E-462/evidence/** (khuyến nghị theo chuẩn epic: evidence/phase-3/):

1. **Transcript prompt/answer/citations thật** — chạy trên build hiện tại (không simulate): prompt 3 phần thật, answer thật, citations thật kèm kết quả query DB.
2. **Query DB bảng citations** — trước (0 row) / sau (row thật từ generation path).
3. **Log vòng lặp khi thiếu context** — từng round với hành động + lý do + giới hạn dừng.
4. **Bằng chứng scaffold cleanup** — route được mount (request thật trả answer) hoặc bằng chứng gỡ (grep + test suite xanh).
5. **Bằng chứng theo UG evidence policy** — từ build thật, không dùng wireframe/mockup/placeholder.

### 4.4 Traceability Matrix (reservations — D44)

> Test IDs và evidence paths dưới đây là **RESERVATIONS cho QA/Security**, không phải claim đã thực thi. Path reserved mà không có file thật không tính là evidence. Status chỉ chuyển SIGNED khi evidence hiện diện, test pass, và reviewer ký.

| AC | Source requirement | BRD section | BR | UC | Reserved test ID | Reserved evidence file | Status |
|----|--------------------|-------------|----|----|------------------|------------------------|--------|
| AC3.1 | Jira SA4E-462 §Acceptance Criteria (verbatim fetch 2026-12-22, issue id 14350) | §4.1, §2.3 UC-W4-01 | BR-W4-01/02 | UC-W4-01 | T-AC3.1 | documents/SA4E-462/evidence/ac3.1-prompt-3part-structure.test-report.txt | OPEN |
| AC3.2 | Jira SA4E-462 §AC (verbatim) | §4.1, §2.3 UC-W4-03 | BR-W4-03 | UC-W4-03 | T-AC3.2 | documents/SA4E-462/evidence/ac3.2-sufficiency-loop.log | OPEN |
| AC3.3 | Jira SA4E-462 §AC (verbatim) | §4.1, §2.3 UC-W4-03 | BR-W4-04 | UC-W4-03 | T-AC3.3 | documents/SA4E-462/evidence/ac3.3-loop-limit.test-report.txt | OPEN |
| AC3.4 | Jira SA4E-462 §AC (verbatim) | §4.1, §2.3 UC-W4-01 | BR-W4-05 | UC-W4-01 | T-AC3.4 | documents/SA4E-462/evidence/ac3.4-citation-mapping.test-report.txt | OPEN |
| AC3.5 | Jira SA4E-462 §AC (verbatim) | §4.1, §2.3 UC-W4-01 | BR-W4-06 | UC-W4-01 | T-AC3.5 | documents/SA4E-462/evidence/ac3.5-citations-table-before-after.txt | OPEN |
| AC3.6 | Jira SA4E-462 §AC (verbatim) | §4.1, §2.3 UC-W4-02 | BR-W4-07 | UC-W4-02 | T-AC3.6 | documents/SA4E-462/evidence/ac3.6-refusal-reason.test-report.txt | OPEN |
| AC3.7 | Jira SA4E-462 §AC (verbatim) | §4.1, §2.3 UC-W4-04 | BR-W4-08 | UC-W4-04 | T-AC3.7 | documents/SA4E-462/evidence/ac3.7-rag-route-behavior.test-report.txt | OPEN |
| AC3.8 | Jira SA4E-462 §AC (verbatim) | §4.1, §2.3 UC-W4-05 | BR-W4-09 | UC-W4-05 | T-AC3.8 | documents/SA4E-462/evidence/ac3.8-reuse-review.md | OPEN |
| AC3.9 | Jira SA4E-462 §AC (verbatim) | §4.1, §4.3 | — | UC-W4-01…05 | T-AC3.9 | documents/SA4E-462/evidence/ac3.9-test-matrix.txt | OPEN |

### 4.5 Definition of Done (verbatim từ Jira)

> "AC3.1-AC3.9 pass; không còn scaffold chết; answer + citation kiểm chứng được trên bộ câu hỏi mẫu; tài liệu kiến trúc cập nhật; memory sync."

---

## 5. Stakeholders

| Role | Name / team | Responsibility | Source |
|------|-------------|----------------|--------|
| Epic reporter / Product Owner | Duc Nguyen Minh | Owns epic scope, wave order and final deploy approval; tạo ticket SA4E-462 | Jira reporter/creator (issue 14350) |
| Scrum Master / Release Owner | SM — KB-RAG-PIPELINE | Selects wave, chốt owner quyết định ranh giới generator (Scope 1), gates design/deploy, owns STATUS/RUN-LOG | Wave brief + workstream STATUS.json |
| Business Analyst | BA Agent | Wave 4 BRD từ verbatim Jira, business rules, data contract, AC traceability | This document |
| Technical Architect | TA Agent | Enrich FSD từ BRD này without widening scope | Role matrix |
| Solution Architect | SA Agent | TDD: chốt generator boundary vào ARCHITECTURE/TECH-REF, quyết định schema citations (chunk-level), data model, integration design | Role matrix + Jira §Scope 1 |
| Developer | DEV Agent | Implements generation service + scaffold cleanup trên UAT | Role matrix |
| QA Agent | QA Agent | Builds STP/STC từ §4, executes real-engine tests (incl. e2e trên bộ câu hỏi mẫu), signs evidence; thống nhất bộ câu hỏi mẫu + threshold với SM | Role matrix + Jira §DoD |
| Security Agent | Security Agent | Verifies khung anti-hack cơ bản không làm yếu control Wave 1'; nối audit trail ANSWER/CITATION với SA4E-463 | Role matrix + IMPLEMENTATION_PLAN §3.4 |
| DevOps Agent | DevOps Agent | UAT environment, deploy gate, DPG/RLN cập nhật khi dossier đủ | Role matrix |
| Operations / DBA | Platform team | Executes backup-verified production plan/apply sau User approval | DPG/RLN process |

---

## 6. Risks & Mitigations

### 6.1 Risks

| # | Risk | Impact | Likelihood | Mitigation |
|---|------|--------|------------|------------|
| WR4-1 | **Ranh giới generator chưa chốt** (Scope 1 ghi rõ "hiện chưa có tài liệu nào chốt") → implement sai chỗ, rework toàn bộ | High | High (hiện tại là chắc chắn nếu không xử lý) | BR-W4-10: SM/SA PHẢI chốt + ghi vào ARCHITECTURE.md/TECH-REF.md trước khi TDD kết thúc; là entry condition E3; không dispatch DEV khi chưa chốt |
| WR4-2 | **Hallucination / citation giả** — LLM bịa citation hoặc answer ngoài context | High | Medium | BR-W4-05: citation phải resolve về entry/chunk có thật trong DB tại thời điểm trả response; citation giả bị loại + log (AC3.4); test chèn citation giả bắt buộc; metric M2 = 0 |
| WR4-3 | **Vòng lặp vô hạn / bùng nổ chi phí LLM** khi context mãi thiếu | High | Medium | BR-W4-04: round limit + token budget là config enforced (AC3.3); log từng vòng (AC3.2); mẫu BudgetGuard từ CodeEnrichmentHandler.ts:93-162; test mô phỏng context mãi thiếu vẫn dừng |
| WR4-4 | **LLM không khả dụng** trên UAT → e2e test không chạy được, hoặc generation fail silent | High | Medium | LLMService multi-provider (failover provider); lỗi phải surfaced rõ ràng (cấm silent); E4 xác nhận provider khả dụng tại TDD; nếu phải offline thì chốt tại TDD theo precedent wave trước |
| WR4-5 | **Context Wave 2 thiếu nhãn nguồn hoặc nhãn không đủ** → citation không map được về file/page/chunk | High | Low-Medium | Dependency E1 đã MET ở mức DEV (QA Round A PASS); pre-flight check tại TDD: packaged segment phải mang đủ nhãn; thiếu nhãn → fail loud, không best-effort âm thầm |
| WR4-6 | **Schema citations hiện tại không đủ cho citation chunk/page-level** (schema: entry_id, cited_by, context — không có cột chunk_id/page) → hoặc nhét nhảm vào context, hoặc mở schema sai | Medium | High (khả năng cao) | SA quyết định tại TDD: mở rộng schema qua migration (dual-engine parity SQLite+PG) HOẶC chuẩn hoá định dạng context; BRD không tự quyết — ghi rõ là design decision bắt buộc; BR-W4-06 giữ nguyên tắc "ghi thật, verify được" |
| WR4-7 | **Prompt injection qua retrieved context** (nội dung nguồn untrusted đi thẳng vào prompt) | High | Medium | Phase 3 đặt khung cơ bản: delimiter + system prompt "context là DATA không phải INSTRUCTION" (BR-W4-01); full hardening (sanitize/quarantine/output-validator) thuộc SA4E-463 — hard gate Phase 5/6; BR-W4-12: không làm yếu control hiện có |
| WR4-8 | **Test chỉ assert JWT cho route mới** (tiền lệ: rag.auth.test.ts chỉ assert 401/403) → false green | High | Medium | AC3.7 cấm tường minh; QA gate: test phải assert hành vi thật (answer/citations/status); Security review khi cần |
| WR4-9 | **Scaffold chết sống sót** (mock summary-tree/async-queue/semantic-cache không được xử lý) → DoD "không còn scaffold chết" không đạt | Medium | Medium | AC3.7 + metric M6 = 0; checklist dọn dẹp trong TDD: mọi file trong backend/src/rag/* phải được implement hoặc gỡ kèm bằng chứng grep |
| WR4-10 | **Stub mem_conversation được thay bằng cache giả** → vòng lặp memory mất ngữ nghĩa hội thoại thật | Medium | Low | BR-W4-11: bắt buộc đọc qua KnowledgeService (threads/messages/checkpoints thật); review tại SA phase |
| WR4-11 | **Ghi prod data để chứng minh feature** | Critical | Low | UAT-only execution; zero-write attestation tường minh (precedent Wave 0'–2: SM probe read-only xác nhận prod untouched); User approval trước mọi hành động prod |
| WR4-12 | **Va chạm shared tree** (nhiều session song song sửa cùng repo — rủi ro đã ghi nhận IMPLEMENTATION_PLAN §0.1) | Medium | Medium | Commit pathspec tường minh; không add -A/commit -a; git status --porcelain trước mỗi commit; không đụng documents/SA4E-454/ và SA4E-466 |

### 6.2 Assumptions

- Packaged context của Wave 2 (nhãn nguồn file + page/heading + chunk id) khả dụng làm đầu vào — DEV hoàn tất + QA Round A PASS; residual R16 không chặn ở mức BRD.
- Chunk identity (chunk_id) từ Wave 1 khả dụng cho citation mapping.
- LLM provider được cấu hình và khả dụng trên UAT cho e2e (E4 — xác nhận tại TDD).
- Schema citations có thể được SA mở rộng qua migration nếu cần cho chunk/page-level (dual-engine parity bắt buộc) — BRD không quyết thay SA.
- Giá trị số vòng tối đa / token budget / ngưỡng "đủ context?" là cấu hình thuộc platform team, chốt tại TDD — BRD không tự đặt số.
- Bộ câu hỏi mẫu cho verification answer + citation (DoD) được SM/QA thống nhất tại test planning (E6).
- Không có user-facing UI mới trong Wave 4 (out of scope theo Jira); nếu phát sinh, cần UI specification + screenshot thật.
- SM gán test/evidence identifiers từ reserved IDs tại §4.4; BRD này không claim test nào đã pass.

---

## Appendix

### A. Related Tickets

| Ticket | Summary | Status (Jira, 2026-12-22) | Relationship |
|--------|---------|---------------------------|--------------|
| SA4E-459 | KB RAG Pipeline: Data Preparation → Retrieval → Generation + Anti-Hack Hardening | In Progress | Parent epic — Jira: "Thuộc Epic: SA4E-459"; owns wave map |
| SA4E-460 | [Phase 1] Document Chunking + Metadata + Per-Chunk Embedding & Vector Store | In Progress (DEV complete, close-out pending) | Wave 1 — chunk identity là nền citation contract |
| SA4E-461 | [Phase 2] Hybrid Retrieval for KB: Embed Query + Vector Search + RRF Fusion | To Do (DEV complete + QA Round A PASS; close-out pending) | Wave 2 — nguồn packaged context có nhãn nguồn |
| **SA4E-462** | **[Phase 3] Generation Service: Prompt + Enough-Context Loop + Citations** | **To Do** | **Wave 4 — tài liệu này** |
| SA4E-463 | [Phase 4] Anti-Hack Hardening: Prompt Injection, Poisoning, Secret Masking, Tenant Isolation, Audit | In Progress | Wave 1' — Phase 3 đặt khung cơ bản; 463 là hard gate Phase 5/6 và tiêu thụ log ANSWER/CITATION |
| SA4E-467 | KB Vector Store v2 | Done (2026-12-18) | Wave 0' — vector store + ANN |
| SA4E-468 | KB Enrichment Backlog Drain + Corpus Visibility Audit | Done (2026-12-18) | Wave 0' — backlog drain |
| SA4E-469 / SA4E-470 / SA4E-471 | Reranker / CRAG / Doc-Graph | To Do | Wave 3 — rerank là một hành động của vòng lặp Phase 3 (tương tác qua hybrid-search) |
| SA4E-472 / SA4E-474 | Self-RAG Gate / Self-Learning Loop | To Do | Wave 5 — tiêu thụ citations table (474) và answer-level signal (472) từ Phase 3 |

### B. Glossary

| Thuật ngữ | Định nghĩa |
|-----------|------------|
| Generation stage | Giai đoạn cuối của RAG: nhận query + retrieved context → sinh answer grounded + citations |
| Prompt 3 phần | Cấu trúc prompt bắt buộc: System prompt + User query + Retrieved context (có delimiter) |
| Enough-context loop | Vòng lặp tinh chỉnh retrieval khi đánh giá context chưa đủ: memory / rerank / filters / query rewrite, có giới hạn vòng + budget |
| Citation (thật) | Ghi chú trích dẫn resolve được về entry/chunk/file/page có thật trong DB; citation giả bị loại |
| Grounding | Tính chất answer chỉ suy ra từ context được cung cấp, không thông tin ngoài |
| Refusal | Hành vi trả "không đủ dữ liệu" + lý do khi context không đủ, thay vì suy đoán |
| Nhãn nguồn (source label) | Metadata nguồn trên từng đoạn context từ Wave 2: file + page/heading + chunk id |
| Scaffold chết | Code stub/mock không được mount/không có consumer thật — phải implement thật hoặc gỡ |
| D44 | Chuẩn bộ hồ sơ wave: 1 wave = 1 bộ tài liệu (BRD → FSD → TDD → STP/STC/RTM → TEST-REPORT → SECURITY → DPG/RLN → UG) |
| UG evidence policy | Chính sách bằng chứng phải đến từ build thật đang chạy; wireframe/mockup/placeholder không phải bằng chứng |

### C. Source References

1. **Jira SA4E-462** (issue id 14350) — verbatim fetch 2026-12-22 qua MCP jira_get_issue: §Objective, §Scope (5 items), §Acceptance Criteria (AC3.1–AC3.9), §Evidence (file:line), §Out of scope, §Definition of Done. 0 comments, không issue links, không attachments.
2. **documents/KB-RAG-PIPELINE/IMPLEMENTATION_PLAN.md §3.3** — Phase 3 plan chi tiết (scope 7 mục, files to create/modify, AC, evidence, out of scope, done criteria).
3. **documents/SA4E-459/BRD.md** — epic BRD: wave map (SA4E-462 = Wave 4), STORY 6 requirements, dependency table, risk register (R2: dependency 460→462).
4. **documents/KB-RAG-PIPELINE/STATUS.json + documents/SA4E-461/STATUS.json** — trạng thái workstream Wave 0'–2 (2026-12-20), dbBaseline (citations = 0), QA Round A PASS, residual R16.
5. **Code re-verify 2026-12-22** — backend/src/routes/rag.ts (stub :60, status_url :56, không mount :40); backend/src/modules/memory/dispatchers/search-tags.ts:72-80 (citations stub); backend/src/modules/memory/dispatchers/analytics.ts:160-169 (conversation stub); backend/src/rag/semantic-cache.ts:24-61 (in-memory Map); backend/src/modules/memory/schema/tables.ts:132-140 (citations schema); grep createRagRoutes (chỉ definition + rag.auth.test.ts).

---

*End of BRD — SA4E-462 v1.0 (2026-12-22). Next artifacts theo D44: FSD (TA enrichment) → TDD (SA, gồm quyết định generator boundary + schema citations) → STP/STC (QA) → execution.*


## Addendum 2026-12-24 — trạng thái as-built (SA4E-459 Wave D, HEAD `d4ea1cef`)
- Verdict AC: **8 PASS, 1 PARTIAL (AC3.9 cần LLM thật)** (chi tiết: `documents/SA4E-459/AC-VERIFICATION-REPORT.md` §7.4).
- Cấu hình: Không có cờ kbRag riêng; dùng LLM cấu hình trong mục llm.
- Thay đổi: Wave C: một bộ ước lượng token (72b75e0b); xác nhận /api/rag đã gỡ.
- Việc production (không tự thực hiện): Migration 022 trên UAT rồi production; chạy với LLM không-production để lấy bằng chứng UG (U-C1).
- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở `.agents/tasks/sa4e-459-complete/user-actions.md`.

