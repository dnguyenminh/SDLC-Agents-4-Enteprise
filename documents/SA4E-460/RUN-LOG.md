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

---

## 5. Trạng thái hiện tại

| Hạng mục | Trạng thái |
|---|---|
| BRD Wave 1 | ✅ **DONE** (`e614e7cb`, 582 dòng, 21 AC, KB `659801`) — SM verify pass |
| FSD Wave 1 | ✅ **DONE** (`77af51ea`, 2.321 dòng, 42 IC, 24 dòng ma trận, KB `659807`) — đang **amend v1.1** (2 fix DISC-1/DISC-2, cùng session TA) |
| TDD Wave 1 | ✅ **DONE** (`c1970267`, 899 dòng, 24 dòng ma trận, KB `659839`) — SM verify pass · **schema A APPROVED** |
| DEV | ⏭ chờ TDD — **bắt buộc kèm C2 + B-19 + B-22** |
| QA (STP/STC/RTM/CSV/TEST-REPORT) | ⏭ chờ DEV |
| Security (REVIEW/ASSESSMENT) | ⏭ chờ DEV |
| DPG / RLN | ✅ dùng chung từ Wave 0' (`78ad4aaf`) — amend nếu Wave 1 thêm lệnh/migration mới |
| Wave 0' | ✅ **DONE 2026-12-18** — Jira Done, bộ hồ sơ D44 đủ bộ, 15/15 DOCX |
| Prod `sa4e_db` | 🔒 **ZERO-WRITE về dữ liệu vector/KB**; O-1 (ghi **schema** bởi boot path 468) đã khai báo trong DPG/RLN, corrective = **C2** |
| Version | `1.56.0` — giữ nguyên; không push / tag / merge / publish VSIX |
