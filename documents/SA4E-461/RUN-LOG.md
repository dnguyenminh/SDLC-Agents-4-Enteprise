# RUN-LOG — Wave 2 (`SA4E-461`)

> Biên bản điều phối (SM) của Wave 2 trong Epic `SA4E-459` (KB RAG Pipeline).
> **D44 (User, 2026-12-18): đơn vị hồ sơ = 1 WAVE** ⇒ Wave 2 dùng bộ hồ sơ tại `documents/SA4E-461/`.
> Ràng buộc: version `1.56.0` giữ nguyên · prod `sa4e_db` ZERO-WRITE vector/KB · migrate/test/verify trên `sa4e_db_uat` · commit pathspec tường minh · 1 agent/lô (retry cùng session khi 429).

---

## 1. Wave map (đã hiệu chỉnh 2026-12-19)

| Wave | Story | Nội dung | Trạng thái |
|---|---|---|---|
| 0' | `SA4E-467` + `SA4E-468` | KB Vector Store v2 + Enrichment Drain | ✅ DONE |
| 1 | `SA4E-460` + `SA4E-463` | Chunking + vector theo chunk · Anti-Hack Hardening | ✅ DEV verified; DOCX + Jira close-out còn lại |
| **2** | **`SA4E-461`** | **KB Semantic Search: Hybrid Retrieval (BM25+vector+graph RRF) + Context Packaging + Tenant Isolation 3 legs + Tool-Description Sync** *(entry hiệu chỉnh sau incident MISATTRIBUTION-W2-01 — entry cũ "Vector read path + scope predicate" là một phần của AC2.6)* | 🔄 ĐANG CHẠY |
| 3 | `SA4E-469/470/471` | Query understanding + Doc-Graph | ⏭ chưa mở |
| 4 | `SA4E-462` | Generation + Citations | ⏭ chưa mở |
| 5 | `SA4E-472/473/474` | Multimodal + ops | ⏭ chưa mở |
| 6 | — | Full verification + Go-Live User duyệt | ⏭ |

---

## 2. Sự cố CRITICAL — MISATTRIBUTION-W2-01 (2026-12-19)

- **Phát hiện**: SM giải footnote AC1.8 (BA hỏi xác nhận verbatim Jira) bằng MCP `jira_get_issue` SA4E-461 (id 14349, 0 comments) → Jira THẬT có scope **semantic search + hybrid RRF + context packaging**, AC **AC2.1–AC2.11**. BRD v1.0–v1.2 dùng 15 AC (AC1.1–AC1.15) "predicate project_id/scope" **gán nguồn giả** "Jira §Acceptance Criteria" — AC1.x KHÔNG tồn tại trong Jira.
- **Nguyên nhân gốc**: (1) SM map C4/B-20 → SA4E-461 trong wave map mà không đọc ticket thật; (2) SM brief BA định sẵn cấu trúc 15 AC; (3) BA gán nguồn sai; (4) FSD/TDD/SECURITY kế thừa nền sai. **Trách nhiệm SM là nguyên nhân gốc chính.**
- **Quyết định User (phương án A)**: rebuild BRD từ Jira thật; predicate design fold thành sub-design AC2.6/AC2.3/AC2.8/AC2.9; C5/B-21 carry; AC1.8/web-ingest loại khỏi scope (theo dõi tại SA4E-478).
- **Hậu quả xử lý**: xem `STATUS.json.incidentLog[0].remediation`.

---

## 3. Biên bản sự kiện

| # | Thời điểm | Agent | Sự kiện |
|---|---|---|---|
| 1 | 2026-12-19 | SM | Mở Wave 2: dispatch BA/FSD/TDD/Security trên nền hiểu sai scope (AC1.x) — các artefact này nay đã stale/remediated |
| 2 | 2026-12-19 | SM | Audit template: BRD 70% conform (thiếu Process Map diagram, §1 lệch), FSD 55% (Data Model/Security sai vị trí, thiếu Integration/Error/Testing) → dispatch BA amend v1.1 + TA restructure v1.1 |
| 3 | 2026-12-19 | SM | Diagram: phát hiện FSD §4 nhúng XML drawio inline + BRD §10.3 inventory stale (1 embed vs 2 khai báo vs 4 thực tế) → export 3 PNG thật qua MCP `drawio_export_png`, sửa BRD §10.3 (v1.2: `3fbc29f1` + anchor sync `c5cbd478`) |
| 4 | 2026-12-19 | User | Báo `system-context.drawio` (Wave 1) đường đè nhau → lot fix #1 surgical 14 edge (`4d7fe42f`) → User báo VẪN重叠 → lot fix #2 re-layout (corridor 120px, row2 reorder, 21 waypoints) → **SM verify geometry script: 19 va chạm box + 10 chồng edge** → lot fix #3 đang chạy (9 edge rerouted theo toạ độ tuyệt đối, verify loop = 0) |
| 5 | 2026-12-19 | SM + User | **MISATTRIBUTION-W2-01** (mục 2) → User chốt phương án A |
| 6 | 2026-12-19 | BA | **BRD v2.0 rebuild** (`d37a791b`, 686 dòng) — 11 AC verbatim + mapping register §11.3 + honesty notes. **SM machine-audit PASS**: script so khớp 11/11 AC exact-match vs jira verbatim; 30 AC1.x occurrences đều trong audit context; 0 false claim sống; template đủ section |
| 7 | 2026-12-19 | TA | **FSD v1.1 restructure** (`53fe863c`, 913→1143 dòng) — Data Model→§4 (+ERD 401KB PNG), Security→§7, thêm §5/§9/§10, dedupe traceability, §11.5 Change Log. SM verify: commit sạch 3 file, structure đúng mapping. **Gap phát hiện**: 92 refs AC1.x / 0 refs AC2.x — scope cũ |
| 8 | 2026-12-19 | TA | **FSD v2.0 scope expansion ĐANG CHẠY** — hybrid RRF ICT (IC-41+), 3-leg isolation (S-11..S-13), packaging/degrade pseudocode, §A remap AC2.x, 2 diagram mới (hybrid-rrf-fusion-flow, context-packaging-flow), BRD anchor resync |
| 9 | 2026-12-19 | Security | **PHÁT HIỆN**: `SECURITY-REVIEW.md` + `SECURITY-ASSESSMENT.md` (SA4E-461) **UNTRACKED — chưa commit** (agent claim đã commit nhưng `git status` = ??). Nội dung theo scope cũ → cần redo sau khi FSD v2.0/TDD mới chốt. Chưa commit để tránh commit tài liệu scope sai |
| 10 | 2026-12-19 | SM | Tạo STATUS.json + RUN-LOG.md Wave 2 (file này) — ghi incident, quyết định User, trạng thái deliverables, conditions C4/C5/B-20/B-21 |

---

## 4. Hàng đợi việc SM (theo thứ tự phụ thuộc)

1. Verify diagram fix #3 (chạy lại `verify-geometry.py` độc lập — không tin self-report) → commit kết quả
2. Verify FSD v2.0 expansion (script so khớp 11 AC AC2.x verbatim + đếm ICT rows + 2 diagram PNG magic + BRD anchor scan)
3. Dispatch **SA rewrite TDD** theo FSD v2.0 (scope hybrid: query-embed guard, 3 legs, RRF, filters, packaging, degrade, tool-fix; giữ migration 020/021 + predicate DDL làm AC2.6 sub-design)
4. Dispatch **Security redo** SECURITY-REVIEW/ASSESSMENT theo scope mới (kèm commit 2 file — xử lý luôn trạng thái untracked)
5. Dispatch **QA** (STP/STC/RTM/TEST-REPORT + 5 CSV theo 11 AC2.x) + **DevOps** (DPG/RLN Wave 2) sau TDD
6. DOCX export + Jira close-out khi dossier đủ D44
7. Bridge: Wave 1 close-out (DOCX + Jira transition) — chờ User duyệt

## 5. By chứng SM đã dùng (tái lập được)

- `C:/Users/ASUS/AppData/Local/Temp/opencode/jira-SA4E-461-verbatim.md` — Jira SA4E-461 nguyên văn (fetch MCP 2026-12-19)
- `C:/Users/ASUS/AppData/Local/Temp/opencode/audit-brd-v2.py` — script audit BRD v2.0 (verbatim match + AC1.x scan + structure check)
- `C:/Users/ASUS/AppData/Local/Temp/opencode/verify-geometry.py` — script verify geometry diagram (edge-vs-box + corridor overlap)
- `C:/Users/ASUS/AppData/Local/Temp/opencode/inspect-diagram.py` — script inspect cấu trúc drawio

---

## 6. Tiến độ 2026-12-19 (diagram redesign + FSD v2.0 verify + TDD dispatch)

- **Wave 1 `system-context.drawio` REDESIGN** — User báo 12 lần "vẫn chồng/đè object". Chẩn đoán: edge-on-box đã 0 (oracle) nhưng **14 crossings + density** (20-edge/3-lane) = "lộn xộn". Redesign **layout thẳng hàng** (actors căn đúng trên stage đích, storage căn đúng dưới stage nguồn → vertical-dominant) → crossings 14→~0. Verify 2 lớp: pixel-diff oracle **0 edge-on-box** (dynamic bbox) + ASCII (vertical song song). Commit `e3ee28d4` (SHA `A5792B59`, 211812 B). User chấp nhận "tạm ổn". **Lưu ý**: đã gộp bỏ SM/Operator actors + PostgreSQL/SQLite boxes + C2-standalone (fold vào Ledger) để đạt crossings≈0 — SM offer re-add nếu User cần.
- **FSD v2.0 SM verify PASS** (`779d9fde`): 11/11 AC2.x verbatim exact-match, ICT 55 (IC-01..IC-55), TC 19, S-1..S-13, 0 CJK, 2 diagram mới (hybrid-rrf-fusion-flow 305917B + context-packaging-flow 182269B) XML valid + PNG magic OK.
- **TDD v2.0 dispatch**: SA agent đang rewrite TDD.md (84KB scope cũ predicate → hybrid RRF theo BRD/FSD v2.0). Critical path — unblock Security/QA/DevOps.
- **SECURITY untracked + scope cũ**: SECURITY-REVIEW.md + SECURITY-ASSESSMENT.md (SA4E-461) vẫn UNTRACKED, nội dung scope cũ → sẽ redo sau khi TDD chốt.
- **SM verify-tooling bugs (tự phát hiện + sửa)**: (1) `verify-geometry.py` xpath `.//mxCell[@id=...]` không đọc waypoint → 19 false-positive; (2) `diff-overlap.py` hardcode bbox cũ (1120) → false overlap trên diagram cao 840. **Bài học**: verify script PHẢI dynamic bbox + self-test trên known-clean trước khi tin.

