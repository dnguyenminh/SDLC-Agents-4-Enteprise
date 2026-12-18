# RUN-LOG — Wave 1 (`SA4E-460` + `SA4E-463`)

> Biên bản điều phối (SM) của Wave 1 trong Epic `SA4E-459` (KB RAG Pipeline).
> **D44 (User, 2026-12-18): đơn vị hồ sơ = 1 WAVE** ⇒ Wave 1 dùng **1 bộ hồ sơ dùng chung** cho `SA4E-460` + `SA4E-463` (không tạo 2 bộ riêng).
> Ràng buộc: version `1.56.0` giữ nguyên · prod `sa4e_db` **ZERO-WRITE về dữ liệu vector/KB** tới khi User duyệt Deploy cuối · mọi migrate/test/verify chạy trên `sa4e_db_uat` · commit **pathspec tường minh** (`git commit -m "…" -- <paths>`) · **1 agent/lô** (retry **cùng session** khi 429).

---

## 1. Wave map

| Wave | Story | Nội dung | Trạng thái |
|---|---|---|---|
| 0' | `SA4E-467` + `SA4E-468` | KB Vector Store v2 (pgvector + HNSW) + KB Enrichment Backlog Drain | ✅ **DONE 2026-12-18** — Jira **Done** (transition 41), 14 DOCX attach mỗi issue, bộ hồ sơ D44 đủ bộ |
| **1** | **`SA4E-460` + `SA4E-463`** | **Chunking + vector theo chunk · Anti-Hack Hardening (GATE)** | 🔄 **ĐANG CHẠY** |
| 2 | `SA4E-461` | Vector read path + scope predicate (**C4 / B-20**) | ⏭ chưa mở |
| 3 | `SA4E-469` + `SA4E-470` + `SA4E-471` | Query expansion · Hybrid retrieval · Semantic cache | ⏭ chưa mở |
| 4 | `SA4E-462` | Generation / prompt / answer / citation | ⏭ chưa mở |
| 5 | `SA4E-472` + `SA4E-473` + `SA4E-474` | Advanced chunking · Multi-modal · Incremental update | ⏭ chưa mở |
| 6 | — | Full verification + bảng Go-Live để **User duyệt Deploy Prod `1.56.0`** | ⏭ chưa mở |

---

## 2. Điều kiện vào Wave 1 (gate — chưa đóng)

| ID | Nội dung | Owner | Trạng thái |
|---|---|---|---|
| **C2** | **O-1 corrective** — đưa migration `009`/`010` ra khỏi **boot path** (`memory-db-bootstrap.ts:94-96` → `runVersionedMigrations()` lúc boot) + ghi **schema ledger** + **fail health check** khi schema ≠ ledger. **KHÔNG** rollback schema. | DEV + DevOps | ⏳ OPEN (bắt buộc trong DEV batch Wave 1) |
| **B-19** | **Mask PII/credential TRƯỚC khi embedding** (`AC1.7` + `AC4.3`) — `PiiDetector`/`CredentialDetector` đã có sẵn nhưng **chưa wire** vào payload embed/enrich. | SA + DEV | ⏳ OPEN (bắt buộc trong DEV batch Wave 1) |
| **B-22** | **Audit trail có actor** (`AC4.8`) — `agent_name` hiện NULL 100 %, `search_log` rỗng. | DEV + DevOps | ⏳ OPEN (bắt buộc trong DEV batch Wave 1) |
| **AC1.8** | Web ingest — AC đã hoãn từ Wave 0' ⇒ **BRD Wave 1 phải quyết định scope** (không để treo im lặng). | BA | ⏳ DECISION_PENDING |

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

---

## 5. Trạng thái hiện tại

| Hạng mục | Trạng thái |
|---|---|
| BRD Wave 1 | ✅ **DONE** (`e614e7cb`, 582 dòng, 21 AC, KB `659801`) — SM verify pass |
| FSD Wave 1 | 🔄 **đang chạy** (TA, session `ses_d7750448fffe9niFSPMTRZSLjp`) |
| TDD Wave 1 | ⏭ chờ FSD (SA) — 1 TDD gọn cho 2 story |
| DEV | ⏭ chờ TDD — **bắt buộc kèm C2 + B-19 + B-22** |
| QA (STP/STC/RTM/CSV/TEST-REPORT) | ⏭ chờ DEV |
| Security (REVIEW/ASSESSMENT) | ⏭ chờ DEV |
| DPG / RLN | ✅ dùng chung từ Wave 0' (`78ad4aaf`) — amend nếu Wave 1 thêm lệnh/migration mới |
| Wave 0' | ✅ **DONE 2026-12-18** — Jira Done, bộ hồ sơ D44 đủ bộ, 15/15 DOCX |
| Prod `sa4e_db` | 🔒 **ZERO-WRITE về dữ liệu vector/KB**; O-1 (ghi **schema** bởi boot path 468) đã khai báo trong DPG/RLN, corrective = **C2** |
| Version | `1.56.0` — giữ nguyên; không push / tag / merge / publish VSIX |
