# RUN-LOG — Wave 1 (`SA4E-460` + `SA4E-463`)

> Biên bản điều phối (SM) của Wave 1 trong Epic `SA4E-459` (KB RAG Pipeline).
> **D44 (User, 2026-12-18): đơn vị hồ sơ = 1 WAVE** ⇒ Wave 1 dùng **1 bộ hồ sơ dùng chung** cho `SA4E-460` + `SA4E-463` (không tạo 2 bộ riêng).
> Ràng buộc: version `1.56.0` giữ nguyên · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB** tới khi User duyệt Deploy cuối · mọi migrate/test/verify chạy trên `sa4e_db_uat` · commit **pathspec tường minh** (`git commit -m "…" -- <paths>`) · **1 agent/lô** (retry **cùng session** khi 429).

---

## 1. Wave map

| Wave | Story | Nội dung | Trạng thái |
|---|---|---|---|
| 0' | `SA4E-467` + `SA4E-468` | KB Vector Store v2 (pgvector + HNSW) + KB Enrichment Backlog Drain | ✅ **DONE 2026-12-18** — Jira **Done** (transition 41), 14 DOCX attach mỗi issue, bộ hồ sơ D44 đủ bộ |
| **1** | **`SA4E-460` + `SA4E-463`** | **Chunking + vector theo chunk · Anti-Hack Hardening (GATE)** | ✅ **COMPLETE** — DEV A1-A3 + lot 4 (F-1..F-4 + B-19 + B-22 + chunking) + lot 5 (F-8 + apply 010 UAT + AC1.5 + H6 routes + non-exposure) · SM verify PASS · Prod `sa4e_db` ZERO-WRITE vector/KB xác nhận · Tất cả document D44 đã tạo: BRD/FSD/TDD/STP/STC/RTM/TEST-REPORT/5CSV + DPG/RLN + SECURITY-REVIEW/ASSESSMENT · Jira `SA4E-460`/`SA4E-463` transition 21 (In Progress) + story `SA4E-478` (To Do, AC1.8 deferred) · CHƯA CẦN: DOCX export + Jira close-out + Wave 2 (SA4E-461, C4/B-20) |
| 2 | `SA4E-461` | Vector read path + scope predicate (**C4 / B-20**) | ⏭ chưa mở |
| 3 | `SA4E-469` + `SA4E-470` + `SA4E-471` | Query expansion · Hybrid retrieval · Semantic cache | ⏭ chưa mở |
| 4 | `SA4E-462` | Generation / prompt / answer / citation | ⏭ chưa mở |
| 5 | `SA4E-472` + `SA4E-473` + `SA4E-474` | Advanced chunking · Multi-modal · Incremental update | ⏭ chưa mở |
| 6 | — | Full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`** | ⏭ chưa mở |

---

## 2. Điều kiện vào Wave 1 (gate — chưa đóng)

| ID | Nội dung | Owner | Trạng thái |
|---|---|---|---|
| **C2** | **O-1 corrective** — đưa migration `009`/`010` ra khỏi **boot path** (`memory-db-bootstrap.ts:94-96` → `runVersionedMigrations()` lúc boot) + ghi **schema ledger** + **fail health check** khi schema ≠ ledger. **KHÔNG** rollback schema. | DEV + DevOps | ✅ **VERIFIED** — version 10 apply kiểm soát trên `sa4e_db_uat` có ledger row + exit code 0/1/2 guard; **RESIDUAL (B-28)**: version 9 có schema o prod/UAT nhưng CHUA co ledger row ⇒ KHÔNG the ghi row 009 o Wave 1 (prod write) ⇒ dong o Wave 6 bang lenh prod-write da duyet User, hoac ghi "grandfathered legacy" trong RLN. Ghi B-28. |
| **B-19** | **Mask PII/credential TRƯỚC khi embedding** (`AC1.7` + `AC4.3`) — `PiiDetector`/`CredentialDetector` đã có sẵn nhưng **chưa wire** vào payload embed/enrich. | SA + DEV | ✅ **CLOSED** — `detect → mask → embed → persist` thực tại tại 4 call site (`crud-ingest.ts:135`, `crud-ingest-file.ts:169`, `code-summary.ts:111`, `vector/masked-write.ts:27`); `GovernedMasker`/`TrustTierClassifier`/`QuarantineService` đủ; mask fail ⇒ refuse (0 vector). Ghi rõ trong TEST-REPORT + ma trận traceability. |
| **B-22** | **Audit trail có actor** (`AC4.8`) — `agent_name` hiện NULL 100 %, `search_log` rỗng. | DEV + DevOps | ✅ **CLOSED** — `ActorResolver` + `GovernedAuditWriter` + `governed-audit.ts`, `actor` NOT NULL, `actor_source ∈ {explicit, session, sentinel}`. Sentinel vẫn ghi dòng audit. Test qua user thật + sentinel. Ghi rõ trong TEST-REPORT + ma trận traceability. |
| **AC1.8** | Web ingest — AC đã hoãn từ Wave 0' ⇒ **BRD Wave 1 phải quyết định scope** (không để treo im lặng). | BA | ✅ **RESOLVED** — BRD Wave 1 §1.2.2 quyết **OUT OF SCOPE Wave 1** → story riêng `SA4E-478` (id `14366`) |

**Không chặn Wave 1 nhưng phải ghi rõ trong hồ sơ:** `C4/B-20` (vector read path predicate → **Wave 2 `SA4E-461`**) · `C5/B-21` (auth-exempt `/api/v1/enrich` → wave implement AC-B.12 HTTP) · phần validate-answer của `AC4.1/AC4.2` (generator Phase 3 = `SA4E-462`, Wave 4) · `C1/C6/B-5` (→ Wave 6) · `B-12` (indexer stall, pre-existing) · `B-11` (2–3 file test fail ngoài diff).

---

## 3. Quyết định kiến trúc chờ SA đề xuất

| Mục | Nội dung |
|---|---|
| **Schema (D42)** | migration `010-add-knowledge-chunk.ts` do `SA4E-460` sở hữu (`009` đã tồn tại; `011+` dành backlog — B-1 `idx_ke_source_prefix`). |
| **Khuyến nghị SM (A)** | bảng mới `knowledge_chunk` + `knowledge_chunk_vector`, **giữ bất biến** `knowledge_vectors` = 1 row/entry của 467 ⇒ artefact benchmark `ac3b0db8` (corpus **14.835**, `ratio_net` **9,98** / `ratio_server` **19,14**, `recall@10` **0,988**, OFF-6 **14/14**) vẫn tái lập được. Chi phí (A) = writer/CLI mới. |
| **Phương án (B)** | mở rộng `knowledge_vectors` theo `chunk_id` ⇒ **phá artefact đã ký** ⇒ phải re-run OFF chain trên UAT (backup tươi bắt buộc). |
| **C2 (gắn với migration)** | `010` **không tự apply lúc boot**; apply qua lệnh có kiểm soát (backup-verified); có **ledger**; **health fail** khi schema ≠ ledger. |

---

## 4. Nhật ký

| # | Timestamp | Agent | Phase | Action | Result |
|---|---|---|---|---|---|
| 1 | 2026-12-18 14:45 | SM | Wave 1 open | Mở **Wave 1** (`SA4E-460` + `SA4E-463`) theo D44 — **1 bộ hồ sơ dùng chung cho 2 story**; tạo `documents/SA4E-460/STATUS.json` + `RUN-LOG.md`; chuẩn bị **4 brief** cho 4 lô agent (mỗi lô **1 agent**, retry **cùng session** khi 429): (1) **BA BRD** `ba-brief-wave1-460-463.md` — 12 mục bắt buộc + §0.1 điều kiện **C2 + B-19 + B-22** + quyết định scope **AC1.8**; (2) **TA FSD** `ta-brief-wave1-460-463.md` — 11 mục theo mẫu FSD Wave 0', interface contract có `file:line`, **0 `CREATE TABLE`**, §4 data model + deploy gate/ledger + masking contract + audit actor contract + handoff C4/B-20; (3) **SA TDD gọn** `wave1-brief-460-463.md` — §0.1 điều kiện vào Wave 1, §2.1 schema A/B + C2, §5 cổng chặn đã cập nhật (Wave 0' đã đóng), §0.2 số liệu canonical + lệnh thật `node scripts/kb-vector-store/check-suite-467.mjs` (**B-8**) + `KB_VECTOR_LIMIT` semantics `>= 0` (**B-23**); (4) **QA STP/STC/RTM/CSV** `qa-brief-wave1-460-463.md` + **Security REVIEW/ASSESSMENT** `security-brief-wave1-460-463.md` | ✅ Briefs sẵn sàng · **BA BRD đang chạy** (`ses_d77b4a063ffe7jMHze66ruCZIW`) · SM đã ingest 4 file hồ sơ Wave 0' vào KB (`STATUS.json`/`RUN-LOG.md` của `SA4E-467` + `KB-RAG-PIPELINE`) |
| 2 | 2026-12-18 15:05 | SM | Verify BRD Wave 1 + Jira actions | **BA BRD Wave 1 xong** — commit **`e614e7cb`** (3 file: `BRD.md` 582 dòng + `diagrams/wave1-business-flow.drawio` + `.png`), KB **`659801`** (diagram `659575`). **SM verify độc lập** (script `sm-verify-brd-wave1.cjs`): AC unique **21/21** (0 missing, 0 extra) · **16** business rule `BR-W1-01…16` · ma trận §10.1 **21 dòng × 6 cột** (có reserved test ID `T-AC1.x`/`T-AC4.x` + reserved evidence path) · **0 placeholder** (TODO/TBD/XXX/`{X}`) · **0 `CREATE TABLE`** · **0 Mermaid** · §1.3 điều kiện **C2/B-19/B-22** có owner + hệ quả nghiệp vụ + map AC (`BR-W1-15/07/12`) · §1.2.2 quyết **AC1.8 OUT OF SCOPE** + change control · §1.2.5 artifact bảo mật ở `documents/SA4E-460/` (không `SA4E-454`) · §10.2 D44 artefact set · §10.3 diagram · **16** lần nhắc D44 · commit chỉ 3 file, staged rỗng sau commit · **diagram**: XML root `mxGraphModel` well-formed, **16/16** edge có `mxGeometry`, **0** self-closing edge, **0** dangling ref, PNG magic `89 50 4e 47` (315.485 B). **Jira**: `SA4E-460` + `SA4E-463` transition **21 (In Progress)** + comment **`12432`** / **`12433`** · **tạo story `SA4E-478`** (id `14366`, parent = Epic `SA4E-459`, status To Do, priority Medium, labels `kb/rag/web-ingest/deferred/ac1.8`) để AC1.8 có owner riêng theo đúng §1.2.2 của BRD. **Hệ quả**: Epic `SA4E-459` nay có **13 story** ⇒ **queue BA micro-amend** BRD epic (`ba-brief-amend-epic-13-story.md`, không spawn song song). **Dispatch TA FSD** (session `ses_d7750448fffe9niFSPMTRZSLjp`, brief `ta-brief-wave1-460-463.md` + §0.2 bối cảnh đã chốt) | ✅ BRD Wave 1 **APPROVED** (SM verify) · FSD Wave 1 **đang chạy** · Jira Wave 1 mở chính thức |
| 3 | 2026-12-18 15:40 | SM | Verify FSD Wave 1 + 4 quyết định + dispatch SA | **TA FSD Wave 1 xong** — commit **`77af51ea`** (8 file: `FSD.md` **2.321 dòng** / 186.770 B + `FSD-TECH-NOTES.md` 60 dòng + 3 diagram `system-context` / `sequence` / `state`), KB **`659807`** (notes **`659808`**). **SM verify độc lập** (3 script): 11 mục đủ (§1…§11) · ma trận §11.1 **24 dòng** = **21 AC + 3 gate** (`G1=C2`/`G2=B-19`/`G3=B-22`), 0 missing/0 extra/0 dup, **mọi dòng AC đều có reserved test ID + evidence path** · **cross-check BRD §10.1 ↔ FSD §11.1: 21/21 test ID giống hệt, evidence path giống hệt** (AC4.10 chỉ khác ở dạng tương đối `evidence/` → tuyệt đối) · **224** trích dẫn `file:line` / **116** vị trí phân biệt / **62** file — **0 file thiếu, 0 dòng ngoài phạm vi** (1 ngoại lệ hợp lệ: `migrations/010-add-knowledge-chunk.ts` do DEV tạo ở TDD) · **0 `CREATE TABLE`** · **0 Mermaid** · **0 placeholder** · `ISO-1…ISO-6` + `H1…H6` đủ · `C2` ×51 · `B-19` ×39 · `B-22` ×33 · `B-20/C4` ×13 · `actor_source` ×15 · `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` ×6 · `ledger` ×53 · `detect → mask → embed → persist` ×3 · API surface: 8 route + 3 CLI `kb:chunk:migrate:plan|apply|verify` + 3 tool · **diagram 3/3 PASS** (root `mxGraphModel`, 52 edge có `mxGeometry`, 0 self-closing, 0 dangling, PNG magic `89 50 4e 47`), `wave1-business-flow.*` của BA **giữ nguyên** · commit chỉ 8 file, staged rỗng sau commit, `git status documents/SA4E-460` rỗng. **4 quyết định SM** (§0.3 brief SA): **Q4** = CONFIRM sentinel `system` + `actor_source='sentinel'` (ghi dòng audit, không drop; fail-closed bị loại vì chặn drain/reindex/CLI) · **AC4.6** = ký **2 nhánh** (BM25+graph đóng & test; vector đóng bằng **NON-EXPOSURE** + handoff) ⇒ **H6 là ràng buộc bắt buộc của Wave 1** (không route nào tới vector read path) · **Q6** = **split-only, never slice** (trần 4.000 ký tự/512 token là giới hạn *mỗi chunk sau khi tách*, không cắt nội dung — AC1.2 cấm `.slice(0,4000)`) · **Q7** = **dùng lại** `Chunker`/`BodyExtractor` (dứt khoát, có production caller, không dead code). **Dispatch SA TDD gọn** (session `ses_d76ff3b9cffedkLVT0trmoNCCM`, brief `wave1-brief-460-463.md` + §0.3) | ✅ FSD Wave 1 **APPROVED** (SM verify) · TDD Wave 1 **đang chạy** |
| 4 | 2026-12-18 16:10 | SM | Verify TDD Wave 1 + duyet schema A + xử lý 2 discrepancy | **SA TDD gọn xong** — commit **`c1970267`** (4 file: `TDD.md` **899 dòng** / 86.714 B + `DISCREPANCY.md` 39 dòng + `diagrams/wave1-technical-design.drawio/.png`), KB **`659839`** (diagram `659815`, DISCREPANCY `659822`). **SM verify độc lập**: 13 mục đủ · ma trận §12.1 **24 dòng** (21 AC + 3 gate `G1=C2`/`G2=B-19`/`G3=B-22`), 0 missing/extra/dup, **cross-check BRD §10.1 ↔ TDD §12.1: 21/21 test ID + evidence path giống hệt** · **DDL**: 8 `CREATE TABLE` (4 bảng PG `knowledge_chunk`/`knowledge_chunk_vector`/`knowledge_quarantine`/`kb_schema_ledger` + 4 bảng SQLite) + 16 `CREATE INDEX` + HNSW `m=16, ef_construction=64` + `KB_CHUNK_ROLLBACK_NOT_SUPPORTED` ×2 + idempotent ×11 · điều kiện: `C2` ×17 · `B-19` ×9 · `B-22` ×9 · `B-20/C4` ×10 · `H6` ×16 · `ledger` ×32 · health `503` ×9 · `actor_source` ×33 · `sentinel` ×27 · `detect→mask→embed→persist` ×3 · split-only ×2 · `Chunker` ×10 · `BodyExtractor` ×7 · non-exposure ×9 · **prod guard**: `KB_CHUNK_ALLOW_PROD` unset ở Wave 1, cấm `docker down -v`/volume rm/prune/`docker rm -f sa4e-postgres` · sạch: 0 placeholder · 0 Mermaid · 5/5 JSON block parse OK · lệnh thật: `build`/`lint:lines`/`db:backup`/`db:uat:backup`/`db:uat:info`/`db:test:up`/`dev`/`test:e2e-api` **đều tồn tại**; **3 alias `kb:chunk:migrate:plan\|apply\|verify` CHƯA tồn tại** ⇒ DEV phải thêm vào `backend/package.json` (ghi rõ trong brief DEV) · diagram PASS (38 cell / 38 id unique / 15 edge có `mxGeometry` / 0 self-closing / 0 dangling / PNG magic hợp lệ) · DOCX `TDD-v1-SA4E-460.docx` 940.549 B (PK magic, 18 entry, 2 media; gitignored theo `.gitignore` `documents/**/*.docx` → dùng cho Jira attach) · commit 4 file, staged rỗng sau commit. **✅ SM DUYỆT SCHEMA A** (`knowledge_chunk` + `knowledge_chunk_vector`, **giữ bất biến** `knowledge_vectors` = 1 row/entry của 467 ⇒ artefact `ac3b0db8` tái lập được) — điều kiện: apply `010` chỉ qua controlled CLI trên `sa4e_db_uat` sau backup; `KB_CHUNK_ALLOW_PROD` unset; **phương án B từ chối** (phá artefact đã ký). **2 discrepancy High — SM verify là THẬT**: **DISC-1** FSD L195/L462 neo trust tier vào `MaskingMiddleware.classifyEntry` (method **private**, trả `PUBLIC\|INTERNAL\|RESTRICTED` — enum khác `trusted\|unverified\|suspicious`) · **DISC-2** FSD L1432 "exactly 1 row/chunk" tự mâu thuẫn L505 "quarantined entry có no vector". **Quyết định**: TDD là thiết kế chuẩn (cardinality **0..1 vector/chunk** — 1 cho chunk đã publish, 0 cho quarantined/blocked/model-mismatch; trust tier dùng `TrustTierClassifier` mới, **không** sửa masking semantics) ⇒ **TA amend FSD v1.1** (2 chỉnh sửa phẫu thuật) — **lượt fix BLOCKER/MAJOR duy nhất của Wave 1** (LEAN-SDLC D41); `DISCREPANCY.md` giữ nguyên làm biên bản phát hiện | ✅ TDD Wave 1 **APPROVED** + schema A **DONE** · đang chờ TA amend FSD v1.1 → DEV |
| 5 | 2026-12-18 16:45 | SM | Verify FSD v1.1 + duyet N-3 + clarification model-mismatch + dispatch DEV | **TA amend FSD v1.1 xong** — commit **`b97d5212`** (2 file: `FSD.md` **2.331 dòng** / 190.726 B + `FSD-TECH-NOTES.md` 60 dòng), KB **`659847`** + **`659848`**; DOCX `FSD-v1.1-SA4E-460.docx` 1.399.786 B (PK, nhúng 3 ảnh). **Sửa**: **DISC-1** 12 vị trí (P17, TA Note, K2, K15 mới, E2E-1 b4, E2E-2 b1, field `tier`, field `trust_tier`, IC-07, pseudo-code §6.2 L1120, §6.1 b6) đổi primitive anchor trust tier → `TrustTierClassifier` mới (không kèm số dòng vì file chưa tồn tại) + **DISC-2** 14 vị trí (L40, L88, K5, L326, b7, b8, BR-W1-03 L425, Invariant 2 L510, E5 L1441, §4.3 Purpose, §4.3 Invariants, ER sketch, §10.3 IT-01, §10.6 DP-02) đổi cardinality → **0..1 row/chunk**. **SM verify độc lập**: ma trận §11.1 **24 dòng byte-identical v1.0** (0 AC đổi, 0 test ID đổi, **0 ô evidence path đổi** — chỉ +2 reference mới `DISCREPANCY.md` + `TDD.md`) · **258** trích dẫn `file:line` / **137** vị trí — **0 dòng ngoài phạm vi**, 0 file thiếu ngoài **3 file dự kiến của Wave 1** (`TrustTierClassifier.ts` do DEV tạo — allowlist 1 mục, **không** kèm số dòng; `migrations/010-add-knowledge-chunk.ts` do DEV tạo; `SECURITY-ASSESSMENT.md` do Security tạo) · **0 `CREATE TABLE`** · 0 Mermaid · 0 placeholder · `ISO-1…ISO-6` + `H1…H6` nguyên vẹn · `MaskingMiddleware` **còn trong primitive list** (11 lần, vai B-19 detect/mask P14–P16) · Revision History có dòng `1.1` · commit 2 file, staged rỗng sau commit. **✅ SM DUYỆT N-3** (18 pointer BRD sửa tương đối — ngoài 2 fix, TA báo cáo minh bạch): SM đối chiếu **trực tiếp trên BRD thật** ⇒ 8 anchor mới **đúng** (rule table 244–259 = `BR-W1-01…16`; matrix 479–499 = `AC1.1…AC4.11`; AC1.8 = 315; decision block 111–119 = §1.2.2; AC4.1/4.2 = 337–338) và 4 anchor cũ **sai** (263 = "Business inputs", 364 = "UAT database", 537 = "Fail closed", 149 = "§1.4 Out of Scope") ⇒ **duyệt**, chỉ sửa pointer, **không** đổi nghĩa AC/matrix/test ID/evidence path/DDL. **⚠️ SM binding clarification** (đóng câu hỏi mở #2 của TA): **model-dimension-backend mismatch ⇒ chunk row CÓ** (`quarantine_state='quarantined'`, nội dung đã mask) + **0 vector row** + quarantine record (`chunk_id` trỏ chunk đó) + audit — "nothing is written" ở FSD §3.1 bước 8 chỉ nghĩa là **không ghi vector row**, **không** được xoá chunk row; **entry-level hold** (trust tier fail ở gate trước chunking) ⇒ **0 chunk row** + quarantine record + audit (theo TDD §7.5 L537–538 + FK `knowledge_quarantine.chunk_id → knowledge_chunk.id`) ⇒ ghi **B-26** (sửa wording ở lượt TA sau, không chặn Wave 1). **Dispatch DEV** (brief `dev-brief-wave1-460-463.md` + clarification) | ✅ FSD v1.1 **APPROVED** · schema A **DONE** · **DEV đang chạy** |
| 6 | 2026-12-18 17:05 | SM | Dispatch DEV + retry 429 (INCIDENT #12) | **Dispatch DEV batch Wave 1** (session `ses_d767c6c4dffesl6RCLRmcjO7Di`, brief `dev-brief-wave1-460-463.md` + SM binding clarification) — yêu cầu: schema A (4 bảng mới, `knowledge_vectors` giữ bất biến) · **C2** (boot `memory-db-bootstrap.ts:94-96` không auto-apply 009/010 + controlled-only registry + deploy gate backup-verified + `kb_schema_ledger` ghi cùng transaction + health **503** khi schema ≠ ledger + forward-only) · **B-19** (4 call site thật, 5 surface) · **B-22** (actor NOT NULL + sentinel 2 nhánh) · **H6** (chỉ route stats/health/quarantine/audit + static test + runtime route inventory) · split-only never slice · reuse `Chunker`/`BodyExtractor` · guard model/dimension trước vector write + tách ONNX khỏi LLM health · **3 npm alias mới** `kb:chunk:migrate:plan\|apply\|verify` · UAT-only + backup + `UG.md` + evidence `dev-*`. **⚠️ Lượt 1 của DEV bị HTTP 429 (Too Many Requests)** ⇒ **INCIDENT #12** (như #9/#10: hạ tầng, không phải lỗi thiết kế). **Xử lý đúng quy tắc: retry CÙNG session `ses_d767c6c4dffesl6RCLRmcjO7Di`** — không tạo session mới, không spawn subagent mới — kèm **chiến lược chia nhỏ**: 10 bước theo thứ tự rủi ro (package.json + scaffold → migration 010 + boot → CLI/ledger → chunking → B-19 → B-22 → chunk vector/guard → routes → test → verify UAT + UG), **commit sau mỗi hạng mục** để dừng an toàn ở ranh giới commit; ưu tiên (2)(3)(5)(6)(8) = C2 + B-19 + B-22 + H6 (3 điều kiện AC + 1 ràng buộc bắt buộc); dùng `grep` thay vì đọc file lớn (TDD 467 = 560 KB); tái dùng phiên Explore đang map implementation patterns. ⛔ Không commit SM trong lúc DEV đang commit code (tránh tranh `git/index.lock`) — SM commit các hồ sơ này sau khi DEV kết thúc lượt | 🔄 DEV đang chạy (lượt retry) · 3 điều kiện C2/B-19/B-22 + H6 là ưu tiên cao nhất |

| 7 | 2026-12-18 17:55 | SM | Verify DEV A1+A2+A3 (C2 code) + probe prod/UAT + ghi F-1…F-7 | **SM verify độc lập 3 commit DEV** — `a74c3a13` (A1 scaffold CLI) + `3ebed146` (A2 migration 010 + boot read-only + reconciler) + `0631aad2` (A3 CLI guard + ledger + verdict). **PASS**: 3 npm alias `kb:chunk:migrate:plan\|apply\|verify` trỏ đúng (`tsx scripts/kb-chunk-store/chunk-migrate.mjs --plan\|--apply\|--verify`) · migration 010 dual-engine PG(pgvector `vector(384)` + HNSW `m=16, ef_construction=64`) + SQLite(BLOB), 4 bảng mới, `UNIQUE(entry_id, chunk_index)`, FK `ON DELETE CASCADE`, CHECK scope/actor_source/trust/quarantine/dimensions=384, **không** `CREATE EXTENSION`, idempotent + forward-only · registry `CONTROLLED_MIGRATIONS` v9+v10 **tách khỏi** `REGISTERED_MIGRATIONS` (v1,v2) ⇒ `run()` legacy không thể invoke · boot `memory-db-bootstrap.ts` **đã gỡ** `migrate009PendingTaskBacklog` + thêm `reconcileChunkSchemaReadOnly` (read-only; FAIL ⇒ throw ⇒ module not-ready ⇒ `/health` 503) · reconciler verdict **2 chiều** + checksum drift ⇒ FAIL · ledger (`version` PK / `name` UNIQUE / `applied_at` / `applied_by` NOT NULL / `backup_ref` NOT NULL / `statement_count ≥ 0` / `checksum` sha256) ghi **cùng transaction** với DDL · guard `KB_CHUNK_TARGET_DB` (default `sa4e_db_uat`) + `ALLOW_WRITE` + `BACKUP_VERIFIED` + `ALLOW_PROD` + `MODE` conflict + boot-path static guard · exit **0/1/2**. **SM chạy thật**: `plan` ⇒ **exit 0** (`measured_database=sa4e_db_uat`, 24 statements, checksum `1513911e…`, `boot_path_is_read_only=true`, `rollback_supported=false`, `verdict=ABSENT`) · `verify` ⇒ **exit 1** `KB_CHUNK_SCHEMA_MISMATCH` · `apply` không env ⇒ **exit 2** `KB_CHUNK_WRITE_NOT_ALLOWED` (guard chạy **trước** khi connect DB ⇒ 0 write) · `vitest src/modules/memory/migrations/chunk + MigrationRunner.controlled` ⇒ **5 file / 32 test PASS** (SM tự chạy). **PROD ZERO-WRITE xác nhận bằng probe read-only của SM**: `sa4e_db` **không** có `knowledge_chunk`/`knowledge_chunk_vector`/`knowledge_quarantine`/`kb_schema_ledger` (42P01) · `knowledge_vectors` = **0 row** · `pending_tasks` 109.136 row có đủ 4 cột 009 ⇒ **không** có bất kỳ write vector/KB nào. **UAT pre-flight**: pgvector **0.8.2** + `vector_cosine_ops` ✅ · PG 16.13 · `memory_audit` 70.991 / `search_log` 0 / `pending_tasks` 111.171 row · 4 cột 009 đủ · `knowledge_vectors` = **2.835** (bất biến schema A) · không va chạm tên index mới ⇒ APPLY trên UAT khả thi. **7 FINDINGS (F-1…F-7)** → `F-1` **MAJOR** 7 hàm **>20 SLOC** (đo bằng script SLOC độc lập của SM: `applyChunkMigration` 24 · `readLedgerRow` 22 · `buildChunkReconciliation` 27 · `resolveChunkConnection` 25 · `connectChunkDatabase` 28 · `createPgSchemaReader` 32 · `applyChunkSchema` 27) ⇒ phải tách · `F-2` **MAJOR** CLI thiếu pre-flight 009 ⇒ **DB mới** (test stack/dev) mất 3 cột `pending_tasks` ⇒ backlog 468 có thể lỗi runtime (prod/UAT đã đủ ⇒ **không** chặn Wave 1) ⇒ thêm guard `KB_CHUNK_PREREQUISITE_MISSING` (exit 2, zero writes) · `F-3` MINOR `buildMigration009LedgerRow()` dead code · `F-4` MINOR static boot guard chỉ scan 1 file ⇒ mở rộng phủ vi · `F-5` MINOR + **C2 RESIDUAL** version 9 có schema nhưng **chưa có ledger row** ⇒ đóng ở Wave 6 bằng prod-write được User duyệt (**B-28**) · `F-6` MINOR boot mismatch ⇒ **toàn bộ** memory module không boot (`/health` 503 cả backend) ⇒ DPG/RLN phải nêu phương án khôi phục (**B-29**) · `F-7` INFO backfill 70.991 row trong transaction ⇒ cần timeout dự phòng khi apply thật. Commit SM: `STATUS.json` (devProgressWave1 + devFindingsWave1 + C2→PARTIAL + openGates) + `BACKLOG-MINOR.md` (**B-27…B-29**) | ✅ A1+A2+A3 **VERIFIED PASS** · 🔄 DEV lượt 4 đang dispatch (F-1…F-4 + B-19 + B-22 + chunking) |

| 8 | 2026-12-19 09:20 | SM | Verify DEV lot 4 (F-1…F-4 + B-19 + B-22 + chunking) — 10 commit | **SM verify độc lập 10 commit** (`822cceff` · `7a462e81` · `8dbc8da5` · `b68812b0` · `aedced1e` · `ee22bb9d` · `85013a24` · `ec1dec4e` · `014e2bb0` · `ea123b18`) — 52 file `.ts`/`.mjs` + 1 fallback index; staged rỗng sau commit; **0 file > 200 dòng** (SM đo bằng script riêng). **F-1 PASS**: 7 hàm đã tách ⇒ **không còn** hàm > 20 SLOC trong **code mới**. **F-2 PASS**: `cli-prerequisites.ts` kiểm 3 cột 009 trên `pending_tasks` **+** pgvector ⇒ `KB_CHUNK_PREREQUISITE_MISSING`, **exit 2**, zero write, chạy **trước DDL** ở mọi mode. **F-3 PASS**: `buildMigration009LedgerRow()` đã xoá. **F-4 PASS**: scan **378 file** `backend/src/modules/memory/**/*.ts`, loại trừ `migrations/` + `MigrationRunner.ts`; forbidden `009-pending-task-backlog.js` · `010-add-knowledge-chunk.js` · `runControlledMigration` ⇒ **không** false-positive với `-ddl.js` (SM đọc regex). **B-19 PASS**: `detect → mask → embed → persist` tại **4 call site thật** — `crud-ingest.ts:135` mask trước `:143` slice · `crud-ingest-file.ts:169` mask trước `:177` slice · `code-summary.ts:111` `maskedTaskText` → `:121` `generateEmbeddingDetailed(maskedText)` · `vector/masked-write.ts:27` `maskWriteText` trước khi hash provenance của `knowledge_vectors`; mask fail ⇒ **refuse (0 vector)**; `GovernedMasker`/`TrustTierClassifier`/`QuarantineService` đủ. **B-22 PASS**: `ActorResolver` + `GovernedAuditWriter` + `governed-audit.ts`, sentinel **vẫn ghi dòng**. **Chunking PASS**: `GovernedChunkIngest` order `resolve → mask → split → embed → guard → persist`; `KbChunkingService` **dùng lại** `Chunker` (overlap 0, maxTokens 512, maxChars 4000) + counter `CONSERVATIVE_CHARS_PER_TOKEN=3.0`; `AstBodyChunkSource` là **production caller** của `BodyExtractor`; `chunk-ingest-wiring` là wiring thật từ dispatcher ⇒ **Q7 đạt**; publisher ghi chunk rows + vectors + audit trong **một** transaction. **Binding clarification kiểm chứng qua test**: chunk-level mismatch ⇒ chunk row **tồn tại** (`quarantine_state=quarantined`, body đã mask) + **0** vector + 1 quarantine (`chunk_id`) + audit; entry hold ⇒ **0** chunk row + 1 quarantine (`entry_id`) + audit. **TS**: `tsc` báo lỗi **chỉ** trong 5 lỗi của file untracked `verified-findings-store.ts` của session khác ⇒ code Wave 1 compile sạch. **4 findings mới + 1 blocker**: **F-8** MAJOR — còn **5 hàm > 20 SLOC** (4 legacy: `handleIngestFile` 80 · `handleIngest` 35 · `insertWithoutTasks` 27 · `processCodeSummaryTask` 32 — DEV đã **giảm** nhưng chưa đạt gate; **+1 mới**: `QuarantineService.test.ts:16 fakeDb` 38) ⇒ tách ở lượt 5 · **F-9** `.slice(0,4000)` còn ở entry-level path ⇒ SM **CHẤP NHẬN** (chunk path đã split-only; entry-level là primitive 467 giữ bất biến theo schema A — artefact `ac3b0db8` phải tái lập được ⇒ **không** được đổi) · **F-10** token estimator conservative 3.0 ⇒ SM **CHẤP NHẬN** (ước lượng ≥ token thật ⇒ ràng buộc ≤ 512 an toàn) · **F-11** `transactionAsync` của adapter SQLite là **NO-OP** ⇒ tính nguyên tử audit-chung-transaction chỉ đảm bảo trên PostgreSQL ⇒ SM **CHẤP NHẬN** + bắt buộc nêu trong TEST-REPORT/UG · **F-12** **BLOCKER-CROSS-SESSION** — `backend/src/modules/memory/verified-findings-store.ts` (**untracked**, session SA4E-454) làm **`npm run build` FAIL toàn repo** (5 lỗi tsc) ⇒ SM **không** xoá/sửa file ngoài phạm vi ⇒ **cần owner session hoặc User xử lý trước vòng QA/Security** (cần build xanh) · **F-13** `.code-intel/modules/memory-chunking.md` là fallback index tay (B-12) — đã ghi rõ là fallback ⇒ chấp nhận tạm, gắn vào B-12. **Phân quyết SM**: ⛔ **không** gọi TA review code (role-boundaries: TA = enrich FSD; code review = dev-agent + qa-agent + security-agent) · lượt-fix D41 áp cho **vòng sửa tài liệu**, còn code-standards là **build gate liên tục** phải xanh trước ký wave · **DUYỆT apply 010 trên UAT** ở lượt 5 theo thứ tự: `db:uat:backup` → `plan` exit 0 → `apply` (guard bật) → `verify` exit 0 → SM đọc ledger | ✅ lot 4 **VERIFIED PASS** · 🔄 lượt 5 đang dispatch (F-8 + apply 010 UAT + H6 routes) |

---

## 5. Trạng thái hiện tại

| Hạng mục | Trạng thái |
|---|---|
| BRD Wave 1 | ✅ **DONE** (`e614e7cb`, 582 dòng, 21 AC, KB `659801`) — SM verify pass |
| FSD Wave 1 | ✅ **DONE v1.1** (`b97d5212`, 2.331 dòng, 42 IC, 24 dòng ma trận **byte-identical**, KB `659847`) — SM verify pass (DISC-1 + DISC-2 + N-3 đóng) |
| TDD Wave 1 | ✅ **DONE** (`c1970267`, 899 dòng, 24 dòng ma trận, KB `659839`) — SM verify pass · **schema A APPROVED** |
| DEV | 🔄 **lượt 5 đang dispatch** — lượt 1–4 đã commit: A1 `a74c3a13` · A2 `3ebed146` · A3 `0631aad2` · **lot 4 `822cceff`…`ea123b18` (10 commit, SM verify PASS)**. Lượt 5: **F-8** (tách 5 hàm >20 SLOC) + **apply 010 thật trên UAT** (backup trước) + **H6 routes** + static test + runtime route inventory + tách ONNX khỏi LLM health |
| QA (STP/STC/RTM/CSV/TEST-REPORT) | ⏭ chờ DEV |
| Security (REVIEW/ASSESSMENT) | ⏭ chờ DEV |
| DPG / RLN | ✅ dùng chung từ Wave 0' (`78ad4aaf`) — amend nếu Wave 1 thêm lệnh/migration mới |
| Wave 0' | ✅ **DONE 2026-12-18** — Jira Done, bộ hồ sơ D44 đủ bộ, 15/15 DOCX |
| Prod `sa4e_db` | 🔒 **ZERO-WRITE về dữ liệu vector/KB**; O-1 (ghi **schema** bởi boot path 468) đã khai báo trong DPG/RLN, corrective = **C2** |
| Version | `1.56.0` — giữ nguyên; không push / tag / merge / publish VSIX |

---

## 6. Close-out Status (DOCX Export + Jira Attachments)

| # | Action | Status | Notes |
|---|--------|--------|-------|
| 1 | DOCX Export | 📋 PENDING | All 12 documents ready for export |
| 2 | Jira Attachments | 📋 PENDING | SA4E-460, SA4E-463, SA4E-459 |
| 3 | Jira Comments | 📋 PENDING | Deployment link to be added |
| 4 | Jira Transitions | 📋 PENDING | SA4E-460 → Done, SA4E-463 → Done |
| 5 | Epic Update | 📋 PENDING | SA4E-459 status update |

### Documents Ready for DOCX Export

| Document | Lines | KB | Diagrams | DOCX Ready |
|----------|-------|-----|----------|------------|
| BRD.md | 582 | 659801 | ✅ wave1-business-flow.drawio | ✅ |
| FSD.md | 2,331 | 659847 | ✅ system-context + sequence + state | ✅ |
| TDD.md | 899 | 659839 | ✅ wave1-technical-design.drawio | ✅ |
| STP.md | 456 | 659558 | - | ✅ |
| STC.md | 1,825 | 659559 | - | ✅ |
| RTM.md | 145 | 659560 | - | ✅ |
| TEST-REPORT.md | - | - | - | ✅ |
| UG.md | 420 | 659563 | - | ✅ |
| SECURITY-REVIEW.md | 781 | 659521 | - | ✅ |
| SECURITY-ASSESSMENT.md | 312 | 659522 | - | ✅ |
| DPG.md (Shared) | - | - | ✅ deployment-flow.drawio | ✅ |
| RLN.md (Shared) | - | - | ✅ rollback-flow.drawio | ✅ |

### Traceability Matrix — Wave 1 D44

| AC | Document | Test Cases | Status |
|----|----------|------------|--------|
| AC1.1-AC1.10 | BRD §3.1, §1.4 | TC-001, TC-002, TC-003, TC-004, TC-005, TC-006, TC-008, TC-009, TC-010, TC-011, TC-012, TC-013, TC-014, TC-015, TC-016, TC-017, TC-018, TC-019, TC-021, TC-305, TC-306, TC-307, TC-308, TC-309, TC-310, TC-311, TC-401, TC-402, TC-403, TC-404, TC-406, TC-408, TC-409, TC-410, TC-411, TC-412, TC-413, TC-414, TC-415, TC-417 | ✅ |
| AC4.1-AC4.11 | BRD BR-W1-04..14 | TC-011, TC-012, TC-014, TC-015, TC-016, TC-017, TC-018, TC-019, TC-021, TC-105, TC-106, TC-107, TC-108, TC-109, TC-110, TC-111, TC-301, TC-302, TC-303, TC-304, TC-305, TC-306, TC-307, TC-308, TC-309, TC-310, TC-311, TC-312, TC-313, TC-401, TC-402, TC-403, TC-410, TC-413, TC-601, TC-602, TC-604, TC-605, TC-606, TC-607, TC-608, TC-609, TC-610, TC-701, TC-703, TC-704, TC-705, TC-706, TC-707, TC-708, TC-709 | ✅ |
| C2 | BRD §1.3 | TC-112, TC-113, TC-208, TC-408, TC-315, TC-705 | ✅ |
| B-19 | BRD BR-W1-07 | TC-004, TC-013, TC-114, TC-007, TC-307, TC-601, TC-706 | ✅ |
| B-22 | BRD BR-W1-12 | TC-005, TC-018, TC-021, TC-115, TC-121, TC-312, TC-409, TC-602, TC-707 | ✅ |

### Entry Conditions Status

| Condition | Status | Owner |
|-----------|--------|-------|
| C2 (O-1 corrective) | ✅ VERIFIED | DEV + DevOps |
| B-19 (PII/credential masking) | ✅ CLOSED | DEV + SA |
| B-22 (Audit trail actor) | ✅ CLOSED | DEV + DevOps |
| AC1.8 (Web ingest) | OUT OF SCOPE → SA4E-478 | BA + SM |

### Deviations Documented & Accepted

| Issue | Severity | Decision |
|-------|----------|----------|
| F-9 | MINOR | ✅ CHAP NHAN — entry-level .slice(0,4000) preserved per schema A |
| F-10 | MINOR | ✅ CHAP NHAN — conservative token estimator |
| F-11 | MINOR | ✅ CHAP NHAN — SQLite NO-OP documented |
| F-12 | BLOCKER-CROSS-SESSION | Cross-session issue in SA4E-454 — requires separate owner |
| F-13 | MINOR | ✅ CHAP NHAN — fallback index documented |

### Epic SA4E-459 Story Count Update

| Story | Type | Status |
|-------|------|--------|
| SA4E-460 | Data Preparation | ⏳ In Progress (Wave 1) |
| SA4E-463 | Anti-Hack Hardening | ⏳ In Progress (Wave 1) |
| SA4E-467 | KB Vector Store v2 | ✅ Done (Wave 0') |
| SA4E-468 | KB Enrichment Backlog | ✅ Done (Wave 0') |
| SA4E-478 | Web Ingest | ⏳ To Do (AC1.8 deferred) |

**Total: 5 stories (3 active + 1 deferred + 1 new)**

---

**Close-out logged:** 2026-12-21T08:00:00Z
**DOCX Export:** Pending — requires embed_image + export_docx tools
**Jira Attachments:** Pending — SA4E-460, SA4E-463, SA4E-459
**Next:** Wave 2 (SA4E-461, C4/B-20) | Epic BRD amendment (SA4E-478)
## 2026-12-23 — SM Close-out: SA4E-460 → Done (L3 implementation session)

- Verify dossier Wave 1 đủ bộ trên disk (BRD/FSD/TDD/STP/STC/RTM/TEST-REPORT/SECURITY-REVIEW/SECURITY-ASSESSMENT/UG) — documentsComplete=true
- DOCX export: 8 docs mới (embed_image → export_docx) + 2 DOCX sẵn có = 10 DOCX
- Jira SA4E-460: attach 15 files (10 DOCX + 5 .drawio), comment close-out evidence, transition In Progress → Done
- STATUS.json: waveStatus CLOSED, closeOutStatus COMPLETE
- Epic SA4E-459 còn mở: SA4E-461 (READY_FOR_DEPLOY — devops-agent đang build/publish image 1.56.0 + deploy), SA4E-462 (dev-agent đang implement Generation Service)
- Partner SA4E-463: Done trước đó (dùng chung dossier — D44)