---

## 7. Tiến độ 2026-12-19 (cont.): Security C7 + QA planning + Direction A + TDD v2.1

- **TDD v2.0 DONE** (`f99ce872`, 638 dòng) — 11/11 AC2.x traceability, migration 020 (PG+SQLite, forward-only, ledger, guards, prod zero-write), ~40 anchor code thật. SM verify.
- **FSD v2.0→v2.1 amend** (`f3072bbd`) — TA sửa 8 DISCREPANCY: DISC-H1 (knowledge_entries ĐÃ có `project_id` — `schema/tables.ts:10`; migration 020 chỉ thêm vào `knowledge_chunk_vector`); DISC-H2 (`KB_CHUNK_*` ở `migrations/chunk/cli-error-codes.ts`, KHÔNG phải `vector/`); **DISC-M4 (JWT claims thật = `sub`/`wid`/`pid` + header `X-Project-Id` — KHÔNG phải `project_id/scope/role`)**; DISC-M2 (không có admin role → BR-W2-15 NOT implement). SM verify DISC-M4 sửa thật (X-Project-Id ×35, claims sub/wid/pid). Lưu ý: alarm đầu của SM (`X-Project-Id`:0) là FALSE POSITIVE do bug PowerShell `.Matches.Count` thiếu `-AllMatches`.
- **Security redo DONE** (`b31406f6`) — 7 findings (0 BLOCKER / **2 MAJOR** / 3 MINOR / 2 LOW). **SM TỰ VERIFY 2 MAJOR = THẬT** (đọc code): SEC-461-01 (`kb-graph-handlers.ts:16` tin `args.project_id` caller-control, không bind auth context → **cross-tenant graph read LIVE** 135.125 nodes/7 projects) + SEC-461-02 (`OrchestrationModule.ts:176-181` propagateScope **inner-wins** + `tools.ts:120` stripReservedKeys chỉ top-level → scope injection cross-tenant mem_search/mem_get/mem_crud). Verdict **CONDITIONAL PASS C1–C8**. **C7 MỚI**: fix SEC-461-01/02/03 TRƯỚC hybrid surface (blocking AC2.6/C4). **AC2.6 = PARTIAL** (vector ✅/BM25 ✅/graph ❌/tool-surface ❌). C4 OPEN. C8 mới (verify prod auth posture).
- **QA planning DONE** (`bad83c10`) — STP (463) + STC (1905, **83 TC**, coverage 11/11 AC2.x) + RTM (209, 122/122 req) + 5 CSV. **TEST-REPORT DEFERRED** (Wave 2 DEV chưa implement — KHÔNG simulate). SM verify: commit sạch 8 file, STC đủ 11 AC2.x.
- **SM DECISIONS**: (1) **Direction A** — Wave 2 ABSORB security fixes (C7), KHÔNG tách remediation (ship Wave 2 vớiholes cross-tenant còn nguyên mà tuyên bố AC2.6 isolation = dishonest + rủi ro). (2) **Recall threshold APPROVE** (giải阻塞 AC2.11): recall@10 ≥ 0.80 · recall@5 ≥ 0.60 · delta vs FTS-only ≥ +0.40 · ≤4 misses.
- **SA TDD v2.1 dispatch** — C7 fix design (bind kb_graph_query project_id vào auth context; propagateScope outer-wins / deep stripReservedKeys; graph-fallback filter; AC2.6 scope 3 legs + tool surface; C7 gate; tool-surface test requirements).
- **STATUS.json** (`bf7dc739`) — 16 deliverables, conditions C4/C5/C7/C8/B-20/B-21, smDecisions (recallThreshold/directionA/testReportDeferred).

---

## 8. Tiến độ 2026-12-19 (cont.2): TDD v2.1 landed + SM verify PASS + finding mới SEC-W2-NEW-01 + dispatch 3 agent

- **TDD v2.1 DONE** (`c603aa4d`, +316/−29, commit sạch 1 file) — SA amend theo C7:
  - **§5.6.1 FIX-461-01** (SEC-461-01 MAJOR): handler chỉ đọc trusted stamp `__projectId`, KHÔNG đọc `args.project_id` làm nguồn scope; mismatch → reject `ISOLATION_VIOLATION` + audit; thiếu context → `PROJECT_CONTEXT_REQUIRED` fail-closed; REMOVE `project_id` khỏi inputSchema; `searchNodes` projectId → required. Edge filtering post-fetch (graph_edges không có project_id — `schema-ddl.ts:165-172`).
  - **§5.6.2 FIX-461-02** (SEC-461-02 MAJOR): chọn **BOTH** (a)+(b) + mở rộng reserved list — (1) thêm `_projectContext` vào `RESERVED_SCOPE_KEYS`; (2) `stripReservedKeys` → deep recursive (WeakSet cycle guard, depth cap 12) + log `SCOPE_INJECTION_STRIPPED`; (3) `propagateScope` → outer-wins. Lý do không chọn 1 trong 2: có bảng phân tích trong §5.6.2.
  - **§5.6.3 FIX-461-03** (SEC-461-03 MINOR): `executeGraphFallback(query, limit, projectId)` required + helper mới `getNodesByEntryIds(db, entryIds, projectId, limit)` thay global scan. Sửa đồng thời security + **correctness bug** (code hiện tại fetch first-N global rồi filter → sai trên 135k nodes).
  - **§5.6.4 Direction A sequencing**: Lot 1 = security fixes TRƯỚC (tests PASS + Security re-verify), Lot 2 = hybrid search SAU.
  - **§6.7.1 C7 gate** + **§6.7.2 C8** (prod auth posture, owner DevOps+SA, không block Lot 1). **§7.6**: 7 tool-surface vectors TS-1..TS-7 + regression suite 6 test files.
- **SM verify TDD v2.1 — PASS** (không tin self-report, re-grep code thật): commit 1 file ✓; `kb-graph-handlers.ts:16` = `args.project_id || args.__projectId` ✓; `OrchestrationModule.ts:172` propagateScope ✓; `tools.ts:120` stripReservedKeys ✓; `graph-fallback.ts:90` không projectId + `:143-147` global-scan-then-filter ✓; `graph-queries.ts:9-12/29-31` projectId optional ✓.
- **🚨 SEC-W2-NEW-01 (SA phát hiện, SM verify code = TRUE)**: top-level `_projectContext` forgery trên direct path = cross-tenant KB read cùng class SEC-461-02. Root cause verified: `RESERVED_SCOPE_KEYS` (`tools-scope.ts:13`) = `['__projectId','__userId','__workspaceRoot']` — THIẾU `_projectContext`; `withScopeContext` (`ToolHandlerDecorators.ts:47-49`) PREFERRED `args._projectContext`. Nghiêm trọng: CẢ 2 options fix trong SECURITY-REVIEW §5.2 đều không đóng key này. TDD v2.1 FIX-461-02 đã thiết kế đóng + vector TS-5. → Security-agent dispatch confirm + amend docs v2.1.
- **SM quyết định SEC-461-04 (RBAC call-path)**: theo SA — KHÔNG bắt buộc trong lot C7 (isolation predicates sau fix vẫn bound data; SEC-04 chỉ widen reachable tool set cho authenticated tenants). Ghi nhận decision point §9; nếu Security/User yêu cầu → addition riêng.
- **Dispatch 3 agent song song** (file không chồng lấn): Security (confirm SEC-W2-NEW-01, SECURITY-*.md v2.1) · QA (STC + TS-1..TS-7, STP §10.3 ghi recall threshold 0.80/0.60/+0.40/≤4) · DevOps (DPG.md + RLN.md Wave 2).
- **Song song ngoài Wave 2**: dev-agent SA4E-454 hoàn tất (`b9205a22`, chỉ 2 file, 51/51 vitest, VSIX byte-exact) — User chuyển ownership SA4E-454 sang AI khác (có thể reuse kết quả); SM dừng điều phối ticket này từ 2026-12-19. Lưu ý cho AI kia: Canonical Gate `SIZE=-1` là pre-existing harness bug (cwd `extension/` → path evidence sai), size gate đã scan thủ công 0 violations.

---

## 9. Tiến độ 2026-12-19 (cont.3): Security v2.1 CONFIRMED SEC-461-08 + loophole /mcp + dispatch SA v2.2

- **Security v2.1 DONE** (`11561ac2`, 2 file, 162+/37−) — SM verify PASS (tự đọc code từng anchor):
  - **SEC-461-08 = SEC-W2-NEW-01 CONFIRMED MAJOR (~CVSS 8.1)**. Chain 6 anchors SM verify: `tools-scope.ts:13` (thiếu `_projectContext`) → `tools.ts:120` (shallow strip) → `ToolRouter.ts:58` (args verbatim) → `MemoryModule.ts:154-167` (mọi mem_* wrap withScopeContext) → `ToolHandlerDecorators.ts:47-49` (preferred) → `search.ts:24` (gate chỉ cần projectId, userId:'' không mitigates).
  - **Impact rộng hơn read-only** (Security phát hiện thêm, SM verify `dispatcher.ts:73/77`): cùng forgery reach `mem_ingest` (KB poisoning) + `mem_crud` (xóa cross-tenant) → **bắt buộc trong C7, không defer được**.
  - **Vector mới cùng root cause**: `/mcp` streamable-HTTP THIẾU `X-Project-Id` → `mcp-endpoint.ts:20-21` projectContext=undefined → `mcpServer.ts:86` raw-args branch (không strip, không stamp). SM verify TRUE.
  - **Diff scan toàn diện**: `SCOPE_KEYS` (OrchestrationModule.ts:160, 4 keys) − `RESERVED_SCOPE_KEYS` (tools-scope.ts:13, 3 keys) = **đúng 1 key `_projectContext`** → không có forgery key khác bị bỏ sót. Latent gap (inert): 3 route `/api/v1/memory/*` (kb-api.ts:45/59/73) không strip `__projectId`/`__userId` từ body → hardening recommendation.
  - **Review TDD §5.6**: FIX-461-01 ✅ đóng đủ · FIX-461-03 ✅ đóng đủ · depth-cap 12 ✅ đủ (residual inert — không consumer đọc nested) · **FIX-461-02 ⚠️ loophole: `mcpServer.ts` CallTool không bao giờ gọi stripReservedKeys** → bắt buộc thêm edge-strip thứ 2 trước C7 satisfied + vector TS-5b.
  - **SEC-461-04 (RBAC call-path) DEFERRED confirmed** với điều kiện D1–D3 (REVIEW §5.4): D1 backlog owner (SM mirror), D2 revisit khi có high-privilege tool qua call path, D3 compensating controls (SEC-12 + C7 + B-22).
  - **Q6 mới** (ASSESSMENT §5.2): `/mcp` header-trust design — SA trả lời trong TDD v2.2; không blocker Lot 1.
  - §7 REVIEW correction trung thực: claim v2.0 "direct path correctly scoped" SAI. Methodology: static analysis, không chạy exploit.
- **SM dispatch SA agent (fresh session)** — TDD v2.1 → v2.2 minimal amendment: (4) edge-strip tại `mcpServer.ts:79` trước nhánh projectContext; §6.1 point 2 claim sửa ("2 edges"); §7.6 + TS-5b + TS-7 wording ("scope keys at any depth do not influence a scope decision"); S8 lot + mcpServer.ts; Q6 answer; SEC-461-04 D1–D3 sync §9.
- **SM quyết định**: (1) D1 backlog — ghi STATUS, Jira ticket cho SEC-461-04 chờ User orient (gom chung Wave 1 close-out); (2) TS-5b sẽ đưa vào STC bằng QA follow-up SAU khi TDD v2.2 land (tránh race với QA đang chạy trên TDD v2.1).

---

## 10. Tiến độ 2026-12-19 (cont.4): DevOps DPG/RLN + QA STC/STP/RTM v2.1 — cả hai SM verify PASS

- **DevOps DONE** (`50a1750c`, DPG 635 + RLN 166, chỉ 2 file) — SM verify PASS:
  - DPG: migration 020 runbook forward-only (guards exit codes verify từ `cli-error-codes.ts`) · §3.1 C8 posture procedure 5 bước · §3.3 **3 Go-Live blockers** (User duyệt prod-write / B-28 closure / C8 result) · §4.4 B-28 2 options chờ User · §4.5 B-29 recovery · §4.6 F-7 backfill **trong transaction** theo TDD §4.2 (fail LOUD, 300s guard, post-check `COUNT WHERE project_id IS NULL = 0`) · §5 Direction A/C7 lot sequencing + §5.3 H6 non-exposure · §8 rollback forward-fix only.
  - **SM verify**: line counts 635/166 khớp (lưu ý: `Measure-Object -Line` bỏ dòng trống → 485/119 là false alarm của SM verify script, KHÔNG phải của DevOps) · `db:rollback` = 0 matches trong package.json ✓ · compose thật = `backend/docker-compose.yml` service `sdlc-agent-4-enterprise`:48721 ✓.
  - **Discrepancy trung thực DevOps ghi**: Wave 1 DPG dùng container name `sa4e-backend` + image registry KHÔNG khớp repo → DevOps không copy-paste, dùng tên compose thật + đánh dấu [UNVERIFIED] cho registry/docker shapes, chờ Ops confirm trước prod.
- **QA DONE** (`08908e4d`, STC/STP/RTM 3 file) — SM verify PASS:
  - STC: **+7 tool-surface TC = E2E-API-06…12** (TS-1…TS-7; numbering theo bản chất E2E-API "tool surface với JWT thật" — QA quyết định, hợp lý) + **TC-805 Lot 1 Regression Gate** (6 suite có thật: kb-graph 5 files, graph-fallback, Orchestration.dynamic.it, tools-execute-scope, mcpServer.calltool.it, ToolHandlerDecorators) → **tổng 84 TC**. AC2.6 = 3 legs + TOOL SURFACE + C7 gate.
  - STP §10.3: recall threshold GHI CHÍNH THỨC (0.80/0.60/+0.40/≤4) — "PENDING SM/QA AGREEMENT" bỏ, sync 10 chỗ; A16 closed; risk R15 mới.
  - RTM §8bis: C7 traceability 5 rows (finding → TC mapping).
  - **Correction quan trọng**: số "83 TC" SM ghi trong STATUS/brief là SAI — QA đếm thực tế tại `bad83c10` = **76 TC** (66+3+5+2) và làm theo số thực → nay 84. STATUS đã sửa. **Bài học**: số liệu trong summary phải được recount từ tài liệu trước khi brief agent khác.
  - QA minh bạch: không tạo CSV mới (chỉ sửa 3 file theo brief) — payloads embed trong TC, fixtures tenant A/B tái dùng `isolation-fixtures.csv`; `tool-surface-vectors.csv` formalize khi Lot 1 DEV landing.
- **Còn chờ**: SA TDD v2.2 (đang chạy) → SM verify → QA follow-up NHỎ (note SEC-461-08 đã CONFIRMED `11561ac2` + thêm TS-5b + TS-7 wording) → **DEV Lot 1**.

---

## 11. Tiến độ 2026-12-19 (cont.5): TDD v2.2 APPROVED — dossier Wave 2 ĐỦ — mở DEV Lot 1 (Direction A)

- **SA TDD v2.2 DONE** (`99402e50`, 1 file, 66+/18−, 1195 dòng) — SM verify PASS:
  - §5.6.2 **point 4 MỚI**: edge strip thứ 2 tại `mcpServer.ts` CallTool — `stripReservedKeys` (deep) TRƯỚC nhánh `projectContext` tại `:79`. Hành vi 2 nhánh: có header → trusted overwrite an toàn như cũ; thiếu header → raw args đã strip → `_projectContext`/`__projectId`/`__userId` injection loại → fail-closed. SA verify `mcpServer.ts:35,64-100` (logger/name trong closure, chưa có import stripReservedKeys — signature mở rộng `logger?`/`toolName?` tương thích).
  - §6.1 point 2: claim "Mọi entry path" → **"2 entry edges"** (tools.ts:120 + mcpServer.ts) — trung thực với residual loophole v2.1.
  - §7.6: **TS-5b** (/mcp no-header + `_projectContext` top-level/nested → strip trước stamp ⇒ scope rỗng ⇒ fail-closed, 0 cross-tenant read/write) + **TS-7 wording** "scope keys at any depth do not influence a scope decision" (depth-cap-12 residual inert).
  - §5.6.5 **Q6 answer**: posture `/mcp` hiện tin `X-Project-Id` (kế thừa SA4E-85); sau point 4, header-only trust không còn đủ để forgery (vấn đề thu hẹp tenant *selection*); **C8 = compensating control chính**; full header↔grant binding = future hardening (SM quyết); **Q6 KHÔNG blocker Lot 1**.
  - §9: SEC-461-04 disposition v2.2 — deferral CONFIRMED by Security + D1–D3.
  - SA disclose micro-edits nhất quán ngoài mission (§6.7.1 C7 gate + SEC-461-08/TS-5b; §7.6 notes; Execution Log) — hợp lý, không đổi scope lot.
- **🎯 MILESTONE: DOSSIER TÀI LIỆU WAVE 2 ĐỦ** — BRD v2.0 + FSD v2.1 + TDD v2.2 + SECURITY-REVIEW/ASSESSMENT v2.1 + STP/STC/RTM v2.1 + DPG/RLN + STATUS/RUN-LOG. Tất cả SM verify độc lập.
- **DECISION (SM, theo Direction A đã duyệt + L3)**: mở **DEV Lot 1** — security fixes FIX-461-01/02/03 (gồm point 4 mcpServer.ts) + unit/integration tests + regression suite 6 files xanh. Ràng buộc brief: F-12 pre-existing (scoped tsc/vitest, không touch verified-findings-store.ts), prod ZERO-WRITE, Lot 1 không cần migration 020, size gate 200/20, pathspec commits. **Song song QA follow-up** (STC/RTM: SEC-461-08 CONFIRMED note + TC cho TS-5b + TS-7 wording) — file sets disjoint với DEV.
- **Kế hoạch còn lại**: SM verify Lot 1 (re-run oracle trên committed state) → Security re-verify (C7 gate evidence) → DEV Lot 2 (hybrid search + migration 020 UAT-only) → QA execution + TEST-REPORT → DevOps deploy (3 Go-Live blockers chờ User).

---

## 12. 2026-12-20: DEV Lot 1 SM verify PASS + 🚨 SM phát hiện vector mới pre-existing → Security dispatch (C7 re-verify + Part B)

- **DEV Lot 1 DONE** — 3 commits sạch: `467fff2f` (FIX-461-02, 8 files, +359/−11) · `0988cd47` (FIX-461-01+03耦合 — guard fail-closed searchNodes + thread projectId fallback phải landing cùng nhau, tách sẽ vỡ Pega fallback; 14 files, +461/−135) · `201635ca` (TS-5 REST test, 1 file). 7 test files mới / 37 tests.
- **SM verify PASS (không tin self-report)**:
  - **Oracle re-run độc lập**: 17 files / **122 tests PASS 0 fail** (6 regression suite + 7 test mới) + 5 files / **29 tests PASS** (adjacent: tools-sec12, tools-auth.sec12, mcpServer.listtools, ToolRouter, ToolValidator).
  - Anchors spot-check: `tools-scope.ts:20` RESERVED_SCOPE_KEYS + `_projectContext` ✓ · MAX_STRIP_DEPTH=12 + WeakSet cycle guard ✓ · `mcpServer.ts:79` stripReservedKeys **TRƯỚC** nhánh projectContext ✓ · `checkGraphScope` chỉ đọc `__projectId` + ISOLATION_VIOLATION/PROJECT_CONTEXT_REQUIRED ✓ · propagateScope outer-wins ✓ · `kb_graph_query` inputSchema (defs L12-20) đã REMOVE `project_id` ✓ · graph-queries.ts đúng 200/200 ✓.
  - **F-12 CLOSED**: `verified-findings-store.ts` đã được session chủ sở hữu commit (`676b622c`), tracked+clean, repo-wide tsc exit 0 — blocker chính thức hết hiệu lực cho Wave 2.
- **🚨 SM phát hiện ĐỘC LẬP khi verify (đọc defs L33 + handlers L60-169 + KBGraphModule.ts)** — 4-5 vector **PRE-EXISTING** chưa nằm trong 8 findings:
  1. `kb_graph_add_node` (handlers L67-80): L72 tin `args.project_id` → L75 `svc.addNode(..., projectId)` = **cross-tenant WRITE** (graph poisoning); schema VẪN expose `project_id` (defs L33). Cùng class SEC-461-01 nhưng write side — SECURITY review v2.0/v2.1 bỏ sót (chỉ cover read path).
  2. `kb_graph_add_edge` (L82-97): không project validation — link entry_id cross-tenant tự do (FIX-461-01 chỉ filter edges lúc READ).
  3. `kb_graph_community` + `kb_graph_pagerank` (L99-128): không scope filter — **global reads** trên 135.125 nodes/7 projects → info disclosure cấu trúc graph tenant khác.
  4. **Admin handlers NO-GATE**: `KBGraphModule.ts:50-55` register `registerAdminHandlers` (merge L131-140 / cross_sync L142-154 / remove_cross L156-168) vào **CÙNG tool map** với query handlers, không gating; defs expose `project_ids`/`source_project_id`/`target_project_id` (L85-100); không tồn tại admin check (DISC-M2) → mọi authenticated caller gọi được cross-project merge/sync/delete.
  5. **SEC-461-04 D2 CÓ THỂ trigger**: disposition D1–D3 ghi "revisit ngay khi có tool high-privilege/mutation qua call path" — vector #1/#4 chính là mutation tools.
- **SM DECISION**: dispatch Security agent **một lượt kép** — Part A: C7 re-verify Lot 1 (verdict + 4 deviations: runtime-guard-thAY-compile-time-required do facade 223 dòng vượt gate; file mới graph-scope-queries.ts; audit = structured warn chưa governed row; description sync scope-only) · Part B: đánh giá vectors mới (severity, D2 trigger, **C7 widening trước hybrid exposure vs lot/ticket riêng**). Security docs → v2.2. Lot 2 giữ nguyên gate.
- **Bài học quy trình**: verify độc lập của SM (đọc defs kỹ từng dòng thay vì chỉ grep pattern) bắt được lớp vuln mà 2 vòng security review trước bỏ sót → củng cố rule "SM không tin self-report + đọc code thật".

---

## 13. 2026-12-20 (cont.): Security v2.2 — Lot 1 C7 PASS + 5 findings mới + D2 TRIGGERED + C7 two-stage → SA formalize Lot 1.5

- **Security v2.2 DONE** (`d2843e3b`, 2 file, +318/−63) — SM verify PASS (commit sạch; spot-check anchors: `analytics.ts:9/129` global SELECT không WHERE ✓; `kb_graph_stats` có thật defs L118 ✓; `CoreTools.ts` KHÔNG có kb_graph_* nào ✓ → unlisted-nhưng-callable; comment CoreTools "model can never call it" = aspirational, SAI với call path — ghi nhận).
- **Part A — C7 verdict Lot 1: 🟢 PASS**. Security đọc code committed (không dựa self-report), 12 nhóm anchor ✓, tests non-vacuous. **SEC-461-01/02/03/08 → FIXED-VERIFIED**. 4 deviations DEV: (1) runtime-guard searchNodes CHẤP NHẬN + condition Lot 2 harden compile-time; (2) `graph-scope-queries.ts` CHẤP NHẬN; (3) audit warn-level CHẤP NHẬN + condition Lot 2 wire governed row (SM mirror backlog pattern D1); (4) description scope-only CHẤP NHẬN.
- **Part B — 5 findings mới (SM đã verify từng vector trước dispatch)**:
  - **SEC-461-09 MAJOR≈7.8** — add_node cross-tenant WRITE + **entry_id collision oracle** (nodes.ts:118-121 trả node sẵn có) + auto-plant edges + class `project_id=''`.
  - **SEC-461-10 MINOR≈5.4** — add_edge raw INSERT (index.ts:111-116); read-filter chặn leak trực tiếp NHƯNG fabrication-within-victim-project sống sót (cả 2 endpoint cùng project nạn nhân) + poison global analytics.
  - **SEC-461-11 MINOR≈5.3** — community/pagerank global loads; **kb_graph_stats fold-in** (cùng root cause, Security phát hiện thêm — SM không flag nhưng đúng phải sửa cùng loạt).
  - **SEC-461-12 MAJOR≈8.1** — admin family NO-GATE; **reachability VERIFIED trên 3 call paths** (`/mcp/tools/call`, `/mcp` CallTool, `/api/tools/execute`); READ-dump không LIMIT + CROSS_TENANT write + delete; không role claim (DISC-M2 re-verify).
  - **SEC-461-13 MINOR≈4.8** — `/api/tools/execute` shallow stampScope (kb-api.ts:180-194); nested injection sống sót khi ctx.projectId rỗng; **static-trace, chưa runtime-verify** (cần vector runtime ở Lot 1.5).
- **D2 TRIGGERED** — premise deferral SEC-461-04 ("RBAC gap chỉ mở rộng tool set within own tenant") SAI với family này (honest admission Security, ghi §5.4). SEC-461-04 **partially unfrozen**: deferral chỉ standing conditional trên Lot 1.5 land + D1 mở; slip qua exposure → unfreeze hoàn toàn. Severity 04 giữ MINOR (trọng tải ở 09/12).
- **C7 TWO-STAGE + sequencing**: **Lot 1.5 (5 fixes kb-graph WRITE/ADMIN family) BẮT BUỘC trước Lot 2 + trước hybrid exposure** — không tách ticket rời (tránh failure-mode "C7 closed nhưng graph leg còn lỗi"). Lý do: precedent 08 write-capable "not deferrable"; fix surface gọn cùng module, harness sẵn, không migration; Lot 2 GraphLeg đi đúng family này; phục hồi envelope cho 04. **AC2.6 = PARTIAL thêm lớp** (layer 1 read FIXED-VERIFIED; layer 2 write/admin OPEN). **C4 OPEN**. Verdict CONDITIONAL PASS không đổi (risk MEDIUM — không BLOCKER, 2 MAJOR mới pre-existing + contained 1 module).
- **SM dispatch SA — TDD v2.3**: formalize Lot 1.5 (fix design 09…13 + **Q7 decision remove-vs-permission-gate admin family** — ràng buộc: không có role mechanism tồn tại → gate phải fail-closed default kiểu env-flag pattern hoặc remove; QA vectors TS-8… + regression 9 tools; carry-over conditions Lot 1 deviations cho Lot 2; §9 traceability layer 2). Security lưu ý: Lot 1.5 là recommendation — SA phải formalize trước khi DEV bắt đầu.
- **SM verify độc lập tiếp tục có giá trị**: CoreTools.ts comment mâu thuẫn thực tế call-path (unlisted ≠ uncalled) — chính reachability này nâng SEC-461-12 lên MAJOR; nếu chỉ đọc security review mà không đọc code, layer admin này ẩn vô hạn.

---

## 14. 2026-12-20 (cont.2): TDD v2.3 APPROVED (Q7=REMOVE) + 4 SM decisions + mở DEV Lot 1.5

- **SA TDD v2.3 DONE** (`c2c030af`, 1 file, 333+/22−, 1195→1506 dòng) — SM verify PASS:
  - **§5.7 Lot 1.5 design**: FIX-461-04 (add_node: checkGraphScope + REMOVE project_id schema + **collision 2 lớp** handler pre-check + service post-INSERT ownership verify chống ON CONFLICT swallow — `entry_id` PK toàn cục SM verify `admin/db/schema-ddl.ts`; `ENTRY_ID_CONFLICT` single generic code ⇒ không oracle) · FIX-461-05 (add_edge: validate cả 2 endpoint TRƯỚC INSERT; `ENDPOINT_NOT_FOUND` **single code** — deviation có chủ đích, tách codes = existence oracle) · FIX-461-06 (scope-first: `loadEdgesWithinProject` subquery both-endpoints dual-engine; analytics projectId REQUIRED + xóa `loadAllEdges`; stats scoped + xóa `getGraphStats` global; top_n clamp) · FIX-461-07 (Q7 REMOVE 3 admin tools defs+handlers −88 dòng net; service methods giữ; stats scoped + description sync; retarget/remove crosssync/merge tests) · FIX-461-08 (kb-api `/execute`: stripReservedKeys TRƯỚC stampScope — đủ 3 transports) · **§5.7.6 audit wiring** (GRAPH_WRITE/GRAPH_SCOPE_VIOLATION union + GovernedAuditWriter via KBGraphModule.db + ActorResolver __userId + writeInTransaction IC-11 B-32 PG-only + retrofit kb_graph_query mismatch **đóng deviation-3 ngay** + parameterize checkGraphScope toolName hardcode L28).
  - **§7.7**: TS-8…TS-13 + regression mở rộng (6 suite Lot 1 + 7 suites hiện có; expected-fail surface: handlers.test/GraphService.test/crosssync-merge.test — không phải defect).
  - SM spot-check anchors thêm: `tools.ts:136` TOOL_NOT_FOUND ✓ · `mcpServer.ts:70` Unknown tool ✓ · `server/routes/admin/kb-graph.ts` + `kb-graph-spatial.ts` CÓ THẬT (restoration path) ✓ · `__sqliteGraphService` referenced admin routes ✓ · `allowedProjectsFromClaims` jwt-auth.ts:193-200 ✓ · `kb-cache-client.ts:86-90` gửi `project_id: projectKey` THẬT ✓.
- **SM DECISIONS 2026-12-20** (4): (1) **Q7=REMOVE APPROVE** — rationale SA sound (không consumer thật; RBAC-on-tool-path = territory SEC-461-04 đã defer; env-flag gate là authentication pattern không phải authorization; REMOVE = fail-closed by construction). (2) **ENDPOINT_NOT_FOUND single-code APPROVE** (anti-oracle; Security confirm at re-verify). (3) **kb-cache-client degradation ACCEPT** (fire-and-forget an toàn; không sửa client; restore = ticket riêng nếu cần). (4) **Audit wiring KÉO vào Lot 1.5** (đóng deviation-3 condition sớm hơn Lot 2 — tốt hơn condition gốc).
- **DEV Lot 1.5 dispatch** — brief đầy đủ §5.7 + §7.7 + 4 decisions + ràng buộc (không migration, test-stack/SQLite, scoped tsc/vitest, pathspec, version 1.56.0). ~90–110 SLOC/11 files dự kiến.
- **Sequencing chính thức**: Lot 1 ✅ → **Lot 1.5 🔄** → Security re-verify (C7 stage 2 + confirm deviations) → QA STC/STP/RTM (TS-8…13) → Lot 2 hybrid (migration 020 UAT-only + carry-over compile-time hardening searchNodes) → TEST-REPORT → Deploy (3 Go-Live blockers User).

---

## 15. 2026-12-20 (cont.3): DEV Lot 1.5 LAND + SM verify PASS + dispatch Security C7 stage 2 & QA sync

- **Incident quy trình nhỏ**: agent DEV Lot 1.5 idle giữa chừng (chờ full suite nền, không tự resume) + follow-up resume fail vì sessionID truncation (lỗi environment quen thuộc) → SM **spawn agent mới full-context** hoàn tất bước cuối (đối chiếu design → full suite → 3 commits → báo cáo). Thành công.
- **DEV Lot 1.5 DONE** — 3 commits sạch: `d51755c0` (FIX-461-04/05/06/07 + governed-audit wiring; 11 production files, +348/−180; tạo `kb-graph-guard.ts` 123 dòng) · `b4d2e179` (FIX-461-08 kb-api deep-strip, +5) · `05a85617` (tests TS-8..TS-13, 9 files, +720/−134; 3 suite mới `kb-graph-lot15-write/analytics/surface` + 5 suite cập nhật).
- **SM verify PASS (độc lập, không tin self-report)**:
  - **Oracle re-run**: 20 files / **144 tests PASS 0 fail** (kb-graph module + lot15 suites + Lot 1 regression + adjacent). Full suite DEV: 659 files/5245 passed/4 skipped, 0 failed. tsc exit 0.
  - Anchors: admin family removed (defs L83-84 + handlers L170 chỉ còn **comment**; `KBGraphModule.getToolHandlers()` chỉ gọi `registerQueryHandlers` + lazy `GovernedAuditWriter` — SM ban đầu nghi 2 "matches" admin là sót, hóa ra là comment → FALSE ALARM, đúng纪律 phải scrutinize trước khi kết luận); `loadAllEdges` global xóa sạch (chỉ còn trong comment); facade `getGraphStats(projectId)` scoped; `kb-api.ts:162` strip TRƯỚC `:163` stamp; codes mới có thật (`ENTRY_ID_CONFLICT` L21, `ENDPOINT_NOT_FOUND` L27, `GRAPH_WRITE_REJECTED` L44); `checkGraphScope` parameterize toolName (4 call sites incl. stats + refuseScoped + audit); size gate: handlers 173, guard 123, defs 96, analytics 199, graph-queries 182, scope-queries 99, nodes 195, kb-api 199, index.ts 221 (pre-existing, net −2). Residual git status khu vực Lot 1.5 = 0.
  - Files session khác (SA4E-454: `memory/definitions/tier2-3`, `crud-actions.ts`, pi-workflow…) agent DEV đúng khi không đụng (diff có chú thích "SA4E-454 B1" rõ ràng).
- **Deviations DEV disclose (7)** → chờ Security disposition: (1) audit writer inline instantiate trong `getToolHandlers()` (lazy — fixtures swap db) thay vì field; (2) `kb-graph-guard.ts` mới ngoài SLOC table (justified: extract >20 SLOC + precedent deviation-2 Lot 1); (3) residual ENTRY_ID_CONFLICT conflict-vs-success signal (PK toàn cục — không thể vừa honest vừa ẩn hoàn toàn); (4) B-32 SQLite audit non-atomic (PG atomic); (5) kb-cache-client degradation thực tế (Jira cache không plant được node trừ khi authenticated context khớp — fire-and-forget không crash; carry-over ticket riêng); (6) SLOC nhích cao hơn estimate (tất cả ≤200); (7) comment fix sau full-suite (crosssync/merge tests trỏ sai tên file sau split).
- **SM dispatch 2 agent song song (file disjoint)**: (1) **Security — C7 STAGE 2 re-verify** (verdict gate cho Lot 2 + hybrid exposure; 5 findings FIXED-VERIFIED?; TS-13 non-vacuous check; 6 deviations disposition; SEC-461-04 envelope sau remove mutation family; AC2.6 layer 2) → SECURITY docs v2.3; (2) **QA sync** (STC/STP/RTM: TS-8…TS-13 map test automate thật; TC Q7 REMOVE 3 call paths; AC2.6 layer 2; recount số liệu — bài học 83-vs-76).
- **Gate tiếp theo**: C7 stage 2 PASS → **DEV Lot 2** (hybrid search + migration 020 UAT-only + carry-over compile-time hardening searchNodes) → QA execution + TEST-REPORT → Deploy.

---

## 16. 2026-12-20 (cont.4): 🟢 C7 FULLY CLOSED (2 stages) — Security v2.3 PASS — mở DEV Lot 2

- **Security C7 stage 2 re-verify DONE** (`725f27b8`, 2 file, +112/−50) — SM verify PASS (commit sạch; §8.4 verdict + anchors spot-check):
  - **Verdict: PASS → C7 FULLY CLOSED cả 2 stages → Lot 2 gate RELEASED.** Phương pháp: đọc anchor từ committed code + **Security tự re-run oracle lần đầu (22 files/132 tests PASS)** thay vì chỉ cite — SM oracle 20/144 + full-suite DEV 659/5245 trùng surface.
  - **5 findings Lot 1.5 → FIXED-VERIFIED** (anchors cụ thể: collision 2 lớp handler pre-check + service post-INSERT ownership `EntryIdConflictError`; `endpointsResolveInProject` DISTINCT limit 2 TRƯỚC INSERT; `loadEdgesWithinProject` both-endpoint subquery + clampTopN [1,500]; admin family fail-closed by construction cả 3 call paths + **cross-check đường thứ 4** admin REST routes chỉ expose `fullSync` dưới `RBAC_MANAGE`; kb-api deep-strip đủ 3 transports).
  - **TS-13 NON-VACUOUS** (Security đọc test thật): real SqliteAdapter + real registerQueryHandlers + real GovernedAuditWriter + real ModuleRegistry/OrchestrationModule + real Hono route + real jwtAuth anonymous + forge nested 2 cấp → assert PROJECT_CONTEXT_REQUIRED + 0 foreign + SCOPE_INJECTION_STRIPPED fired + B-16 không log value + đúng 1 row GRAPH_SCOPE_VIOLATION. Yêu cầu runtime-confirmation §5.7.5 pt 2 THỎA (harness, không phải deployed server — disclosed).
  - **6 deviations → tất cả CONFIRM**: (a) single-code ENDPOINT_NOT_FOUND = security-SUPERIOR; (b) audit inline instantiate CẦN THẬT (fixtures swap db sau super()); (c) kb-graph-guard.ts precedent §5.7.10; (d) residual conflict signal accepted; (e) B-32 PG atomic verified (PostgresAdapter BEGIN/COMMIT/ROLLBACK), prod-safe; (f) kb-cache degradation = CHÍNH là hành vi bảo vệ.
  - **Envelope SEC-461-04 RESTORED family-scoped**: D2(a) satisfied (mutation/admin không còn trên surface); deferral STANDS có điều kiện — **D1 tracking phải giữ sống** (drop không làm RBAC → unfreeze tự động); caveat: chỉ cover tool tự enforce scope, families khác chưa re-verify.
  - **AC2.6 layer 2 FIXED-VERIFIED**; AC2.6 overall PARTIAL — driver còn: vector leg (Lot 2) + full two-project test + reviewer ký. C4 OPEN unchanged. Counts: 13 findings — **9 FIXED / 4 open**. Risk MEDIUM unchanged.
- **SM dispatch DEV Lot 2** (lot lớn nhất Wave 2): hybrid retrieval (BM25+vector+graph RRF) + **migration 020** (test-stack only; UAT chỉ nếu TDD yêu cầu + backup trước; prod ZERO-WRITE) + context packaging + tool-description sync + recall harness AC2.11 + **carry-over**: compile-time hardening searchNodes (nếu tách facade được trong size-gate) + obligation không chạm default `projectId=''`. Ràng buộc: regression Lot 1/1.5 không regress; H6 non-exposure; pathspec; không đụng STC/STP/RTM (QA đang chạy).
- **QA sync vẫn chạy** (STC/STP/RTM TS-8…TS-13 + Q7 REMOVE TCs).
- **Security residuals ghi nhận (không blocker)**: (a) governed row assert query-mismatch → QA Lot 2 update; (b) service defaults `projectId=''` internal-only; (c) envelope family-scoped; (d) deployment gate ngoài repo cùng class C8.

---

## 17. 2026-12-20 (cont.5): QA sync v1.3 verified — STC 92 TC, RTM recount 129; chỉ còn DEV Lot 2 chạy

- **QA sync DONE** — 2 commits: `7e372c31` (STC +224/STP +53/RTM +65 — sync chính với TDD v2.3 + Lot 1.5) + `d72200b6` (status sync verdict Security v2.3 PASS land ngay sau commit đầu — QA chủ động sync thay vì để "awaiting re-verify" stale; revision rows giữ audit trail). SM verify PASS: đúng 3 file mỗi commit; E2E-API-14…19 + TC-806 present; banner "PLANNING ONLY 0/92" đúng.
- **STC v1.3: 92 TC** (68 TC-numbered + 3 PBT + 19 E2E-API + 2 SIT; automated 90/92 ≈98%) — recount TRỰC TIẾP từ headings (áp dụng bài học 83-vs-76). 7 TC mới map test automate THẬT (`kb-graph-lot15-write/analytics/surface` + suites cập nhật, harness `createLot15Harness` real components). Automated-now ≠ execution chính thức — pending legs ghi rõ: TS-12 running-server (TDD §10.4 pt 11) + TS-13 full transcript (pt 12) + two-project test đầy đủ (AC2.6 overall PARTIAL, C4 OPEN).
- **STP v1.3**: sequencing 3-lot (Lot 1 ✅ → Lot 1.5 ✅ PASS → Lot 2 gate RELEASED); **R15 Critical→Low** (mitigated — Security PASS); §10.3 threshold không đổi.
- **RTM v1.3**: §8bis C7 TWO-STAGE FULLY CLOSED + 5 rows SEC-461-09…13 FIXED-VERIFIED (commits Lot 1.5 = evidence); error codes 10→12; Note 10 envelope RESTORED.
- **QA disclose trung thực đáng ghi nhận**: phát hiện **sai số học CÓ SẲN từ bản trước** trong RTM Summary ("Overall 122" ≠ tổng hàng 127) → recount **129** (+2 error codes Lot 1.5) + ghi chú minh bạch ngay dưới bảng. Đây là behavior đúng: recount từ nguồn, không tin số ghi trong docs cũ.
- **Trạng thái SM**: chỉ còn **DEV Lot 2** chạy (agent duy nhất). Sau Lot 2: SM verify → QA execution + TEST-REPORT (recall gate AC2.11) → Deploy (3 Go-Live blockers User).

---

## 18. 2026-12-20 (cont.6): DEV Lot 2 LAND (8 commits) — SM verify phần lớn PASS + 🚨 bắt 4 size-gate violations (DEV report sai số) → fix lot; DB zero-write CHỨNG MINH bằng chứng cứ

- **DEV Lot 2 DONE** — 8 commits: `033f5294` (migration 020, 17 files) · `a035624f` (plan reports) · `73ce6787` (legs: Vector/Bm25/Graph + QueryEmbedGuard + DegradeHandler) · `5c45b777` (RRF fusion + filters + packaging + orchestrator) · `da463b0f` (H6 wiring + description sync IC-49…53 + carry-over guard) · `3bdc8caa` (two-project isolation K10 + recall harness) · `7569f813` + `3ba24355` (test follow-ups). ~4.500 dòng thêm. Full suite claim: 719 files/5552 tests, 0 failed. tsc 0.
- **SM verify — commits CLEAN per-commit**: 8/8 commits chỉ chứa file Lot 2. **Bài học quy trình**: check range `da463b0f~1..3ba24355` đầu tiên báo "nhiễm" file session khác (delegation-recall, base64-proxy, gates-latest) — hóa ra do commits SA4E-454 **interleaved** trong range (session đó đang commit song song: 5b91ea3b, 3422ccb4, ca32c624…). Verify per-commit mới là chuẩn.
- **SM verify — anchors**: H6 `isHybridSearchEnabled` fail-closed exact `'1'`, default dark mọi env (hybrid-config.ts, TDD §10.6 sanction) ✓; RRF_K=60 governed constant (fuseRankedList shipped) ✓; migration 020 files thật tại `modules/memory/migrations/` (SM glob nhầm `backend/src/migrations/` lúc đầu — false alarm); size các file hybrid ≤200 trừ 4 vi phạm bên dưới.
- **SM verify — DB (đọc trực tiếp, READ ONLY)**:
  - **UAT `sa4e_db_uat`**: ledger row `20 | add_knowledge_chunk_project_id | 2026-12-20 03:27 UTC | dev-agent-lot2 | backup_ref sa4e_db_uat_2026-12-20-10-17-51.dump | 4 statements | checksum 9bfe75a4…` ✓; row 10 nguyên vẹn ✓; `knowledge_chunk_vector.project_id` column tồn tại ✓; `COUNT WHERE project_id IS NULL = 0` ✓; backup file **3.36GB có thật** trên disk ✓ (timestamp nhất quán: backup 10:17 local → apply 10:27 local).
  - **PROD `sa4e_db` ZERO-WRITE — chứng minh bằng chứng cứ**: `kb_schema_ledger` **KHÔNG tồn tại** trong prod → migration 020 chưa từng chạy prod ✓ (mạnh hơn cả "không có row 20").
  - UAT `knowledge_chunk_vector` = 0 rows — khớp disclosure #9 (chưa ingest corpus UAT; official recall gate cần việc này).
- **🚨 4 SIZE-GATE VIOLATIONS (SM bắt bằng `wc -l` — metric của check-line-count.sh)**: `020-add-knowledge-chunk-project-id.ts` **202** · `memory/engine/core.ts` **205** · `engine/context/curated-helpers.ts` **201** · `migrations/chunk/ChunkSchemaReconciler.ts` **201** — DEV report size-gate "lớn nhất 188, tất cả ≤200" **SAI** (3/4 vi phạm trong đó là file DEV nói đã giữ ≤200). Gate áp cho mọi file changed .ts, không ngoại lệ migration. → **FIX LOT dispatch** (trim ≤200, no behavior change, tests xanh, 1 commit pathspec). SM oracle re-run sẽ chạy trên committed state SAU fix.
- **Disclosures DEV ghi nhận (không blocker, theo dõi)**: (a) UAT corpus ingest + write-path stamp project_id (BR-W2-16, SA ownership) là điều kiện official recall gate; (b) `docker-compose.test.yml` rot + `db:backup:test` lỗi docker cp tmpfs (workaround tạm, không commit) → DevOps backlog; (c) code-intel re-index không trigger từ sub-agent; (d) Pega dual-read skip ở BM25 leg hybrid-only; (e) IC-50 kb_graph_query ranked behavior change; (f) flaky hook timeout môi trường (18 files fail run 2, run 3 cùng code 0 fail) → DEV sửa 3 hooks bằng explicit timeout (3ba24355).
- **Recall preliminary (DEV synthetic corpus, ONNX thật)**: recall@10 0.955 · @5 0.955 · delta +0.955 · misses 1 — VƯỢT hết ngưỡng, nhưng **preliminary**; official gate = QA run trên UAT corpus (cần (a) trước).

---

## 19. 2026-12-20 (cont.7): FIX LOT size-gate verified + SM FINAL ORACLE Lot 2 PASS (53/356) + điều tra prerequisite QA execution

- **FIX LOT DONE** (`cbf3ee91`, đúng 8 file: 5 modified + 3 mới) — SM verify PASS:
  - wc -l sau sửa: 020-migration **197** · ddl 89 · core.ts **188** · composite-scoring 38 (mới) · curated-helpers **181** · mini-rrf 29 (mới) · ChunkSchemaReconciler **187** · ChunkVersion20State 24 (mới) — đều ≤200.
  - **Gate chính chủ SM tự chạy**: `bash scripts/check-line-count.sh --changed 033f5294^` → **`PASSED: all 65 changed files ≤ 200`**.
  - Cách sửa = verbatim moves (parseAlterColumn → 020-ddl; applyCompositeScoring pure-part → composite-scoring.ts, core.ts giữ wrapper nguyên vẹn try/catch + thứ tự fallback; miniRRF → mini-rrf.ts + re-export (cố ý KHÔNG gộp RRFMerger weighted khác behavior); buildVersion20State → ChunkVersion20State.ts + re-export). 0 test/consumer import trực tiếp hàm moved (grep toàn src).
  - Ghi nhận trung thực từ fix agent: `context-sections.ts` 202 dòng pre-existing NGOÀI changeset (SM verify: git status sạch — chỉ bị flag nếu ai sửa sau này); `010-add-knowledge-chunk.ts` giữ private copy parseAlterColumn (duplication pre-existing, ngoài scope — sửa 010 sẽ biến nó thành changed-file chịu gate).
- **SM FINAL ORACLE Lot 2 (committed state sau fix)**: **53 files / 356 tests — PASS 0 fail** (hybrid engine + migrations 020 + kb-graph + engine/context + TwoProjectIsolation + ExplicitZeroResult + SA4E-331 + toàn bộ Lot 1/1.5 security regression + adjacent). Log runtime xác nhận fail-closed đúng thiết kế: `VectorLeg called without projectId — refusing` + `HYBRID_LEG_ERROR` surfaced (graph leg thiếu relation trong scenario test — degrade hoạt động như IC-55).
- **🚨 Điều tra SM — prerequisite QA execution (facts, không suy đoán)**:
  - UAT `knowledge_chunk_vector` = **0 rows** (khớp disclosure #9).
  - **Write-path production KHÔNG stamp `project_id`**: `GovernedChunkIngest.ts` = 0 matches `project_id`; `INSERT INTO knowledge_chunk_vector` CHỈ tồn tại trong test fixtures (hybrid-test-fixtures, two-project-isolation-fixtures, 020 test). `knowledge_chunk` (bảng cha) CÓ stamp (CHUNK_COLUMNS L13 chứa project_id).
  - Migration 020: ADD COLUMN `project_id` vào `knowledge_chunk_vector` + backfill từ `knowledge_chunk.project_id` (NOT NULL theo 010) — chỉ cover rows CÓ SẴN.
  - → **KẾT LUẬN: BR-W2-16 (write-path stamp cho vector rows + re-ingest corpus UAT) là ĐIỀU KIỆN TIÊN PHỤC cho official recall gate AC2.11 + two-project full run**. Không có corpus + stamp, VectorLeg fail-closed trả 0 → QA execution không chạy được nghĩa lý.
  - **SM đưa ra User 2 options** (đã surface): (a) chạy BR-W2-16 NGAY (SA ownership — small lot: stamp project_id vào vector write-path + UAT corpus ingest script/chạy sẵn có); (b) gộp vào QA execution phase (QA tự prepare corpus fixtures trên test stack — yếu hơn, không phải UAT thật). khuyến nghị SM: (a) — official gate cần UAT corpus thật theo STP.
- **Trạng thái Wave 2**: DEV hoàn tất (Lot 1 ✅ + Lot 1.5 ✅ + Lot 2 ✅ + fix ✅ — tất cả SM verify độc lập). Docs đủ + verified. Còn lại: BR-W2-16 (chờ orient) → QA execution + TEST-REPORT → Deploy (3 Go-Live blockers User).

---

## 20. 2026-12-20 (cont.8): SM DECISION (L3) — BR-W2-16 là requirement TRONG SCOPE → mở SA design lot ngay, không chờ orient

- **SM xác minh scope trước khi quyết** (không improvise): grep BRD + RTM → **BR-W2-16 LÀ BRD requirement chính thức của Wave 2** (BRD L355: "Reindex on schema change: mọi thay đổi embedding/schema contract (model, dimension, chunking) yêu cầu reindex path do SA quyết định" — Design decision, SA ownership) + RTM L62 track TC-315/TC-704 (PLANNED). Migration 020 ĐÃ đổi schema contract (thêm `project_id` vào `knowledge_chunk_vector`) → **BR-W2-16 ĐÃ trigger**.
- → Option (b) "gộp vào QA execution với test-stack fixtures" **không đạt** official gate (STP yêu cầu UAT corpus thật). Option (a) là con đường DUY NHẤT khả thi + đã in-scope → **không cần hỏi thêm** (L3: đừng hỏi lắc nhắc).
- **SM dispatch SA agent** — TDD v2.4 addition (design NHỎ, không rewrite): (a) write-path stamp `project_id` cho `knowledge_chunk_vector` rows mới (nguồn trusted — isolation discipline, không tin caller args; fail-closed/skip-có-log khi thiếu upstream); (b) reindex path cho schema-contract changes (governance ledger/version, dry-run plan/apply pattern, minimum viable cho Wave 2 vs full pipeline — scope guard: nếu cần nhiều hơn → ticket riêng, không nhồi Wave 2); (c) UAT corpus ingest cho official recall gate (chọn corpus từ facts UAT: memory_audit 70.991 / canonical 14.835 / knowledge_entries — representative + có sẵn; mechanism tôn dụng `kb:chunk:*` scripts; expected counts; cách QA chạy gate + two-project full run sau ingest). Alignment TC-315/TC-704 (QA sẽ update STC sau design).
- **Trạng thái**: SA (BR-W2-16 design) = agent duy nhất đang chạy. Sau design: SM verify → DEV lot 2b (stamp + reindex + UAT ingest) → QA execution + TEST-REPORT → Deploy (3 Go-Live blockers User).

---

## 21. 2026-12-20 (cont.9): SA TDD v2.4 APPROVED + KB ingest gap resolved + mở DEV Lot 2b & QA sync

- **SA TDD v2.4 DONE** (`2253c2f8`, 1 file, 140+/5−, 1506→1641 dòng) — SM verify PASS (anchors tự đọc):
  - §5.8.1 stamp: writer duy nhất production = `ChunkVectorWriter.upsert` (`vector/chunk/ChunkVectorWriter.ts:77-93`) — SM verify INSERT **12 cột KHÔNG project_id** ✓; nguồn stamp = `input.projectId` ← trusted ScopeContext (`chunk-ingest-wiring.ts:30,43` = `scopeCtx?.projectId ?? 'legacy'` ✓ — cùng discipline Lot 1/1.5); fail-closed `KB_CHUNK_PROJECT_ID_MISSING` (KHÔNG skip-có-log — rows project rỗng vô hình với VectorLeg = mất dữ liệu search im lặng + phá invariant published⇔vector DISC-2); drift detector = health counter `vector_rows_missing_project` + reconciler 020.
  - §5.8.2 reindex: primitives SM verify CÓ THẬT (`needs_reindex` + `idx_kcv_needs_reindex` 010-ddl L40/54/69/82; `VectorLeg.ts:58` `AND NOT kcv.needs_reindex`; UPSERT idempotent) → PLAN→INVALIDATE→RE-EMBED→VERIFY procedure; **Wave 2 = documented procedure, KHÔNG CLI driver**; full pipeline = ticket riêng (scope guard giữ đúng).
  - §5.8.3 corpus: **SEED-A purpose-built** (8 docs × 2 sections = 16 chunks/8 entries `proj-sa4e461-a` + optional Project-B 50+50) — SA reject cả 3 candidates SM liệt kê với lý do sound (memory_audit ≠ KB knowledge; canonical 14.835 là entry-level `knowledge_vectors` của SA4E-467 không phải `knowledge_chunk_vector`; knowledge_entries không gold labels ⇒ reopen A16). Seed script mới (SM verify package.json CHỈ có kb:chunk:migrate:* ✓) tôn dụng lib/kb-chunk-* guards + precedent 467; guards: UAT assertion + ALLOW_WRITE + BACKUP_VERIFIED + ONNX skip + contract 2-chunks/doc abort LOUD.
  - §5.8.4/§7.8: TC-315/704 alignment + **BR16-IT-1…4**; KHÔNG TS-14 (stamp = ingest-path property).
- **KB ingest gap RESOLVED bởi SM**: SA báo `mem_ingest_file` fail (settings.json trỏ port chết 60879, PID 16696). SM diagnose: port scan → **9183 còn sống** (instance khác; settings.json stale) → re-ingest TDD v2.4 qua 9183 thành công (`status: ingested, entries: 1`). SA KHÔNG tự start server = đúng (RUN-LOG §O-1: code-intel startup tự chạy migration trên prod `sa4e_db` — rủi ro DB-side-effect + session khác đang hoạt động). **Bài học**: `.code-intel/settings.json` có thể stale sau restart — agents nên probe port sống thay vì tin settings blindly.
- **SM dispatch 2 agent song song (file disjoint)**: (1) **DEV Lot 2b** — §5.8.1 stamp (ChunkVectorWriter/chunk-publisher/kb-chunk-stats + fail-closed code) + §5.8.3 seed script `kb:chunk:seed:uat` + `recall-gate-uat.mjs` + aliases + BR16-IT-1…4; ràng buộc thêm: **KHÔNG ghi UAT trong lot này** (test-stack only; UAT seed chính thức = QA execution), **.mjs cũng chịu size gate ≤200** (estimate SA 250-280 phải split script/fixture-data). (2) **QA sync** — STC/STP/RTM với §5.8.4 + BR16-IT + UAT official run procedure + Project-B credentials dependency; MCP dùng 9183 trực tiếp (settings stale).
- **Trạng thái**: 2 agent chạy. Sau 2b + QA sync: SM verify → **QA execution + TEST-REPORT** (UAT seed chính thức + official recall gate + two-project full run + TS-12/13 runtime legs) → Deploy (3 Go-Live blockers User).

---

## 22. 2026-12-20 (cont.10): QA sync v1.4 verified — 94 TC, BR-W2-16 traceability đủ; chỉ còn DEV Lot 2b

- **QA sync DONE** (`d9feb5de`, đúng 3 file STC/STP/RTM, +164/−48) — SM verify PASS:
  - **STC v1.4: 94 TC** (70 TC-numbered + 3 PBT + 19 E2E-API + 2 SIT; automated 92 ≈98%) — recount headings thực tế. TC-315 steps 1-2 LANDED + step 3 = doc presence §5.8.2 (4 thành phần) + BR16-IT-4 mapping; TC-704 step 6 stamp-alignment (note F3: UAT 0 vector rows ⇒ backfill no-op, correctness verify trên test stack); **+TC-708** (BR16-IT-1/2: stamp 2 engines + fail-closed rollback 0+0, skip-có-log = FAIL — automated pending DEV 2b); **+TC-709** (BR16-IT-3: UAT official run 7 steps guarded — execution-pending); TC-705 += SEED-A.
  - **STP v1.4**: §5.1 UAT official-run procedure (preconditions 5 mục: backup UAT qua `npm run db:uat:backup` (verified package.json:33) + `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_BACKUP_VERIFIED=1` (primitives `checkWriteGuards` cli-contract.ts verified) + ONNX + Project-B credentials; expected counts entries+8/chunks+16/vectors+16 + stats `vector_rows_missing_project=0`); **R16 mới** (Project-B credentials dependency trước two-project leg); error codes 10→13 sync; §10.3 threshold nguyên vẹn.
  - **RTM v1.4**: BR-W2-16 row → v2.4 §5.8 + BR16-IT + TC-315/704/708/709; Note 11 (full reindex pipeline = ticket riêng; conditional orphan backfill = SM quyết); `KB_CHUNK_PROJECT_ID_MISSING` vào §7 (12→13); Overall recount **130**.
  - **QA expansion disclosed + SM chuẩn y**: thêm error code vào RTM §7 + sửa inconsistency CÓ SẲN (STP §11 ghi 10 vs RTM 12 — chưa sync Lot 1.5). ID scheme mapping (BR16-IT→TC-708/709/315) = đúng ủy quyền TDD §7.8 "QA sở hữu ID scheme". TC-708 step 2 (UPSERT refresh) đánh dấu rõ "BR16-IT-1 mở rộng (QA)" — BA review gate có quyền phản đối.
- **Trạng thái**: chỉ còn **DEV Lot 2b** chạy. Sau 2b: SM verify (oracle + size gate .mjs) → **QA execution + TEST-REPORT** (UAT seed chính thức → official recall gate → two-project full run → TS-12/13 runtime legs) → Deploy (3 Go-Live blockers User).

---

## 23. 2026-12-20 (cont.11): DEV Lot 2b LAND + SM verify PASS (oracle 39/219+1skip) → mở QA EXECUTION PHASE

- **DEV Lot 2b DONE** — 3 commits sạch per-commit: `ae181f15` (write-path stamp §5.8.1, 4 files +25/−5) · `e5cbcf96` (seed + recall runner §5.8.3, 6 files +768) · `968064af` (BR16-IT-1..4 tests §7.8, 4 files +364). SA4E-454 files không đụng (working tree còn đúng 4 file của họ).
- **SM verify PASS (độc lập)**:
  - wc -l: .mjs scripts 198/184/146/100/138 (đều ≤200 — gate U-21 OK); .ts: ChunkVectorWriter 121, chunk-publisher 84, kb-chunk-stats **179** (lưu ý: vị trí thật `modules/memory/server/routes/kb-chunk-stats.ts` — báo cáo DEV ghi thiếu 1 cấp thư mục, file + counter L74/L150 đúng, trong commit đúng); GovernedChunkIngest.test 179. Aliases `kb:chunk:seed:uat` + `kb:recall:uat` có thật trong package.json.
  - Anchors: `ChunkVectorWriter` validate throw `KB_CHUNK_PROJECT_ID_MISSING` (L64-65) + INSERT có `project_id` (L87) + ON CONFLICT update `project_id` (L97) ✓; seed guards **HARD prod refusal kể cả `KB_CHUNK_ALLOW_PROD=1`** (strengthening có chủ đích, disclosed) ✓; health counter `vector_rows_missing_project` ✓.
  - **UAT không bị ghi trái phép**: `knowledge_chunk_vector` = 0, `knowledge_chunk` = 0 (SM đọc trực tiếp) — DEV đúng khi chỉ verify trên test stack.
  - **SM ORACLE re-run**: **39 files / 219 tests PASS + 1 SKIP** (skip = BR16-IT-3 live UAT leg — đúng thiết kế "never silent pass"; chính là việc QA execution sẽ chạy). Zero regression across chunking/migrations/hybrid/BR16/Lot 1/1.5/2 security suites.
- **Deviations Lot 2b (disclosed, SM chấp nhận)**: (1) seed entry point `insertEntryRow` shipped (`ingest-entry-support.ts:43`) qua `new MemoryEngine(adapter)` + ingest thẳng `GovernedChunkIngest.ingest` (KHÔNG qua `ingestChunksIfAvailable` — catch-nuốt-err che contract violation; seed cần fail LOUD); (2) contract 2-chunks/doc: chunker greedy-pack theo length (KHÔNG split heading) — corpus size ~2500 chars/doc (probe verified 2233-2942 → 2 chunks) + runtime abort LOUD nếu drift; (3) test stack drift: thiếu `idx_ke_source_project_unique` (005) → đã áp DDL idempotent + guard `assertSourceUniqueIndex` (UAT có sẵn — không ảnh hưởng QA); (4) health counter chỉ thêm key không thêm check (tránh 503 trên data legacy); (5) cleanup order vector→chunk→entry (FK-safe); (6) `computeRecall` tái hiện ~12 dòng trong runner (attribution comment) thay vì import fixtures test-only; (7) env seams `KB_CHUNK_SEED_MANIFEST`/`KB_CHUNK_RECALL_METRICS`.
- **Test-stack end-to-end proof (DEV, không碰 UAT)**: seed 8/16/16 stamped 100% (Xenova/384/onnx) → recall runner **recall@10=1.000 vs FTS baseline 0.000** trên 22 câu chính thức → cleanup 0/0/0. KHỚP NGƯỠNG nhưng **KHÔNG phải gate chính thức** (corpus cô lập) — gate chính thức = QA UAT run.
- **SM dispatch QA EXECUTION PHASE** (agent duy nhất): UAT official seed (backup trước + guards) → official recall gate (4 thresholds, verdict trung thực) → two-project UAT (Project-B credentials dependency R16 — nếu không khả dụng ghi gap, không fake) → runtime legs TS-12/13 (scope theo STP) → **TEST-REPORT.md bằng evidence THẬT** (unit/IT cite committed tests + SM oracle numbers với provenance trung thực; UAT = số liệu QA tự chạy; evidence/ files) → STC/STP/RTM status updates (EXECUTED + evidence paths thật). NO SIMULATION policy áp toàn bộ.
- **QA EXECUTION lần 1**: xong precondition backup TRƯỚC khi bị **HTTP 429** (provider rate limit). SM verify độc lập trước retry: `documents/SA4E-461/evidence/uat-backup-2026-12-20.txt` (3.37 GB, toc 896) + archive `backend/backups/sa4e_db_uat_2026-12-20-12-31-43.dump` (3,366,977,774 bytes) tồn tại; UAT vẫn nguyên `vectors=0 / chunks=0 / entries(proj-sa4e461-a)=0` (chưa seed), chưa có TEST-REPORT, chưa commit QA. → **Retry cùng session** (luật 429) từ bước seed, không làm lại backup.
- **429 x3 → đổi chiến thuật**: resume session QA cũ (context lớn) bị 429 3 lần liên tiếp ngay lập tức, chưa thực thi thêm gì (UAT vẫn 0/0/0, evidence chỉ có backup). Backoff 75s vẫn 429 → **mở session QA MỚI, chia 2 vòng**: vòng A = execution + evidence (seed UAT → verify counts → official recall gate → two-project/TS-12/13 nếu khả thi → commit evidence); vòng B = TEST-REPORT.md + STC/STP/RTM status updates. Prompt gọn hơn để giảm token đầu vào.
- **Sau QA execution**: chỉ còn **Deploy phase** — gated trên 3 Go-Live blockers User (prod-write duyệt / B-28 A-B / C8 posture) + DevOps DPG execution. Wave 1 close-out + Jira D1 vẫn chờ orient.

---

## 24. 2026-12-20 (cont.12): QA EXECUTION VÒNG A — OFFICIAL RECALL GATE PASS 4/4 (SM verify độc lập)

- **QA vòng A DONE** (`a4b91b25`, 8 files, +395 dòng, chỉ `documents/SA4E-461/evidence/` — SM verify commit sạch, không dính SA4E-454):
  - `uat-seed-recall-2026-12-20.log` + `seed-manifest-uat.json` + `ac2.11-recall-paraphrase-vi.metrics.txt` + `ac2.11-verdict-2026-12-20.md` + `uat-recall-gate-2026-12-20.log` + `qa-oracle-k10-two-project-2026-12-20.log` + `qa-oracle-ts12-ts13-2026-12-20.log` + `uat-backup-2026-12-20.txt`.
- **SM verify độc lập (đọc DB read-only + đọc evidence)**:
  - **DB UAT**: `knowledge_entries(proj-sa4e461-a)=8`, `knowledge_chunk=16`, `knowledge_chunk_vector=16` (empty/NULL project=0, proj A=16), proj B entries=0 — khớp contract +8/+16/+16. Prod `sa4e_db`: `kb_schema_ledger` vẫn absent → **ZERO-WRITE intact**.
  - **Official recall gate (AC2.11 / TC-705 / TC-709 step 4) — PASS 4/4**: recall@10 **1.000 (22/22)** ≥ 0.80 · recall@5 **0.864 (19/22)** ≥ 0.60 · FTS-only baseline@10 **0.000** (recorded) · delta **+1.000** ≥ +0.40 · misses **0** ≤ 4. Metrics file do runner ghi nguyên vẹn. Corpus recall **GIỮ** trên UAT (không cleanup). Seed chạy ở HEAD `adde964a`.
  - **Seed details**: ONNX `Xenova/paraphrase-multilingual-MiniLM-L12-v2` 384-dim 1 model, needs_reindex=0, orphan=0, chunks_without_vector=0, entries_with_chunks=8, manifest 16 rows/16 labels unique/8 entryIds/16 chunkIds, health before==after no drift.
  - **Two-project**: K10 test-stack suite (3 legs × 2 engines — SQLite in-memory + PG `sa4e_db_test`@5433) QA oracle 8/8 PASS. **UAT two-project leg = RESIDUAL GAP R16** (trung thực): không có UAT-backed server listener; `backend/.env.uat` không JWT secret; không có token-mint script; Project-B corpus UAT 0/0/0 → không chạy được, không simulate.
  - **TS-12/TS-13 (E2E-API-18/19)**: QA oracle re-run `kb-graph-lot15-surface.test.ts` 7/7 PASS (in-process runtime: real Hono routes + jwtAuth anonymous + OrchestrationModule, SQLite in-memory). Deployed-server transcript vẫn là item TEST-REPORT/UG sau này.
  - **Invocation quirk (QA discovered — honest)**: `npm run kb:chunk:seed:uat -- --corpus recall` trên shell này làm npm nuốt `--corpus` (warning "Unknown cli config --corpus" + "recall" parsed as normal arg); script rơi về default profile `recall` → run này ĐÚNG. Hệ quả: `--corpus isolation` qua npm sẽ không tới script (fail-closed `KB_CHUNK_SEED_CONFLICT`) → isolation profile phải gọi trực tiếp `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation` (cùng guard chain). Không phải guard bypass — ghi STP/STC ở vòng B; SM quyết: chỉ tài liệu hóa, không cần code change (official gate path recall không bị ảnh hưởng; isolation UAT optional).
  - **Pre-existing UAT context**: 579 `knowledge_entries` không `project_id` (trong tổng 34,638) — có sẵn từ trước, seed không chạm; nhắc để không đọc sai health numbers.
- **SM dispatch QA vòng B** (cùng session mới): viết `TEST-REPORT.md` (format theo SA4E-460, AC2.1–AC2.11 verdict trung thực, residual gaps R16 + transcript + Security residual) → STC/STP/RTM v1.5 (EXECUTED + evidence paths + banner + note invocation quirk) → commit docs + ingest KB. Sau verify → **Deploy phase** (3 Go-Live blockers User).

---

## 25. 2026-12-21 (cont.13): C8 Posture Verify Guide (user decision pending)

- **C8 condition** (STATUS.json condition record): MỞI (Security đề xuất): verify prod auth posture (CODE_INTEL_REQUIRE_AUTH / KB_TOKEN_SECRET / CODE_INTEL_API_KEY).
- **Disposition**: SEC-461-07 (LOW) — anonymous mode jwt-auth.ts:103-106 tin X-Project-Id không auth; KB family backstop jwtAuthStrict. Không verify được từ repo (không .env, container không chạy) → DevOps/User verify khi deploy.
- **Status**: OPEN (chưa verify → chặn Deploy).
- **Bước 1: Kết nối prod host**: Windows PowerShell: `docker exec sa4e-postgres env | grep -E "CODE_INTEL_REQUIRE_AUTH|KB_TOKEN_SECRET|CODE_INTEL_API_KEY"`; Hoặc qua health endpoint: `curl http://localhost:48721/health` (nếu reverse proxy bật).
- **Bước 2: Kiểm tra 3 biến bắt buộc**:
  - `CODE_INTEL_REQUIRE_AUTH`: Phải có giá trị `"1"` hoặc `"true"` — nếu absent → anonymous mode.
  - `KB_TOKEN_SECRET`: Chuỗi ≥ 32 ký tự dùng cho JWT signing.
  - `CODE_INTEL_API_KEY`: API key có thật, không phải chuỗi rỗng.
- **Bước 3: Kết luận**:
  - **Pass (C8 → CLOSED)**: Tất cả 3 vars có giá trị → Update condition record status `CLOSED` → Deploy có thể tiếp.
  - **Fail (C8 → OPEN)**: Bất kỳ biến nào absent → Giữ `OPEN` → Deploy chặn → Yêu cầu Security adjust config.
- **Border case** (theo DPG §3.1): Nếu `CODE_INTEL_REQUIRE_AUTH` absent → Security accept risk → Deploy có thể tiếp theo ghi chú residual.
- **Kết quả hiện tại (21/12/2026)**: User nói "không" → C8 posture **CHƯA THỰC HIỆN** trên prod host → Blocker 3 chờ verify.
- **Status**: DEV Hoàn tất, QA Round A PASS, QA Round B 429 chặn, STATUS.json cần update — xem `STATUS_UPDATE_NOTE.md` cho decisions 3 bloker.

## 2026-12-23 — SM: SA4E-461 DEPLOY SUCCESS → Done (L3 implementation session)

- devops-agent deploy executed 2026-12-22T22:17~22:30Z:
  - Image ghcr.io/...backend:1.56.0 built từ git archive HEAD (9ddd1a29) — 5.42GB, target production, NO contamination từ SA4E-462 code song song
  - ghcr push BLOCKED (token permission_denied — cần PAT write:packages) — KHÔNG chặn runtime, cần User re-push
  - Migration 020 UAT VERIFIED (ledger v20 + project_id + 16 rows) — không re-run
  - Prod zero-write VERIFIED (kb_schema_ledger ABSENT + knowledge_chunk_vector ABSENT)
  - Container sdlc-agent-4-enterprise redeployed healthy (port 48721, health 200, 98 tools, 10/10 modules ready); rollback target sa4e-backend:1.56.0 = sha256:943a5d807092
- SM verify độc lập 2026-12-23: GET /health = 200 PASS + docker inspect Image/Status/Health PASS
- Jira SA4E-461: comment deploy evidence + transition To Do → Done
- STATUS.json: devProgress = DEPLOYED + deploy2026_12_22 section (full evidence)
- KB ingest: id 660130 (LESSON_LEARNED — git archive pattern chống race-condition build)

## 2026-12-25 - dev-agent: Part 5 close-out
- 9 DOCX (v1) exported via MCP embed_image + export_docx; attached to Jira SA4E-461 with 8 new/changed .drawio; 16 docs ingested to KB (mem_ingest_file); backend tsc exit 0; HYBRID_SEARCH_DEFAULT=true. No Jira status change, no push.

