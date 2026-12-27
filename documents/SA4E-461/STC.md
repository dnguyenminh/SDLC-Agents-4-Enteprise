# Software Test Cases (STC)

## SDLC-Agents-4-Enterprise — SA4E-461: Wave 2 — KB Semantic Search (Hybrid RRF) + Context Packaging + Tenant Isolation 3 Legs

---

> ## ✅ TRẠNG THÁI EXECUTION (v1.5) — ROUND A EXECUTED: 6/94 TC (2 PASS + 4 PARTIAL + 0 FAIL) — TEST-REPORT v1.5 ĐÃ TẠO
>
> **Round A (2026-12-20, HEAD `adde964a`, branch `SA4E-445`, v1.56.0 — evidence commit `a4b91b25`):** 6/94 TC đã executed chính thức bởi QA với evidence thật:
> - **TC-705: EXECUTED — PASS** (official recall gate AC2.11 — recall@10 1.000 ≥ 0.80 · recall@5 0.864 ≥ 0.60 · delta +1.000 ≥ +0.40 · misses 0 ≤ 4 — verdict PASS 4/4; evidence `evidence/ac2.11-recall-paraphrase-vi.metrics.txt` + `evidence/ac2.11-verdict-2026-12-20.md`).
> - **TC-709: EXECUTED — PASS** (UAT official run — seed +8/+16/+16 stamped 100%, health no-drift, manifest 16 labels unique; **residual ghi rõ:** two-project UAT leg **NOT RUN — R16**, npm strips `--corpus` — isolation profile phải gọi trực tiếp `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation`; corpus **KEPT** — cleanup `npm run kb:chunk:seed:uat -- --cleanup`).
> - **TC-007 + TC-008: EXECUTED — PARTIAL** (K10 test-stack half — 3 legs × 2 engines — **8/8 PASS**, `evidence/qa-oracle-k10-two-project-2026-12-20.log`; UAT-level two-project leg NOT RUN — R16).
> - **E2E-API-18 + E2E-API-19: EXECUTED — PARTIAL** (TS-12/TS-13 in-process runtime — **7/7 PASS**, `evidence/qa-oracle-ts12-ts13-2026-12-20.log`; deployed-server transcript TDD §10.4 points 11–12 **chưa sản xuất**).
>
> **88 TC còn lại: PLANNED / NOT_RUN đối với execution chính thức** — unit/IT suites đã chạy xanh ở mức **SM oracle** (Lot 2: 53 files/356 PASS · Lot 2b: 39 files/219 PASS + 1 skip = live-UAT leg TC-709 · Lot 1.5: 20 files/144 PASS · Lot 1: 17 files/122 + 5/29 PASS) nhưng KHÔNG có execution QA chính thức với evidence riêng — provenance ghi trung thực trong TEST-REPORT v1.5 §3.1. KHÔNG simulate.
>
> **v1.3 — cập nhật trạng thái an toàn code (không phải kết quả execution):** security-fix lot ĐÃ land trước Lot 2 theo sequencing:
> - **Lot 1 (C7 stage 1 — FIX-461-01/02/03)**: ✅ FIXED-VERIFIED — Security v2.2 re-verify PASS (SEC-461-01/02/03/08; commits `467fff2f`/`0988cd47`/`201635ca`).
> - **Lot 1.5 (C7 stage 2 — FIX-461-04…08, kb-graph WRITE/ADMIN family)**: ✅ implement + unit/IT tests xanh — commits `d51755c0` (production FIX-461-04/05/06/07 + governed-audit wiring) · `b4d2e179` (FIX-461-08 kb-api deep-strip) · `05a85617` (tests TS-8…TS-13 + suites cập nhật). **SM oracle re-run 2026-12-20: 20 files / 144 tests PASS 0 fail**; full suite DEV claim 659 files / 5245 passed. **Security v2.3 re-verify (`725f27b8` — REVIEW §8.4): verdict PASS — SEC-461-09/10/11/12/13 FIXED-VERIFIED; Security oracle re-run ĐỘC LẬP 22 files / 132 tests PASS; TS-13 non-vacuous + runtime-confirmed; governed-audit wiring verified (deviation-3 CLOSED); 6 deviations dispositioned all CONFIRMED ⇒ C7 FULLY CLOSED (cả 2 stages) — Lot 2 start gate RELEASED.** Các TC vector Lot 1.5 (E2E-API-14…19 + TC-806) ghi trạng thái **AUTOMATED-DEV-GREEN** — điều đó KHÔNG thay thế execution chính thức của STC (transcript + evidence + TEST-REPORT vẫn thuộc sau); verdict security đã PASS nhưng execution chính thức STC + two-project test đầy đủ (AC2.6 closure cuối) vẫn cần Lot 2 + sign-off.
>
> **Lưu ý đánh số:** `TC-NNN` (3 chữ số) trong STC này là ID test case của STC. `TC-NN` (2 chữ số) trong FSD §10.1 là **test scenario ID của FSD** — mapping giữa hai hệ nằm trong trường **Requirement** của từng TC và trong RTM.md.
>
> **Vocabulary isolation (DISC-M4):** Mọi test liên quan project context dùng đúng cách code thật trích context — header `X-Project-Id` / claim `pid` → `ProjectContext`; scope = scope clauses WORKSPACE/PROJECT/SHARED của `IsolationLayer.buildReadFilter`. KHÔNG dùng "JWT claim `project_id`/`scope`/`role`" (không tồn tại — DISC-M2/M4). Admin cross-project exception KHÔNG được test (không implement Wave 2 — TDD §6.5).
>
> **v1.4 — sync TDD v2.4 §5.8 (BR-W2-16 — QA-execution prerequisite):** Lot 2 DEV vẫn pending; **DEV lot 2b đang implement song song** (write-path stamp §5.8.1 fail-closed `KB_CHUNK_PROJECT_ID_MISSING` + UAT seed script `kb:chunk:seed:uat` + recall runner `kb:recall:uat` + tests BR16-IT-1…4). TC-315/TC-704 aligned §5.8.4; **+TC-708** (BR16-IT-1/2 — stamp correctness + fail-closed — **AUTOMATED pending DEV lot 2b land**) + **+TC-709** (BR16-IT-3 — **UAT official run procedure có guard: backup UAT trước + `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_BACKUP_VERIFIED=1` + Project-B credentials xác nhận tồn tại cho two-project leg — SA disclose #2.iv**). Official UAT seed = QA chạy guarded script (không probe/ghi DB ngoài procedure này). **KHÔNG có TS-14** (§5.8.4 — stamp là thuộc tính ingest path). Thresholds STP §10.3 KHÔNG đổi (A16 closed — SEED-A corpus purpose-built khớp đúng question set + gold labels đã approved).

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-461` (issue id 14349, Epic SA4E-459) |
| Title | Wave 2 — Test Cases for KB Semantic Search: Hybrid RRF + Context Packaging + Tenant Isolation |
| Author | QA Agent |
| Version | 1.5 |
| Date | 2026-12-21 |
| Status | **Execution Round A recorded — 6/94 TC (2 PASS + 4 PARTIAL + 0 FAIL); recall gate AC2.11 PASS 4/4; 88 còn lại PLANNED/NOT_RUN (SM oracle unit/IT green); TEST-REPORT v1.5 đã tạo** |
| Related STP | `documents/SA4E-461/STP.md` v1.5 |
| Related TEST-REPORT | `documents/SA4E-461/TEST-REPORT.md` v1.0 (Round A results + residual gaps) |
| Related FSD | `documents/SA4E-461/FSD.md` v2.1 (ICT IC-01…IC-55; §10.1 TC-01…TC-19) |
| Related TDD | `documents/SA4E-461/TDD.md` v2.4 (§5.6 security-fix lot C7 stage 1 — v2.2 point 4 `/mcp` edge strip; §5.7 Lot 1.5 (C7 stage 2) — FIX-461-04…08 kb-graph WRITE/ADMIN family + §5.7.6 governed-audit wiring + §5.7.7 Q7 REMOVE decision, §6.1 AC2.6 3 legs + tool surface (two-layer), §6.7.1 C7 two-stage gate, §7.6 vectors TS-1…TS-7 + TS-5b, §7.7 vectors TS-8…TS-13, **§5.8 BR-W2-16 (v2.4 — QA-execution prerequisite: §5.8.1 write-path stamp `project_id` fail-closed `KB_CHUNK_PROJECT_ID_MISSING` + §5.8.2 reindex path documented + §5.8.3 UAT corpus SEED-A ingest + §5.8.4 TC-315/TC-704 alignment), §7.8 BR16-IT-1…4 test requirements**) |
| Related RTM | `documents/SA4E-461/RTM.md` |
| Test Data | `documents/SA4E-461/test-data/` — 5 CSV files (xem Appendix A) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-19 | QA Agent | Initiate document from BRD v2.0 / FSD v2.1 / TDD v2.0 / DISCREPANCY v2.0. 76 test cases covering AC2.1–AC2.11 (11/11), BR-W2-01–16 (16/16), UC-W2-01–05 (5/5). All cases PLANNED / NOT_RUN — TEST-REPORT deferred pending Wave 2 DEV. |
| 1.1 | 2026-12-19 | QA Agent | Amend per **TDD v2.1** (commit `c603aa4d`) — C7 security-fix gate: +7 tool-surface test cases **E2E-API-06…E2E-API-12** (vectors TS-1…TS-7 per TDD §7.6; SEC-461-01/02/03 + SEC-W2-NEW-01; E2E-API-10 = TS-5 `_projectContext` forgery — pending Security v2.1 confirmation) + **TC-805** Lot 1 regression gate (6 suites phải xanh trước Lot 2 — TDD §5.6.4). Coverage AC2.6 cập nhật scope: 3 legs + TOOL SURFACE. Sync reference recall threshold (TC-705/SIT-02): SM approved 2026-12-19 (STP §10.3 — A16 closed). Tổng 76 → 84 TC. All cases PLANNED / NOT_RUN — TEST-REPORT vẫn DEFERRED pending Wave 2 DEV. |
| 1.2 | 2026-12-19 | QA Agent | Sync per **Security v2.1** (`11561ac2`) + **TDD v2.2** (`99402e50`) — (1) E2E-API-10 note "pending Security v2.1 confirmation" → **SEC-461-08 CONFIRMED MAJOR (~CVSS 8.1, write-capable: `mem_ingest` poisoning + `mem_crud` delete qua `dispatcher.ts:73/77`)**; expected result bổ sung **0 cross-tenant WRITE/DELETE** (không chỉ read) — step 2 mở rộng thêm `mem_ingest`. (2) +1 tool-surface vector **TS-5b** → **E2E-API-13**: `/mcp` streamable-HTTP CallTool KHÔNG gửi `X-Project-Id` (`mcp-endpoint.ts:20-21` ⇒ `mcpServer.ts:86` raw-args branch) + forged `_projectContext` top-level + nested ⇒ sau fix (edge strip thứ 2 tại `mcpServer.ts:79` TRƯỚC nhánh `projectContext` — TDD v2.2 §5.6.2 point 4): scope rỗng ⇒ fail-closed, 0 cross-tenant read/write. (3) E2E-API-12 (TS-7) wording theo Security §5.8: **"scope keys at any depth do not influence a scope decision"** (depth-cap-12 residual INERT — không assert strip ở mọi depth) + regression assertion không handler nào đọc nested scope keys. (4) TC-805 giữ nguyên 6 suite (mcpServer.calltool.it.test.ts đã có — suite 5). Tổng 84 → **85 TC** (13 E2E-API). All cases PLANNED / NOT_RUN — TEST-REPORT vẫn DEFERRED pending Wave 2 DEV Lot 1. |
| 1.3 | 2026-12-20 | QA Agent | Sync per **TDD v2.3** (`c2c030af`) + **Security v2.2** (`d2843e3b` — SEC-461-09/10/11/12/13 §5.9–§5.13) + **DEV Lot 1.5 landed** (`d51755c0`/`b4d2e179`/`05a85617`): +6 tool-surface vectors **E2E-API-14…19** (TS-8…TS-13 — §7.7) map vào test automate ĐÃ commit (`kb-graph-lot15-write/analytics/surface.test.ts` — 20 tests, harness `createLot15Harness`: real SqliteAdapter + real handlers + real GovernedAuditWriter) + **TC-806** Lot 1.5 regression gate. Coverage AC2.6 mở rộng **layer 2 (WRITE/ADMIN family)** — two-layer verdict; Q7 REMOVE verify: admin tools not-found trên cả 3 call paths + service methods giữ + stats scoped behavior change. Trạng thái các TC mới: **AUTOMATED-DEV-GREEN** (unit/IT đã chạy xanh trong DEV + SM oracle re-run 20 files/144 tests PASS 2026-12-20) — execution chính thức vẫn thuộc TEST-REPORT sau; C7 stage 2 verdict cuối thuộc Security re-verify. Tổng 85 → **92 TC** (19 E2E-API). KHÔNG tạo TEST-REPORT; không simulate execution results. |
| 1.3 (cont.) | 2026-12-20 | QA Agent | Status update theo **Security v2.3 (`725f27b8` — REVIEW+ASSESSMENT, commit landed ngay sau bản v1.3)**: C7 stage 2 re-verify **verdict PASS** — SEC-461-09/10/11/12/13 → **FIXED-VERIFIED** (REVIEW §8.4); Security oracle re-run ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; governed-audit wiring verified (deviation-3 condition CLOSED); 6 SM-approved DEV deviations dispositioned all CONFIRMED; **C7 FULLY CLOSED (stage 1 + stage 2) — Lot 2 start gate RELEASED**; SEC-461-04 envelope RESTORED cho kb-graph family (D2 condition (a) satisfied — deferral STANDS conditional: D1 open + D2 standing trigger). AC2.6 layer 2 → FIXED-VERIFIED (overall AC2.6 vẫn PARTIAL — vector leg pending Lot 2 + full two-project test + sign-off; C4 OPEN). Các TC E2E-API-14…19/TC-806 giữ trạng thái **AUTOMATED-DEV-GREEN** + ghi chú Security PASS; execution chính thức STC vẫn pending TEST-REPORT. Không đổi nội dung TC — chỉ sync status/verdict references. |
| 1.4 | 2026-12-20 | QA Agent | Sync per **TDD v2.4 (`2253c2f8` — §5.8 BR-W2-16 + §7.8)** — QA-execution prerequisite cho official recall gate: (1) **TC-315 aligned §5.8.4** — step 1 (ledger row 20 + DISC-L1) + step 2 (boot read-only) đã landed/verify; step 3 = verify **documentation presence reindex path trong TDD §5.8.2** (trigger + primitives + governance + blast radius + scope decision) + mapping **BR16-IT-4** (primitive regression `VectorLeg.test.ts` UT-VL-05 needs_reindex exclusion); note: **full reindex pipeline (driver CLI plan/apply/verify + audit union REINDEX + health refinement) = ticket riêng — ngoài Wave 2 scope**; conditional orphan backfill (`scope=missing`) = SM quyết nếu PLAN phát hiện `chunks_without_vector > 0`. (2) **TC-704 step 6 aligned §5.8.4** — stamp §5.8.1 làm predicate hoạt động đầy đủ cho rows **mới**; backfill 020 cover rows cũ (UAT = 0 vector rows — F3 ⇒ backfill UAT no-op; correctness verify trên test stack fixtures). (3) **+TC-708** (Integration) = mapping **BR16-IT-1/BR16-IT-2** — write-path stamp correctness (2 engines) + fail-closed `KB_CHUNK_PROJECT_ID_MISSING` — trạng thái **AUTOMATED pending DEV lot 2b land** (DEV đang implement song song; evidence dự kiến: test report trong evidence/AC2.6 suite hiện có — TDD §7.8). (4) **+TC-709** (Integration + Metrics) = mapping **BR16-IT-3** — **UAT official run procedure** (SEED-A corpus seed guarded → verify counts → recall runner → thresholds §10.3 → two-project full run) — **execution-pending với procedure guard** (backup UAT trước `npm run db:uat:backup` + `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_BACKUP_VERIFIED=1` + **Project-B credentials trên UAT xác nhận tồn tại** trước two-project leg — SA disclose #2.iv); thresholds KHÔNG đổi (STP §10.3 — A16 closed). (5) **TC-705** += note procedure UAT official (TC-709) — nội dung/ngưỡng giữ nguyên. **QA scheme decision (TDD §7.8 — QA sở hữu ID scheme):** BR16-IT-1/2 → TC-708 · BR16-IT-3 → TC-709 (+ TC-705 thresholds) · BR16-IT-4 → TC-315 step 3. **KHÔNG có TS-14** — stamp là thuộc tính ingest path, không phải tool-surface hole (§5.8.4). Tổng 92 → **94 TC** (recount: 70 TC-numbered + 3 PBT + 19 E2E-API + 2 SIT). KHÔNG tạo TEST-REPORT; không simulate execution results. |
| 1.5 | 2026-12-21 | QA Agent | **Execution Round A recorded** (2026-12-20, HEAD `adde964a`, evidence commit `a4b91b25` — SM verified; TEST-REPORT v1.0 đã tạo): **6/94 TC executed — 2 PASS + 4 PARTIAL + 0 FAIL.** (1) **TC-705 → EXECUTED — PASS** (recall gate 4/4: recall@10 1.000 ≥ 0.80 · recall@5 0.864 ≥ 0.60 · delta +1.000 ≥ +0.40 · misses 0 ≤ 4 — metrics file giờ là evidence THẬT, không còn reservation). (2) **TC-709 → EXECUTED — PASS** (seed +8/+16/+16 stamped 100% + health no-drift + manifest 16 labels unique; **residual ghi rõ:** two-project UAT leg NOT RUN — **R16**; **invocation quirk:** npm strips `--corpus` — isolation profile phải gọi trực tiếp `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation`; corpus **KEPT** — cleanup `npm run kb:chunk:seed:uat -- --cleanup`). (3) **TC-007/TC-008 → EXECUTED — PARTIAL** (K10 test-stack half 8/8 PASS — 3 legs × 2 engines, migration 020; UAT leg NOT RUN — R16). (4) **E2E-API-18/19 → EXECUTED — PARTIAL** (TS-12/TS-13 in-process 7/7 PASS; deployed-server transcript TDD §10.4 points 11–12 chưa sản xuất). (5) **TC-708 status update** — lot 2b đã land: BR16-IT-1/2 chạy xanh trong SM oracle Lot 2b (39 files/219 PASS + 1 skip = live-UAT leg); stamp verified end-to-end trên UAT thật qua TC-709 seed. (6) Banner + Summary table + §13 recount: **6/94 (6.4%) — 2 PASS + 4 PARTIAL + 0 FAIL; 88 NOT_RUN** (SM oracle provenance trung thực — Lot 2 356 PASS / Lot 2b 219 PASS + 1 skip / Lot 1.5 144 PASS / Lot 1 122 + 5/29 PASS). Không đổi nội dung/expected results của bất kỳ TC nào — chỉ sync status + evidence paths. |

---

## Test Case Summary

| Level | ID Range | Count | Priority | Automation | Execution Status |
|-------|----------|-------|----------|------------|------------------|
| **Functional — Happy Path** | TC-001 to TC-010 | 10 | High | ✅ Automated (vitest IT/UT) | PLANNED — NOT RUN |
| **Functional — Alternative Flows** | TC-101 to TC-106 | 6 | High | ✅ Automated (vitest UT/IT) | PLANNED — NOT RUN |
| **Functional — Exception/Error Flows** | TC-201 to TC-212 | 12 | High | ✅ Automated (vitest UT) | PLANNED — NOT RUN |
| **Business Rule Validation** | TC-301 to TC-315 | 15 | High | ✅ Automated (vitest UT) | PLANNED — NOT RUN |
| **Boundary & Negative Testing** | TC-401 to TC-406 | 6 | Medium | ✅ Automated (vitest UT) | PLANNED — NOT RUN |
| **UI/UX Testing** | — | 0 | — | — | ⛔ N/A — no UI in Wave 2 (TDD §10.3) |
| **Non-Functional (Performance, Security)** | TC-601 to TC-606 | 6 | Medium | ✅ Automated + 1 manual log check | PLANNED — NOT RUN |
| **Integration Testing** | TC-701 to TC-709 | 9 | High | ✅ Automated (vitest, 2 engines) | **TC-705: EXECUTED — PASS** (recall gate 4/4 — metrics + verdict evidence) · **TC-709: EXECUTED — PASS** (UAT official run — seed + gate; residual R16 two-project UAT leg + npm `--corpus` quirk + corpus KEPT) · TC-708: **AUTOMATED — green trong SM oracle Lot 2b** (39 files/219 PASS + 1 skip = live-UAT leg; stamp verified end-to-end qua TC-709 seed) · TC-701–704/706/707: PLANNED — NOT RUN |
| **Regression Testing** | TC-801 to TC-806 | 6 | Medium (TC-805/TC-806: High — blocking gates) | ✅ Automated (vitest) | PLANNED — NOT RUN (suites xanh ở mức SM oracle Lot 1 122+29 PASS / Lot 1.5 144 PASS — không phải execution chính thức) |
| **PBT (Property-Based)** | PBT-01 to PBT-03 | 3 | High | ✅ Automated (fast-check) | PLANNED — NOT RUN |
| **E2E-API (tool surface)** | E2E-API-01 to E2E-API-19 | 19 | High | ✅ Automated (vitest) | **E2E-API-18/19: EXECUTED — PARTIAL** (TS-12/TS-13 in-process 7/7 PASS — `qa-oracle-ts12-ts13` log; deployed-server transcript pending) · E2E-API-14…17: **AUTOMATED-DEV-GREEN** (SM oracle Lot 1.5 144 PASS + Security v2.3 `725f27b8`) · E2E-API-01…13: PLANNED — NOT RUN (TS-1…TS-7 + TS-5b xanh ở mức SM oracle Lot 1 122+29 PASS) |
| **E2E-UI** | — | 0 | — | — | ⛔ N/A — no UI in Wave 2 |
| **SIT (Manual)** | SIT-01 to SIT-02 | 2 | Medium | ❌ Manual | PLANNED — NOT RUN (SIT-02 formal sign-off pending — ngưỡng đã SM approve 2026-12-19, QA verdict ghi tại `ac2.11-verdict-2026-12-20.md`) |
| **Total** | — | **94** | — | **92 automated (98%), 2 manual (2%)** | **6 official executions (Round A): 2 PASS + 4 PARTIAL + 0 FAIL — TEST-REPORT v1.5** |

> **v2.2 (TDD §7.6/C7 — sync Security v2.1 `11561ac2` + TDD v2.2 `99402e50`):** E2E-API-06…E2E-API-13 = 8 **tool-surface test vectors TS-1…TS-7 + TS-5b** (security-fix verification — FIX-461-01/02/03 + **SEC-461-08 CONFIRMED MAJOR** = SEC-W2-NEW-01; write-capable — `mem_ingest` poisoning + `mem_crud` delete). TS-5b (E2E-API-13) = vector `/mcp` streamable-HTTP **thiếu `X-Project-Id`** (raw-args branch `mcpServer.ts:86`) — đóng bởi edge strip thứ 2 tại `mcpServer.ts` (TDD v2.2 §5.6.2 point 4). TC-805 = **Lot 1 regression gate** — 6 suite hiện có phải xanh trước khi Lot 2 (hybrid search) bắt đầu (TDD §5.6.4: FIX-461-02 chạm shared scope chain; suite 5 `mcpServer.calltool.it.test.ts` đã có sẵn).
>
> **v1.3 (TDD v2.3 §7.7/C7 stage 2 — Lot 1.5 landed `d51755c0`/`b4d2e179`/`05a85617`):** E2E-API-14…E2E-API-19 = 6 **tool-surface test vectors TS-8…TS-13** (kb-graph WRITE/ADMIN family — SEC-461-09/10/11/12/13; FIX-461-04…08 + **Q7 REMOVE**). Test automate thật đã commit: `kb-graph-lot15-write.test.ts` (TS-8/9/10 — 6 tests) · `kb-graph-lot15-analytics.test.ts` (TS-11 — 7 tests) · `kb-graph-lot15-surface.test.ts` (TS-12/13 — 7 tests; TS-13 chạy runtime thật qua Hono route in-process + jwtAuth anonymous + OrchestrationModule dispatch). Harness `createLot15Harness` (real SqliteAdapter + GRAPH_SCHEMA + memory_audit + real GraphService + real GovernedAuditWriter). TC-806 = **Lot 1.5 regression gate** — suites cập nhật (trusted `__projectId`, retarget crosssync/merge sang service layer, analytics tách file) + Lot 1 suites không regress; phải xanh trước Lot 2 (TDD §5.6.4/§7.7). **Recount (bài học 83-vs-76):** 68 TC-numbered (67 + TC-806) + 3 PBT + 19 E2E-API (13 + 6) + 2 SIT = **92 TC**; automated = 68 + 3 + 19 = 90 (97.8% ≈ 98%), manual = 2.
>
> **v1.4 recount (TDD v2.4 §5.8/§7.8 — recount từ headings thực tế của tài liệu, verify bằng grep `^### TC-`/`^### PBT-`/`^### E2E-API-`/`^### SIT-`):** 70 TC-numbered (68 + **TC-708/TC-709** — BR16-IT mapping) + 3 PBT + 19 E2E-API + 2 SIT = **94 TC**; automated = 70 + 3 + 19 = 92 (97.9% ≈ 98%), manual = 2. TC-708 = automated vitest (pending DEV lot 2b land). TC-709 = script automate (`kb:chunk:seed:uat` + `kb:recall:uat` — alias DEV lot 2b) nhưng **execution = QA chạy guarded trên UAT** (backup trước + env guards) — đếm vào automated vì không có bước manual judgment ngoài quyết định pass/fail theo thresholds in sẵn.

**Phân bổ theo AC (11/11 coverage):**

| AC | Primary TCs | Supporting TCs |
|----|-------------|----------------|
| AC2.1 Paraphrase | TC-001, TC-010, TC-701 | E2E-API-01 |
| AC2.2 Model/dimension guard | TC-002, TC-201, TC-202, TC-203, TC-204 | TC-106, TC-403, PBT-01, TC-301 |
| AC2.3 RRF + filters fail-closed | TC-003, TC-004, TC-205 | TC-302, TC-303, TC-304, TC-404, PBT-02 |
| AC2.4 Filter-before-paging | TC-005, TC-401, TC-402 | TC-305, PBT-03 |
| AC2.5 Context packaging + labels | TC-006, TC-102, TC-206 | TC-306 |
| AC2.6 Tenant isolation **3 legs + TOOL SURFACE — TWO-LAYER** (v1.3: layer 1 read-scope Lot 1 ✅ FIXED-VERIFIED; **layer 2 WRITE/ADMIN family Lot 1.5** — SEC-461-09/10/11/12/13) | TC-007, TC-008, TC-207, TC-208, TC-704 | TC-307, TC-308, TC-405, TC-602, E2E-API-05, **E2E-API-06…E2E-API-13 (TS-1…TS-7 + TS-5b — layer 1)**, **E2E-API-14…E2E-API-19 (TS-8…TS-13 — layer 2 write/admin)**, **TC-805 (Lot 1 gate)**, **TC-806 (Lot 1.5 gate)**, **TC-708 (BR16-IT-1/2 — write-path stamp `project_id` — v2.4 §5.8.1 — enabler predicate end-to-end rows mới)** |
| AC2.7 Tool-description sync | TC-009, TC-310 | E2E-API-03, E2E-API-04 |
| AC2.8 Explicit zero-result | TC-209, TC-101 | TC-309, E2E-API-02 |
| AC2.9 Dual-engine parity | TC-702, TC-703, TC-105 | TC-008, TC-311 |
| AC2.10 Degrade KÈM LOG | TC-210, TC-211, TC-104 | TC-308, TC-605, SIT-01 |
| AC2.11 Unit/integration + recall | TC-705, TC-706, **TC-709 (BR16-IT-3 — UAT official recall gate run — v2.4 §5.8.3)** | SIT-02; vectors **TS-1…TS-7 + TS-5b + TS-8…TS-13** (TDD v2.3 §9 — C7 stage 2 obligation) |

---

## 1. Functional Test Cases — Happy Path (TC-001 to TC-010)

### TC-001: Paraphrase Semantic Search — Before/After Automated Test

| Field | Value |
|-------|-------|
| **ID** | TC-001 |
| **Priority** | High |
| **Type** | Functional — Integration (IT) |
| **Requirement** | AC2.1; BRD §2.3 UC-W2-01; FSD §10.1 TC-12; IC-42, IC-45; TDD §5.1.2/§5.1.5/§7.2; BR-W2-04/05 |
| **Preconditions** | Wave 2 DEV xong (package `engine/hybrid/` tồn tại); corpus seed UAT sẵn sàng từ `test-data/paraphrase-questions.csv` (22 câu + gold labels); migration 020 applied UAT; embedding model ONNX `Xenova/paraphrase-multilingual-MiniLM-L12-v2` hoạt động; baseline build (pre-Wave 2, FTS-only) ghi nhận được kết quả để đối chứng |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy bộ 22 câu hỏi paraphrase tiếng Việt trên **baseline build (FTS-only)** — lưu transcript lần 1 | Với các câu không trùng từ khoá (cột `keyword_overlap = none` trong CSV), baseline trả rỗng/miss — ghi nhận số miss làm đối chứng "before" |
| 2 | Chạy cùng bộ câu trên **Wave 2 build (hybrid)** qua `HybridSearchService`/`mem_search` dispatcher với project context hợp lệ — lưu transcript lần 2 | Mỗi câu trả kết quả có gold chunk (theo cột `expected_gold_chunk`) trong top-k; `degraded: false` |
| 3 | So sánh 2 transcript: đếm số câu baseline miss mà hybrid retrieve được | Test tự động chứng minh before/after: hybrid retrieve ≥ số câu đã thống nhất (liên kết recall gate TC-705); cả 2 transcript lưu evidence `ac2.1-paraphrase-before-after.test-report.txt` |
| 4 | Verify kết quả hybrid có thứ tự RRF + composite score và nhãn nguồn | Ranking theo `finalScore = fusedScore × compositeScore`; mỗi kết quả kèm source label (file + page/heading + chunk id) |

**Test Data:** `documents/SA4E-461/test-data/paraphrase-questions.csv` — 22 câu tiếng Việt paraphrase, gold labels (target file + chunk), cột `doc_key_terms` để audit keyword-overlap. Project context: `proj-sa4e461-a` qua `X-Project-Id`.
**Postconditions:** 2 transcript lưu tại reserved evidence path `documents/SA4E-461/evidence/ac2.1-paraphrase-before-after.test-report.txt` (RESERVATION — chưa tồn tại tại thời điểm planning). Corpus UAT không đổi.

---

### TC-002: Query Embed Guard — Happy Path (Contract Match Accepted)

| Field | Value |
|-------|-------|
| **ID** | TC-002 |
| **Priority** | High |
| **Type** | Functional — Unit (UT) |
| **Requirement** | AC2.2; BRD §2.4 BR-W2-02; FSD IC-41; TDD §5.1.1 |
| **Preconditions** | `QueryEmbedGuard.ts` tồn tại (TDD §5.3); `EmbeddingService.generateEmbeddingDetailed` hoạt động; model contract index = `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384-dim, ONNX |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Embed query text hợp lệ bằng `EmbeddingService.generateEmbeddingDetailed` | Trả `{vector, modelId}`; `modelId = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'`; `vector.length = 384`; `backend_kind = 'onnx'` |
| 2 | passed qua `QueryEmbedGuard` | Guard ACCEPT: query vector được trả về cho vector leg; KHÔNG sinh log reject |
| 3 | Verify log sink không có event `QUERY_EMBED_GUARD_REJECT` cho thao tác này | 0 log reject — happy path không bị fail-closed nhầm |

**Test Data:** Query: `"quy trình triển khai backend như thế nào?"` (bất kỳ query hợp lệ); model contract: `Xenova/paraphrase-multilingual-MiniLM-L12-v2`; dimension: 384.
**Postconditions:** Query vector sẵn sàng cho vector leg; không trạng thái lỗi.

---

### TC-003: Vector Leg — Cosine Similarity Ranking trên Chunk Vectors

| Field | Value |
|-------|-------|
| **ID** | TC-003 |
| **Priority** | High |
| **Type** | Functional — Unit (UT) |
| **Requirement** | AC2.1/AC2.3; FSD IC-42; TDD §5.1.2; BR-W2-13 (brute-force MVP) |
| **Preconditions** | `VectorLeg.ts` tồn tại; bảng `knowledge_chunk_vector` có vectors 384-dim của project test (migration 020 applied); query vector hợp lệ (TC-002) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy VectorLeg với query vector + project context `proj-sa4e461-a` | Query SQL candidate có `WHERE kcv.project_id = 'proj-sa4e461-a'` (predicate fail-closed — IC-01/IC-02); brute-force exact cosine (không ANN) |
| 2 | Verify kết quả trả về | Ranked list `chunk_id` theo cosine similarity giảm dần; chỉ chunk của project A; overfetch size = limit × OVERFETCH (§5.1.6) |
| 3 | Verify dimension guard double-defense: đưa query vector 384-dim sai không gian (vd vector zeros) | Không crash; similarity tính đúng công thức; nếu vector ≠ 384 → `EMBEDDING_DIMENSION_MISMATCH` raise lên trên (guard IC-41 đã chặn trước — double-defense) |

**Test Data:** Corpus seed `isolation-fixtures.csv` (Project A: 50 vectors); query vector: embedding thật của `"cách khôi phục dữ liệu khi nâng cấp lỗi"` bằng model contract.
**Postconditions:** Ranked candidates sẵn sàng cho fusion; không side-effect lên DB.

---

### TC-004: RRF Fusion — Golden Ranking (RRF_K=60 + Composite Preserved)

| Field | Value |
|-------|-------|
| **ID** | TC-004 |
| **Priority** | High |
| **Type** | Functional — Unit (UT) |
| **Requirement** | AC2.3; BRD §2.4 BR-W2-04/05; FSD IC-45, S-13; TDD §5.1.5; BRD WR-2 |
| **Preconditions** | Golden-ranking fixture: 3 ranked lists giả lập (BM25 → `'lexical'`, vector → `'vector'`, graph → `'graph'`) với chunk_id đã biết + entry có composite score tính được (Temporal/Confidence/Superseded/Outcome) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fusion 3 lists qua `fuseRankedList` (reuse `retrieval-types.ts:126-142` — KHÔNG re-implement) với RRF_K import từ hằng số export (`:124`) | Fused ranking đúng công thức `score = Σ 1/(60 + rank_i)` trên từng source; key fusion là `chunk_id` |
| 2 | Attach composite score: `finalScore = fusedScore × compositeScore` cho mỗi ứng viên resolve được về `KnowledgeEntry` | Cả hai thành phần governed còn hiệu lực; composite KHÔNG bị RRF thay thế; entry không map được entry → loại khỏi fusion + log debug có đếm |
| 3 | Verify tie tolerance: 2 ứng viên có `|ΔfinalScore| < 1e-6` | Tie-break `chunk_id ASC` — deterministic, không flaky |
| 4 | Verify RRF_K không đổi: gọi fusion 2 lần với request params khác nhau | RRF_K luôn = 60 (governed constant — không per-request override) |
| 5 | Verify lỗi fusion (đưa input malformed) | Throw — fail loudly, không swallow (IC-45) |

**Test Data:** Golden fixture trong `filter-cases.csv` (cột ranking expectation) + entry fixture có `composite_score` known values. RRF_K = 60.
**Postconditions:** Golden ranking document làm chuẩn cho parity test (TC-702) và PBT-02.

---

### TC-005: Filter-Before-Paging — Page Đủ Dữ Liệu (Anti-Starvation Happy Path)

| Field | Value |
|-------|-------|
| **ID** | TC-005 |
| **Priority** | High |
| **Type** | Functional — Unit (UT) |
| **Requirement** | AC2.4; BRD §2.4 BR-W2-06; FSD §10.1 TC-14; IC-47; TDD §5.1.6 point 4; pattern `symbol-search.ts:90-98` |
| **Preconditions** | `HybridFilterPipeline.ts` tồn tại; corpus seed có ≥ 100 chunks với filter variety (type/tier/tags) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Request page đầu (page=1, limit=10) với filter `type=CONTEXT` giữ ~50% corpus | Page trả đủ 10 kết quả (corpus đủ); mọi kết quả khớp filter |
| 2 | Spy thứ tự thao tác: filter áp dụng TRƯỚC slice page | Filters áp trên TOÀN BỘ fused candidate set trước khi slice — thứ tự đúng (đổi thứ tự = vi phạm contract) |
| 3 | Verify anti-starvation loop: `n = filtered ? need × OVERFETCH : need`; lặp (rank → filter) đến khi đủ hoặc exhaust | Kết quả trả về đúng need hoặc `exhausted` flag khi candidates hết; không page rỗng khi còn kết quả khớp filter |

**Test Data:** `filter-cases.csv` rows FC-01…FC-09 (9 loại filter) + FC-10 (anti-starvation 3%); corpus: seed Project A 100 chunks.
**Postconditions:** Paging behavior chuẩn hoá; làm basis cho TC-401/TC-402/PBT-03.

---

### TC-006: Context Packaging — 100% Segment Có Nhãn Nguồn + Budget Respect

| Field | Value |
|-------|-------|
| **ID** | TC-006 |
| **Priority** | High |
| **Type** | Functional — Unit (UT) |
| **Requirement** | AC2.5; BRD §2.3 UC-W2-04; FSD IC-48, §6.4; TDD §5.1.7; BR-W2-07 |
| **Preconditions** | `ContextPackager.ts` tồn tại; ranked results có chunk metadata đầy đủ (`source_file_path`, `page`, `heading_path`, `id`); `BudgetAllocator` + `TokenBudgetManager` shipped (reuse) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pack ranked results (vd 20 chunks) với `maxTokens` rộng | Packaged context trong budget; MỖI segment có shape `{content, disclosure_level, source: {source_file, page_or_heading, chunk_id}}` |
| 2 | Đếm segment thiếu nhãn | 0 segment thiếu nhãn (100% có nhãn đầy đủ — BR-W2-07); nhãn lấy từ `knowledge_chunk` (010 DDL `:35`) |
| 3 | Verify mapping adapter: `content` = chunk body (masked), `file` = `source_file_path`, disclosure qua `allocator.allocate` | Disclosure logic thuộc `BudgetAllocator` — CẤM viết lại; adapter chỉ map shape `MergedResult` |

**Test Data:** Corpus seed Project A (20 chunks có đầy đủ metadata nguồn); maxTokens: 4000 (rộng).
**Postconditions:** Packaged context + manifest sẵn sàng làm đầu vào Phase 3 citations (SA4E-462 — ngoài scope).

---

### TC-007: Two-Project Isolation — SQLite (C4 Gate, 3 Legs)

| Field | Value |
|-------|-------|
| **ID** | TC-007 |
| **Priority** | High |
| **Type** | Functional — Integration (IT, SQLite engine) |
| **Requirement** | AC2.6; BRD §1.4 C4; FSD §6.2 TC-01, §7.1 S-11/S-12/S-13; IC-13, IC-43, IC-44; TDD §7.2 K10; pattern `SA4E-331-CrossProjectIsolation.test.ts` |
| **Preconditions** | `SA4E-461-TwoProjectIsolation.test.ts` (K10) tồn tại; SQLite temp DB qua `sa4e-testkit` `makeTempDb`; Project A (`proj-sa4e461-a`) + Project B (`proj-sa4e461-b`) seeded 50 distinct vectors/entries/graph nodes mỗi project (fixture `isolation-fixtures.csv`); migration 020 schema applied (SQLite leg — column-probe + backfill) |
| **Execution Status** | **EXECUTED — PARTIAL (Round A 2026-12-20)**: K10 test-stack leg **PASS** — suite 8/8 tests, exit 0, 3 legs × 2 engines (SQLite in-memory + PostgreSQL `sa4e_db_test`@5433, migration 020) — `evidence/qa-oracle-k10-two-project-2026-12-20.log` (HEAD `adde964a`). Gap: UAT-level two-project `mem_search` leg **NOT RUN — R16** (verdict file §5); dedicated transcript evidence (reserved `ac2.6-tenant-isolation-3legs.test-report.txt`) chưa sản xuất; C4 sign-off pending |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed Project A + B: 50 vectors + 50 entries + graph nodes riêng biệt, content disjoint (A chứa `"nội dung bí mật A-xx"`, B chứa `"nội dung bí mật B-xx"`) | Seed thành công; lỗi seed fail test trước mọi assertion |
| 2 | **Vector leg:** read với ProjectContext `{projectId: 'proj-sa4e461-a', userId: 'test-user-a'}` (xây từ `X-Project-Id`/`pid` — KHÔNG phải JWT claim project_id) | Chỉ trả vector project A; `filter(v => v.project_id === 'proj-sa4e461-b').length === 0` |
| 3 | **BM25 leg:** `mem_search` query lexical `"nội dung bí mật"` với cùng ProjectContext A | Chỉ entry project A xuất hiện; 0 entry project B (S-11 — predicate bắt buộc trước FTS) |
| 4 | **Graph leg:** `kb_graph_query` với cùng ProjectContext A | Chỉ node/edge project A; 0 node project B (S-12 — `project_id` mandatory trên `graph_nodes`) |
| 5 | Đọc với ProjectContext B: lặp lại bước 2–4 | Đối xứng: chỉ project B; 0 cross-project |
| 6 | Aggregate: đếm cross-tenant findings trên cả 3 legs | **0 cross-tenant findings** (M4); test PASS iff 0 — fail nếu predicate bị bỏ ở bất kỳ leg nào |

**Test Data:** `isolation-fixtures.csv` rows FIX-A-*/FIX-B-* (engine=sqlite); Project A: `proj-sa4e461-a`/`test-user-a`; Project B: `proj-sa4e461-b`/`test-user-b`; 50 vectors/project; query vector + query text từ CSV.
**Postconditions:** Evidence transcript SQLite → reserved path `documents/SA4E-461/evidence/ac2.6-tenant-isolation-3legs.test-report.txt` (RESERVATION). Temp DB đóng sạch sau test.

---

### TC-008: Two-Project Isolation — PostgreSQL (C4 Gate, 3 Legs)

| Field | Value |
|-------|-------|
| **ID** | TC-008 |
| **Priority** | High |
| **Type** | Functional — Integration (IT, PostgreSQL engine) |
| **Requirement** | AC2.6 + AC2.9; FSD §6.2 TC-02; IC-14; BRD WR-7; BR-W2-01/07 (v1.x = dual-engine isolation) |
| **Preconditions** | Test stack PostgreSQL chạy qua `npm run db:test:up` (project `sa4e-test` — ⛔ KHÔNG `down -v`/`volume rm` — guardrail SA4E-335); migration 020 applied PG leg (TDD §4.2: ADD COLUMN nullable → backfill → SET NOT NULL → index); cùng corpus seed TC-007 |
| **Execution Status** | **EXECUTED — PARTIAL (Round A 2026-12-20)**: K10 test-stack PostgreSQL leg **PASS** — cùng suite 8/8 tests, exit 0, migration 020 applied trên `sa4e_db_test`@5433 — `evidence/qa-oracle-k10-two-project-2026-12-20.log`. Dual-engine verdict: **cả 2 engines pass** (SQLite in-memory + PG test stack). Gap: UAT-level two-project leg **NOT RUN — R16**; dedicated transcript (reserved path) chưa sản xuất; C4 sign-off pending |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Seed cùng corpus Project A + B trên PostgreSQL (50 vectors/project) | Seed thành công |
| 2 | Lặp lại toàn bộ bước 2–6 của TC-007 trên PostgreSQL (3 legs × 2 chiều đọc) | Cùng kết quả: 0 cross-tenant findings trên mọi leg |
| 3 | Verify cả 2 engines cùng pass: ghép verdict TC-007 (SQLite) + TC-008 (PG) | **Cả 2 engines pass** — một engine pass còn engine kia fail = FAIL (AC2.9, BR-W2-01 v2.0); M6 (isolation test pass both engines) = 100% |
| 4 | Đo tổng thời gian thực thi isolation test (cả 2 engines) | < 60 giây (PF-4, FSD §8.1) — xem TC-707 |

**Test Data:** Cùng `isolation-fixtures.csv` (engine=postgres); kết nối test compose (`backend/docker-compose.test.yml`).
**Postconditions:** Evidence transcript PostgreSQL → cùng reserved evidence path TC-007 (2 transcripts trong 1 file). Test stack giữ nguyên (KHÔNG down -v).

---

### TC-009: kb_graph_query — Ranked Results (Visible Ordering)

| Field | Value |
|-------|-------|
| **ID** | TC-009 |
| **Priority** | High |
| **Type** | Functional — Unit (UT) |
| **Requirement** | AC2.7; BRD §2.4 BR-W2-11; FSD IC-50; TDD §5.1.4 (ranking design: token-overlap score) |
| **Preconditions** | `graph-queries.ts` đã sửa (Wave 2): `project_id` mandatory + in-app ranking (Step A candidate fetch LIKE-based bắt buộc project filter, Step B token-overlap score); graph_nodes seed có label đa dạng |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query `"khôi phục migration"` trên graph có nodes label liên quan/không liên quan | Results trả về CÓ thứ tự ranking nhìn thấy được: token-overlap score `|queryTokens ∩ labelTokens| / |queryTokens|` giảm dần |
| 2 | Verify tie-break deterministic: exact label match trước → label length tăng dần → id ASC | Thứ tự deterministic giữa 2 lần chạy và giữa 2 engines (parity assertions) |
| 3 | Verify LIKE-based không-ranking cũ (`ORDER BY label ASC` thuần) không còn là hành vi trả về | Kết quả phản ánh ranking, không phải alphabetical thuần |
| 4 | Verify query không có project context | `1=0`/refuse — không bao giờ chạy graph query không filter (S-12) |

**Test Data:** Graph nodes seed: `"Quy trình khôi phục phiên bản"` (exact-ish match), `"Khôi phục dữ liệu sau sự cố"`, `"Hướng dẫn migration 020"`, node không liên quan. Query: `"khôi phục migration"`.
**Postconditions:** Ranking behavior chuẩn hoá; description tool cập nhật đồng bộ (TC-310).

---

### TC-010: mem_search Hybrid qua Dispatcher — Paraphrase Trả Results Có Nhãn

| Field | Value |
|-------|-------|
| **ID** | TC-010 |
| **Priority** | High |
| **Type** | Functional — Integration (IT, in-process dispatcher) |
| **Requirement** | AC2.1 + AC2.5; FSD IC-42/IC-45/IC-48; TDD §5.1; pattern `SA4E-331-CrossProjectIsolation.test.ts` (`handleSearch`) |
| **Preconditions** | `dispatchers/search.ts` đã wire `HybridSearchService` (Wave 2); corpus seed UAT/local; project context hợp lệ `{userId, projectId}` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Gọi `handleSearch(engine, {userId: 'test-user-a', projectId: 'proj-sa4e461-a'}, {query: <câu paraphrase từ CSV>, limit: 10})` | Trả kết quả có gold chunk trong top-10 (câu paraphrase có gold label reachable) |
| 2 | Verify shape kết quả: ranked + source labels + `degraded: false` | Mỗi result kèm nhãn nguồn; degraded flag = false (vector leg sống) |
| 3 | Verify audit row sinh ra (B-22): operation + project + non-null actor | Audit row qua `writeGovernedAudit` (`dispatchers/search.ts:44-50`) — actor non-null |
| 4 | Regression: query lexical trùng từ khoá vẫn hoạt động (không phá hành vi cũ) | BM25 leg trả kết quả như trước — hybrid additive |

**Test Data:** `paraphrase-questions.csv` PQ-01…PQ-22 (chọn 5 câu có gold label chắc chắn); projectId `proj-sa4e461-a`.
**Postconditions:** Audit rows ghi vào test DB (đóng theo temp db); không đổi corpus.

---

## 2. Functional Test Cases — Alternative Flows (TC-101 to TC-106)

### TC-101: Zero-Result Hợp Lệ — Có Project Context, Corpus Rỗng

| Field | Value |
|-------|-------|
| **ID** | TC-101 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow (UT) |
| **Requirement** | AC2.8 (phân biệt); FSD IC-52; TDD §5.1.9 point 2 |
| **Preconditions** | Project context hợp lệ (`proj-sa4e461-empty`); project này KHÔNG có chunk/entry nào |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `mem_search` query bất kỳ với project context hợp lệ của project rỗng | `results = []`, `error = null` — zero-result HỢP lệ |
| 2 | So sánh với TC-209 (thiếu project context) | Hành vi KHÁC NHAU rõ ràng: TC-101 = empty hợp lệ; TC-209 = `PROJECT_CONTEXT_REQUIRED` error — caller phân biệt được 2 trường hợp |

**Test Data:** Project rỗng `proj-sa4e461-empty` (seed 0 rows); query `"bất kỳ câu hỏi nào"`.
**Postconditions:** Không trạng thái lỗi; audit row vẫn ghi (operation + project + actor).

---

### TC-102: Progressive Disclosure — Budget Thắt Dần (full → signature → reference)

| Field | Value |
|-------|-------|
| **ID** | TC-102 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow (UT) |
| **Requirement** | AC2.5; FSD IC-48; TDD §5.1.7 point 2; `budget-allocator.ts:18-61` (downgrade `:48-52`) |
| **Preconditions** | Corpus 20 chunks (~10k tokens tổng); `maxTokens` thắt dần: 8000 → 4000 → 1000 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pack với maxTokens=8000 | Đa số segment `disclosure_level: 'full'`; tổng tokens ≤ 8000 |
| 2 | Pack với maxTokens=4000 | Một số segment xuống `'signature'`; KHÔNG cắt cụt không nhãn; tổng ≤ 4000 |
| 3 | Pack với maxTokens=1000 | Segment còn lại `'reference'` hoặc excluded có manifest entry (`BUDGET_EXHAUSTED`/`TOKEN_BUDGET`); 100% segment included có nhãn |

**Test Data:** Corpus seed Project A; budgets: 8000/4000/1000 tokens.
**Postconditions:** Manifest records mọi exclusion với reason — visible, không silent.

---

### TC-103: Graph Leg Thường Trực + Pega Fallback Additive Regression

| Field | Value |
|-------|-------|
| **ID** | TC-103 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow (IT) |
| **Requirement** | AC2.3/AC2.7; FSD IC-54; TDD §5.1.4 point 4; BRD WR-6 |
| **Preconditions** | GraphLeg là leg thường trực của hybrid (mọi query, không chỉ Pega/0-hit); `graph-fallback.ts` PEGA_PATTERNS giữ nguyên |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query KHÔNG phải Pega-pattern (vd `"cách xử lý sự cố mạng"`) | GraphLeg vẫn chạy (thường trực) và cho ứng viên graph vào fusion nếu có |
| 2 | Query Pega-pattern (vd `"Activity Assign-:GetActionsListForWorkList"`) với 0 hit BM25/vector | Graph fallback path cũ vẫn hoạt động additive — hành vi hiện hữu không đổi |
| 3 | Verify fallback mở rộng KHÔNG bỏ project filter | Mọi graph query (fallback hoặc thường trực) đều có `project_id = ?` bắt buộc (S-12) |

**Test Data:** Query Pega từ `graph-fallback.test.ts` fixture hiện có; query non-Pega bất kỳ.
**Postconditions:** Hành vi Pega giữ nguyên (regression) — đối chiếu TC-801.

---

### TC-104: Degrade Response Shape — `degraded: true` + `degrade_reason`

| Field | Value |
|-------|-------|
| **ID** | TC-104 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow (UT) |
| **Requirement** | AC2.10; FSD IC-55, §9.1; TDD §5.1.12 point 4; FSD TC-11 (envelope) |
| **Preconditions** | VectorLeg inject lỗi (throw); BM25 + graph legs hoạt động |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Hybrid search với VectorLeg throw | Response shape: `{ data: { results, degraded: true, degrade_reason }, error: null }` — caller biết đã degrade; KHÔNG trả nguyên trạng lỗi vector cho user |
| 2 | Verify `results` chỉ từ BM25 + graph (lexical-only fusion, RRF_K=60) | Fusion trên leg còn chạy được; filters vẫn fail-closed |
| 3 | Verify envelope format `{data, error}` preserved trên cả 2 nhánh success/failure | IC-36…IC-40 envelope discipline |

**Test Data:** `degrade-cases.csv` DG-01 (exception injection).
**Postconditions:** Log entry degrade tồn tại (assert chi tiết tại TC-210).

---

### TC-105: BM25 Leg Error — Surfaced, Không Nuốt (leg_errors metadata)

| Field | Value |
|-------|-------|
| **ID** | TC-105 |
| **Priority** | High |
| **Type** | Functional — Alternative Flow (UT) |
| **Requirement** | AC2.9 + AC2.10; FSD IC-53/IC-55; TDD §5.1.3 point 3, §5.1.12 point 5; BR-W2-12 |
| **Preconditions** | Bm25Leg inject lỗi (FTS fail); vector + graph legs hoạt động |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Hybrid search với Bm25Leg throw | `logger.error` cấu trúc `HYBRID_LEG_ERROR` + response metadata `leg_errors: [{leg: 'bm25', reason}]` — lỗi surfaced, KHÔNG phải `return []` im lặng |
| 2 | Verify fusion chạy trên leg còn lại (vector + graph) | Results từ 2 leg còn lại; ranking hợp lý |
| 3 | Verify hành vi cũ `console.warn + return []` không còn là hành vi hybrid path | Return `[]` im lặng = vi phạm parity (AC2.9) |

**Test Data:** `degrade-cases.csv` DG-04.
**Postconditions:** Lỗi nhìn thấy được trong metadata + log — ops điều tra được.

---

### TC-106: Stored Vector Hỏng — Skip CÓ LOG, Leg Tiếp tục

| Field | Value |
|-------|-------|
| **ID** | TC-106 |
| **Priority** | Medium |
| **Type** | Functional — Alternative Flow (UT) |
| **Requirement** | AC2.2/AC2.10; FSD IC-42 point 4; pattern `snapshot-retrieval.ts:122-127` (`hasExpectedSize`) |
| **Preconditions** | Corpus có 1 vector row bị hỏng: `byteLength ≠ 384×4 = 1536` (vd 800 bytes) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy VectorLeg trên corpus có vector hỏng | Row hỏng được SKIP + `logger.warn({chunkId, bytes, expectedBytes}, ...)` — đúng pattern snapshot-retrieval |
| 2 | Verify các vector hợp lệ khác vẫn được tính điểm | Leg KHÔNG crash; kết quả từ các row hợp lệ |
| 3 | Verify không truncate, không trả điểm sai cho row hỏng | Row hỏng không xuất hiện trong kết quả |

**Test Data:** `model-mismatch-cases.csv` MM-08 (corrupt vector 800 bytes); corpus 10 vectors (1 hỏng + 9 hợp lệ).
**Postconditions:** Skip được ghi log; leg tiếp tục phục vụ.

---

## 3. Functional Test Cases — Exception/Error Flows (TC-201 to TC-212)

### TC-201: Model Mismatch — EMBEDDING_MODEL_MISMATCH + Log, Terminal

| Field | Value |
|-------|-------|
| **ID** | TC-201 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.2; FSD §10.1 TC-18, §9.1; IC-41; TDD §5.1.1; BR-W2-02 |
| **Preconditions** | QueryEmbedGuard hoạt động; model contract index = `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query embed trả `modelId` khác contract (vd `Xenova/all-MiniLM-L6-v2`) — giả lập bằng stub EmbeddingService | Guard REJECT: envelope error `{ data: null, error: { code: 'EMBEDDING_MODEL_MISMATCH', message } }` |
| 2 | Verify log event `QUERY_EMBED_GUARD_REJECT` (mức error, pino) | Log entry cấu trúc có đủ fields: `operation, reason, timestamp, actor (B-22), project_id` |
| 3 | Verify KHÔNG trả điểm similarity | Query terminal — không leg nào chạy; không kết quả nào trả về |
| 4 | Verify KHÔNG có silent re-embed bằng model khác | Không đường dẫn nào im lặng embed lại bằng model khác (mọi đường im lặng = vi phạm) |

**Test Data:** `model-mismatch-cases.csv` MM-02; stub model `Xenova/all-MiniLM-L6-v2`, 384-dim.
**Postconditions:** Log sink có 1 reject entry; hệ thống stable cho query kế tiếp.

---

### TC-202: Dimension Mismatch — EMBEDDING_DIMENSION_MISMATCH + Log

| Field | Value |
|-------|-------|
| **ID** | TC-202 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.2; FSD §9.1; IC-41; TDD §5.1.1 point 2 (`EMBEDDING_DIMENSIONS = 384` — `bytea-to-vector.ts:13`) |
| **Preconditions** | QueryEmbedGuard hoạt động; model identity KHỚP contract nhưng dimension khác 384 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query embed trả vector 256-dim với modelId đúng contract | Guard REJECT: `EMBEDDING_DIMENSION_MISMATCH` envelope error |
| 2 | Verify log `QUERY_EMBED_GUARD_REJECT` với reason dimension | Log entry đầy đủ fields cấu trúc |
| 3 | Verify không trả điểm, không crash | Terminal cho query đó; dịch vụ sống |

**Test Data:** `model-mismatch-cases.csv` MM-03 (256-dim), MM-06 (385-dim).
**Postconditions:** Như TC-201.

---

### TC-203: Hash-Fallback Reject — ONNX Degrade Query-Time KHÔNG Được Im Lặng

| Field | Value |
|-------|-------|
| **ID** | TC-203 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.2; TDD §5.1.1 point 2 (quyết định SA làm rõ ONNX-degrade); `provenance.ts:26` (`sin-hash-fallback`); `EmbeddingService.ts:81-88` |
| **Preconditions** | Stub EmbeddingService mô phỏng ONNX fail lúc query-time → degrade sang hash vector |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query-time: ONNX fail → `generateEmbeddingDetailed` trả modelId `sin-hash-fallback` | Guard REJECT: `EMBEDDING_MODEL_MISMATCH` — hash vector KHÔNG cùng không gian với vector index |
| 2 | Verify log reject có reason mô tả hash-fallback | `QUERY_EMBED_GUARD_REJECT` + reason ghi rõ |
| 3 | Verify user KHÔNG nhận kết quả similarity từ hash vector | "Không trả kết quả sai" (tinh thần AC2.2) — terminal |

**Test Data:** `model-mismatch-cases.csv` MM-04.
**Postconditions:** Không kết quả sai lọt ra; log ghi đầy đủ.

---

### TC-204: backend_kind ≠ onnx — Không Admissible

| Field | Value |
|-------|-------|
| **ID** | TC-204 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.2; TDD §5.1.1 point 2 (invariant 010 DDL `ck_knowledge_chunk_vector_backend`) |
| **Preconditions** | Kết quả embed có `backend_kind = 'hash'` (không phải onnx) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Đưa kết quả embed `backend_kind='hash'` qua guard | Không admissible → reject + log (cùng envelope TC-201/203) |
| 2 | Verify invariant DB: chỉ row `backend_kind='onnx'` mới được hybrid path tiêu thụ | Candidate query của VectorLeg chỉ nhận onnx rows |

**Test Data:** `model-mismatch-cases.csv` MM-05.
**Postconditions:** Không vector non-onnx lọt vào ranking.

---

### TC-205: Malformed Filter Params — INVALID_FILTER

| Field | Value |
|-------|-------|
| **ID** | TC-205 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.3; FSD IC-46; TDD §5.1.6 point 3, §5.4 |
| **Preconditions** | HybridFilterPipeline hoạt động; project context hợp lệ |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Gửi filter params malformed (vd `tags` sai kiểu, `tier` giá trị không hợp lệ) | `INVALID_FILTER` envelope error — không partial results |
| 2 | Verify scope/project fail KHÔNG bị trộn vào INVALID_FILTER | scope/project fail → `ISOLATION_VIOLATION` (riệt mạch lỗi rõ ràng — TDD §5.4) |

**Test Data:** `filter-cases.csv` FC-11 (malformed tags), FC-12 (invalid tier value).
**Postconditions:** Error rõ ràng; không dữ liệu lọt ra.

---

### TC-206: Chunk Thiếu Metadata Nguồn — Excluded CÓ Manifest, Không Silent Include

| Field | Value |
|-------|-------|
| **ID** | TC-206 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.5; FSD IC-48; TDD §5.1.7 point 5 (SA decision: LOẠI TRỪ CÓ GHI NHẬN) |
| **Preconditions** | Corpus có 1 chunk thiếu `source_file_path` (metadata nguồn không đầy đủ) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pack context với chunk thiếu metadata nguồn | Chunk bị LOẠI TRỪ khỏi packaged segments (không best-effort include — vi phạm trực tiếp AC2.5 "100% segment có nhãn") |
| 2 | Verify manifest có entry exclusion với reason `MISSING_SOURCE_METADATA` | Exclusion visible, không silent |
| 3 | Verify các segment còn lại vẫn 100% có nhãn | BR-W2-07 giữ nguyên |

**Test Data:** Corpus 10 chunks, 1 chunk `source_file_path = NULL`.
**Postconditions:** Manifest phản ánh đầy đủ exclusion.

---

### TC-207: Thiếu Project Context — PROJECT_CONTEXT_REQUIRED (tool) / 403 ISOLATION_VIOLATION (route)

| Field | Value |
|-------|-------|
| **ID** | TC-207 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT + E2E-API) |
| **Requirement** | AC2.6 + AC2.8; FSD §10.1 TC-05, §9.1; IC-04, IC-21, IC-52; S-4; TDD §6.1 point 3; DISC-M4 vocabulary |
| **Preconditions** | Request không có project context: header `X-Project-Id` trống + KHÔNG có claim `pid` trong JWT (JWT hợp lệ cho authn — đây là authz failure, không phải authn) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **Tool path:** gọi `mem_search` không có project context | `PROJECT_CONTEXT_REQUIRED` — error rõ ràng của caller; predicate `1=0` fail-closed; 0 rows |
| 2 | **Route path:** gọi route vector-read không có project context | 403 Forbidden + `ISOLATION_VIOLATION` — authorization failure, KHÔNG phải 401 (401 chỉ cho missing/invalid JWT — `jwt-auth.ts:108-113`) |
| 3 | Verify `jwtAuth` shipped KHÔNG tự 403 khi thiếu project (commit context rỗng — `jwt-auth.ts:97-106`) — fail-closed thuộc predicate layer | Wave 2 wiring: predicate layer + filter pipeline chịu trách nhiệm fail-closed (IC-04) |
| 4 | Verify missing JWT (khác trường hợp) → 401 UNAUTHORIZED | Phân biệt authn (401) vs authz (403/PROJECT_CONTEXT_REQUIRED) đúng S-3/S-4 |

**Test Data:** `isolation-fixtures.csv` FIX-NOCTX-01/02; JWT hợp lệ `sub`/`wid` nhưng thiếu `pid` + thiếu header `X-Project-Id`.
**Postconditions:** 0 dữ liệu lọt ra; audit ghi refusal (B-22 — actor + project attempt state, không reveal internal — S-10).

---

### TC-208: Cross-Project Read — 403 ISOLATION_VIOLATION, Không Partial, Không Admin Exception

| Field | Value |
|-------|-------|
| **ID** | TC-208 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (IT + E2E-API) |
| **Requirement** | AC2.6; FSD §10.1 TC-08, §9.1; IC-05, IC-06, S-5/S-6/S-8/S-9; TDD §6.5 (DISC-M2: KHÔNG implement admin exception); BR-W2-15 v2.0 |
| **Preconditions** | Project A + B seeded (TC-007 corpus); caller A cố tình đọc tài nguyên B (vd gọi route với resource id của B, hoặc tool call với query nhắm entry B) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Caller A đọc entry/vector của B qua tool path | `ISOLATION_VIOLATION` — message "Project context required or project mismatch. Required project_id: {required}, found: {found}" — không reveal internal details (S-10) |
| 2 | Caller A đọc qua route path (resource id của B) | 403 Forbidden + `ISOLATION_VIOLATION`; **0 rows, không partial results** (S-9) |
| 3 | Verify KHÔNG có admin exception trong Wave 2: kể cả caller "admin" (không tồn tại role claim — DISC-M2) vẫn 403 | Mọi cross-project read: 403 — TDD §6.5; IC-10/R-16/S-8 |
| 4 | Verify audit ghi attempt cross-project (actor + project) | Attribution B-22; M8 (cross-project denial 100%) |

**Test Data:** `isolation-fixtures.csv` FIX-CROSS-01/02/03; resource id của Project B truy cập bằng context Project A.
**Postconditions:** 0 cross-tenant data; audit trail đầy đủ.

---

### TC-209: Explicit Zero-Result — Thay "No Knowledge Found" Im Lặng

| Field | Value |
|-------|-------|
| **ID** | TC-209 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT + E2E-API) |
| **Requirement** | AC2.8; FSD §10.1 TC-19, §9.1; IC-52; TDD §5.1.9; DISC-M1 (anchor thật `dispatchers/search.ts:24`); BR-W2-09 |
| **Preconditions** | Code hiện tại: `dispatchers/search.ts:24` — `if (!scopeCtx?.projectId) return 'No knowledge found for "${query}"';` (v2.0 ghi `:23` — line thật `:24`, DISC-M1). Wave 2 phải sửa hành vi này |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `mem_search` call KHÔNG có project context (project_id thiếu trong context) | Error có cấu trúc: `{ data: null, error: { code: 'PROJECT_CONTEXT_REQUIRED', message: 'Project context required — authenticated project_id/scope missing. This is a caller error, not an empty result set.' } }` |
| 2 | Verify KHÔNG còn trả chuỗi `'No knowledge found for "..."'` cho trường hợp này | Chuỗi im lặng cũ không còn là hành vi path này |
| 3 | Phân biệt với TC-101: có project context + corpus rỗng → `results=[], error=null` | 2 hành vi phân biệt rõ — caller không nhầm "thiếu context" với "không có gì" |
| 4 | Verify audit ghi refusal event (B-22) | Actor + project attempt state; không reveal internal (S-10) |

**Test Data:** `isolation-fixtures.csv` FIX-NOCTX-01; query `"hỏi bất kỳ"`.
**Postconditions:** Error contract chuẩn hoá; audit ghi nhận.

---

### TC-210: Vector Leg Error → Lexical-Only + Structured Log Tồn Tại

| Field | Value |
|-------|-------|
| **ID** | TC-210 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.10; FSD §10.1 TC-16, §9.1; IC-55; TDD §7.5, §5.1.12; pattern `symbol-search.ts:56-71`; BR-W2-08; BRD WR-5 |
| **Preconditions** | VectorLeg inject lỗi (throw); BM25 + graph legs hoạt động; spy logger gắn |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Hybrid search với VectorLeg throw | Results = lexical-only (BM25 + graph fusion, RRF_K=60); `degraded: true` + `degrade_reason` trong response |
| 2 | Spy logger: verify log entry `HYBRID_SEARCH_VECTOR_DEGRADE` (mức warn, pino) | Log entry cấu trúc TỒN TẠI với đủ fields: `{operation, reason (error.message thật), timestamp (ISO), actor (B-22 resolved), project_id}` |
| 3 | Verify reason là error thật (không phải placeholder) | Reason phản ánh nguyên nhân gốc — điều tra được |
| 4 | Verify filters vẫn fail-closed trên lexical-only (isolation không yếu khi degrade) | S-11/S-12 vẫn enforce; không cross-tenant leak qua degrade path |

**Test Data:** `degrade-cases.csv` DG-01 (exception), DG-02 (timeout), DG-03 (corpus hỏng toàn bộ).
**Postconditions:** Log sink có entry; response có degrade flag; isolation nguyên vẹn.

---

### TC-211: Silent Degrade = FAIL — Log Bắt Buộc Từng Event (Không Dedupe)

| Field | Value |
|-------|-------|
| **ID** | TC-211 |
| **Priority** | High |
| **Type** | Functional — Exception Flow (UT) |
| **Requirement** | AC2.10; FSD IC-55 ("catch mà không log = vi phạm"); TDD §5.1.12 point 2 (khác pattern engine: hybrid log đầy đủ từng event); BRD WR-14 |
| **Preconditions** | 2 degrade events liên tiếp được inject (vd 2 request kế tiếp cùng lỗi vector leg) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy 2 request degrade liên tiếp | Log sink có **2** entries `HYBRID_SEARCH_VECTOR_DEGRADE` — MỖI event log đầy đủ, KHÔNG dedupe theo reason (khác `symbol-search.ts:65-68`) |
| 2 | Code review assert: không có catch block nào của vector-leg path thiếu log | Static/dynamic check: mọi catch có log — "no silent path" |
| 3 | Verify degrade KHÔNG trả lỗi nguyên trạng cho user (user nhận lexical-only + flag) | User experience: kết quả vẫn có, nhưng flag `degraded: true` + log ops nhìn thấy |

**Test Data:** `degrade-cases.csv` DG-07 (2 consecutive events).
**Postconditions:** Log đầy đủ từng event; silent degrade bị phát hiện = FAIL test.

---

### TC-212: Audit Write Failure — KB_AUDIT_WRITE_FAILED Abort Operation

| Field | Value |
|-------|-------|
| **ID** | TC-212 |
| **Priority** | Medium |
| **Type** | Functional — Exception Flow (UT, Security) |
| **Requirement** | AC2.6 support (B-22); FSD IC-11, §9.1; S-7; TDD §5.4, §6.4 |
| **Preconditions** | Audit sink inject lỗi write (fail) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Hybrid search với audit sink fail | Operation ABORT với `KB_AUDIT_WRITE_FAILED` — không unaudited vector read (IC-11) |
| 2 | Verify degrade log + leg errors + guard rejects đều mang actor (B-22) khi sink sống lại | Attribution nhất quán trên mọi log surface |

**Test Data:** Stub audit sink throw.
**Postconditions:** Không operation nào chạy không audit; hệ thống recover sau khi sink sống lại.

---

## 4. Business Rule Validation (TC-301 to TC-315)

### TC-301: BR-W2-02 — Guard Log Cấu Trúc [operation, reason, timestamp, actor]

| Field | Value |
|-------|-------|
| **ID** | TC-301 |
| **Priority** | High |
| **Type** | Business Rule (UT) |
| **Requirement** | BR-W2-02 (BRD §2.4); AC2.2; IC-41; TDD §5.1.1 point 3 |
| **Preconditions** | Spy logger; mọi case reject của TC-201…TC-204 |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Với MỖI reject case (model/dimension/hash/backend-kind): kiểm tra log entry | Entry có đủ 4 fields cấu trúc: `operation, reason, timestamp, actor` (+ `project_id`) — thiếu field nào là FAIL |
| 2 | Verify actor non-null (B-22 resolved) | actor = resolved actor thật, không null/undefined |

**Test Data:** `model-mismatch-cases.csv` MM-02…MM-05.

---

### TC-302: BR-W2-04 — RRF_K=60 Governed Constant, Không Per-Request Override

| Field | Value |
|-------|-------|
| **ID** | TC-302 |
| **Priority** | High |
| **Type** | Business Rule (UT) |
| **Requirement** | BR-W2-04 (BRD §2.4); AC2.3; IC-45; TDD §5.1.5 point 2 (`retrieval-types.ts:124`) |
| **Preconditions** | Fusion code path sẵn sàng |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify fusion import RRF_K từ export hiện có (`retrieval-types.ts:124`) — không định nghĩa lại | Code review + runtime check: hằng số = 60 |
| 2 | Thử override RRF_K qua request params (nếu API cho phép truyền) | Override bị bỏ qua / không tồn tại — RRF_K luôn 60 |
| 3 | Verify 2 lần fusion cùng input cho cùng output | Deterministic |

**Test Data:** Request params thử truyền `rrf_k: 10` — phải bị từ chối/bỏ qua.

---

### TC-303: BR-W2-05 — Composite Score Preserve (Temporal/Confidence/Superseded/Outcome)

| Field | Value |
|-------|-------|
| **ID** | TC-303 |
| **Priority** | High |
| **Type** | Business Rule (UT) |
| **Requirement** | BR-W2-05 (BRD §2.4); AC2.3; IC-45; TDD §5.1.5 point 3; `CompositeScorer.ts:40-58/:68-85` |
| **Preconditions** | Entries fixture có composite components tính được (Temporal, Confidence, Superseded, Outcome) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Fusion + attach composite: verify `finalScore = fusedScore × compositeScore` (multiplicative) | Cả hai thành phần governed còn hiệu lực; không component nào thay thế component nào |
| 2 | Verify `computeCompositeScore(entry, ftsRank, options)` dùng đúng adapter/options như `applyCompositeScoring` hiện tại | Strategies chạy cùng contract (kể cả fallback khi scoring fail → raw fts rank + log warn) |
| 3 | Verify composite attach CHỈ trên kết quả đã filter project (S-13) | Không attach cho ứng viên cross-project |

**Test Data:** Fixture entries có superseded/confidence variations.

---

### TC-304: BR-W2-03 — Fail-Closed Filters: Không Partial Results

| Field | Value |
|-------|-------|
| **ID** | TC-304 |
| **Priority** | High |
| **Type** | Business Rule (UT) |
| **Requirement** | BR-W2-03 (BRD §2.4); AC2.3/AC2.8; IC-46; S-9; TDD §5.1.6 point 3 |
| **Preconditions** | Corpus A + B seeded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Query với scope/project context mâu thuẫn (context ≠ data) | Reject kèm lỗi rõ ràng (`ISOLATION_VIOLATION`) — KHÔNG trả dữ liệu cross-tenant, KHÔNG trả partial |
| 2 | Verify 0 rows khi predicate fail | S-9: return 0 vector rows + error — never partial data |

**Test Data:** `isolation-fixtures.csv` FIX-CROSS-*; context A + resource B.

---

### TC-305: BR-W2-06 — Filters Áp TRƯỚC Paging (Spy Order Assertion)

| Field | Value |
|-------|-------|
| **ID** | TC-305 |
| **Priority** | High |
| **Type** | Business Rule (UT) |
| **Requirement** | BR-W2-06 (BRD §2.4); AC2.4; IC-47; P21; TDD §5.1.6 point 4 |
| **Preconditions** | Spy instrumentation trên filter pipeline + paging |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Spy thứ tự: filter stage vs page slice stage | Filter LUÔN chạy trước page slice trên toàn bộ fused candidate set |
| 2 | Thực nghiệm đối chứng: giả lập thứ tự paging-trước-filter | Page rỗng khi còn kết quả khớp filter = vi phạm contract = FAIL (WR-16) — implementation không được phép theo thứ tự này |

**Test Data:** `filter-cases.csv` FC-10 (anti-starvation) + fixture 1000 chunks.

---

### TC-306: BR-W2-07 — Mọi Packaged Segment Có Nhãn Nguồn; Exclusion Có Manifest

| Field | Value |
|-------|-------|
| **ID** | TC-306 |
| **Priority** | High |
| **Type** | Business Rule (UT) |
| **Requirement** | BR-W2-07 (BRD §2.4); AC2.5; IC-48; TDD §5.1.7 |
| **Preconditions** | Corpus mix: segments đầy đủ metadata + segments thiếu metadata |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Pack corpus mix | 100% segment included có nhãn `{source_file, page_or_heading, chunk_id}` đầy đủ |
| 2 | Verify segment thiếu metadata → excluded + manifest entry reason `MISSING_SOURCE_METADATA` (hoặc `BUDGET_EXHAUSTED`/`TOKEN_BUDGET`) | Mọi exclusion có manifest entry — visible |
| 3 | Verify manifest là dữ liệu thuần (đầu vào Phase 3) | Không generation/citation trong Wave 2 |

**Test Data:** Corpus 10 chunks (8 đủ metadata, 2 thiếu).

---

### TC-307: BR-W2-01 — Isolation Trên CẢ 3 Legs (Predicate Mọi Leg, Không Chỉ Vector)

| Field | Value |
|-------|-------|
| **ID** | TC-307 |
| **Priority** | High |
| **Type** | Business Rule (UT + IT) |
| **Requirement** | BR-W2-01 v2.0 (BRD §2.4); AC2.6; S-11/S-12/S-13; IC-43/IC-44; TDD §5.2, §6.1; DISC-M4 vocabulary |
| **Preconditions** | 3 legs tồn tại; corpus A/B seeded; project context qua `X-Project-Id`/`pid` → ProjectContext |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **Vector leg:** verify candidate query có `WHERE project_id = ?` trước exact-scan; thiếu context → `1=0` | Predicate injected SỚM (IC-01/IC-02) |
| 2 | **BM25 leg:** verify Bm25Leg luôn truyền scopeCtx; `buildReadFilter` fail-closed; FTS chỉ trả entry của project | S-11 — không bao giờ lexical search không filter |
| 3 | **Graph leg:** verify `project_id` mandatory trên `graph_nodes` (từ optional — `graph-queries.ts:29-32`) | S-12 — thiếu → `1=0`/refuse |
| 4 | **Fusion:** verify filter-trước-fuse (S-13) — fusion không nhận ứng viên chưa filter từ leg nào | Composite attach chỉ trên kết quả đã filter |
| 5 | End-to-end: chạy lại TC-007/TC-008 (2 engines × 3 legs) | 0 cross-tenant findings — BR đóng |

**Test Data:** `isolation-fixtures.csv` toàn bộ; ProjectContext từ header `X-Project-Id`/claim `pid` (KHÔNG dùng claim project_id/scope/role — DISC-M2/M4).

---

### TC-308: BR-W2-08 — Degrade KHÔNG Làm Yếu Isolation

| Field | Value |
|-------|-------|
| **ID** | TC-308 |
| **Priority** | High |
| **Type** | Business Rule (UT + IT) |
| **Requirement** | BR-W2-08 (BRD §2.4); AC2.10 + AC2.6; IC-55 point 3; S-11/S-12; TDD §5.1.12 point 3 |
| **Preconditions** | VectorLeg inject lỗi; corpus A/B seeded |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Degrade sang lexical-only + query cross-tenant attempt | Filters vẫn fail-closed trên lexical-only — 0 cross-tenant results khi degrade |
| 2 | Verify lexical-only fusion cùng RRF_K=60 + cùng filters | Degrade không phải đường lách isolation |

**Test Data:** `degrade-cases.csv` DG-06 (degrade + cross-project query cùng lúc).

---

### TC-309: BR-W2-09 — Explicit Zero-Result Phân Biệt Được

| Field | Value |
|-------|-------|
| **ID** | TC-309 |
| **Priority** | High |
| **Type** | Business Rule (UT) |
| **Requirement** | BR-W2-09 (BRD §2.4); AC2.8; IC-52; TDD §5.1.9 |
| **Preconditions** | 2 kịch bản: (a) thiếu project context; (b) có context + corpus rỗng |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Kịch bản (a): thiếu context | `PROJECT_CONTEXT_REQUIRED` — lỗi nhận thức được của caller |
| 2 | Kịch bản (b): có context, corpus rỗng | `results=[], error=null` — zero-result hợp lệ |
| 3 | Verify 2 response shape phân biệt được bằng code | Caller branch được theo error code, không phải đoán từ chuỗi rỗng |

**Test Data:** `isolation-fixtures.csv` FIX-NOCTX-01 + project rỗng.

---

### TC-310: BR-W2-10/11 — Tool Description Sync + kb_graph_query Ranking + find_tools Threshold

| Field | Value |
|-------|-------|
| **ID** | TC-310 |
| **Priority** | High |
| **Type** | Business Rule (UT + contract) |
| **Requirement** | BR-W2-10/11 (BRD §2.4); AC2.7; IC-49/IC-50/IC-51; FSD §10.1 TC-17; TDD §5.1.8; BRD WR-8 |
| **Preconditions** | Wave 2 code xong: `definitions/search.ts`, `kb-graph-tool-definitions.ts`, `OrchestrationModule.ts` đã sửa |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **mem_search description:** đối chiếu text mô tả với hành vi code thực tế sau Wave 2 | Description nói đúng: FTS (BM25) + vector + graph hợp nhất RRF + filters fail-closed + source labels + degrade flag + `PROJECT_CONTEXT_REQUIRED` — diff = 0 |
| 2 | **kb_graph_query description:** đối chiếu với ranking behavior | Description mô tả ranking (search by label, type, or tier + ranking) — diff = 0 |
| 3 | **find_tools threshold:** handler đọc `args.threshold`; `MemoryToolSearchService.search(query, topK, threshold?)` filter score ≥ threshold | Tools dưới ngưỡng KHÔNG được trả về (TC-17 phần 3 / E2E-API-04) |
| 4 | **Description audit sweep:** đối chiếu toàn bộ tool definitions với handler behavior (ít nhất `mem_search`, `kb_graph_query`, `find_tools`, `execute_dynamic_tool`) | Mọi diff ≠ 0 là FAIL (WR-8) |
| 5 | Verify description change đi cùng code change trong cùng commit (BR-W2-10) | Review checkpoint: không có commit đổi hành vi mà thiếu description update |

**Test Data:** Threshold test: query + threshold=0.7 → tools score < 0.7 absent; threshold=0.1 → present.

---

### TC-311: BR-W2-12 — Dual-Engine Parity; Lỗi Engine-Specific Không Bị Nuốt

| Field | Value |
|-------|-------|
| **ID** | TC-311 |
| **Priority** | High |
| **Type** | Business Rule (IT — 2 engines) |
| **Requirement** | BR-W2-12 (BRD §2.4); AC2.9; IC-53; FSD §10.1 TC-15; TDD §5.1.3/§5.1.10/§7.4 |
| **Preconditions** | Test stack SQLite + PostgreSQL sẵn sàng; cùng corpus seed |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy cùng semantic assertions trên 2 engines (top-k ordering theo tie tolerance, tập kết quả sau filter, degrade behavior, `PROJECT_CONTEXT_REQUIRED`) | Kết quả tương đương cả 2 engines (chi tiết TC-702) |
| 2 | Verify lỗi engine-specific surfaced: `logger.error` + `leg_errors` metadata — không `console.warn + return []` | Parity gap `knowledge_fts` SQLite-only được sửa (IC-53) |
| 3 | Verify curated-context memory leg trên PG chạy tsvector path (không truy vấn `knowledge_fts`) | Chi tiết TC-703 |

**Test Data:** `filter-cases.csv` + `isolation-fixtures.csv` chạy trên cả 2 engines.

---

### TC-312: BR-W2-13 — Brute-Force MVP + Giới Hạn O(n) Được Ghi Nhận

| Field | Value |
|-------|-------|
| **ID** | TC-312 |
| **Priority** | Medium |
| **Type** | Business Rule (UT + documentation check) |
| **Requirement** | BR-W2-13 (BRD §2.4); Scope 2; Out of scope O1 (pgvector/ANN); BRD WR-9; M6 DoD |
| **Preconditions** | VectorLeg implementation sẵn sàng; tài liệu kiến trúc cập nhật được kiểm tra |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify VectorLeg dùng brute-force exact cosine (không ANN) | Hành vi đúng MVP theo Jira; kết quả exact (không xấp xỉ) |
| 2 | Verify tài liệu kiến trúc (M6) ghi nhận giới hạn O(n) + pgvector/ANN là optimization tương lai | Documentation check — thiếu là Minor defect |
| 3 | Verify p95 latency đo được trên corpus 12k rows (liên kết TC-603) | Số đo ghi nhận, không phải claim |

**Test Data:** Corpus 12k rows (PF-1 condition).

---

### TC-313: BR-W2-14 — Audit Attribution B-22 Trên Hybrid Search Operations

| Field | Value |
|-------|-------|
| **ID** | TC-313 |
| **Priority** | High |
| **Type** | Business Rule (UT, Security) |
| **Requirement** | BR-W2-14 (BRD §2.4 — Wave 1 legacy B-22); AC2.6 support; IC-11, S-7; TDD §6.4; FSD M9 |
| **Preconditions** | Audit sink hoạt động; hybrid search chạy được |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy hybrid search hợp lệ → kiểm audit row | Row có operation + entry/chunk + project_id + **non-null actor** + actor_source + sessionId (`writeGovernedAudit` — `dispatchers/search.ts:44-50`) |
| 2 | Verify degrade log + guard reject + leg errors đều mang actor | Attribution nhất quán mọi log surface (TDD §6.4) |
| 3 | Verify M9: audit coverage = 100% vector read operations | Không operation nào thiếu attribution |

**Test Data:**actor: `agent:qa-agent` (explicit); project: `proj-sa4e461-a`.

---

### TC-314: BR-W2-15 — Admin Cross-Project Exception KHÔNG Implement (Mọi Cross-Project: 403)

| Field | Value |
|-------|-------|
| **ID** | TC-314 |
| **Priority** | High |
| **Type** | Business Rule (UT — negative verification) |
| **Requirement** | BR-W2-15 v2.0 (BRD §2.4 — design decision, KHÔNG phải Jira AC); DISC-M2; TDD §6.5; IC-10/R-16/S-8; FSD M8 |
| **Preconditions** | jwt-auth.ts không có role/admin claim (grep verify 2026-12-19); Wave 2 không implement admin path |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify code KHÔNG có đường dẫn admin cross-project (grep `role.*admin` trong jwt-auth + hybrid path) | Không tồn tại — nếu DEV lỡ implement = scope violation → defect Major |
| 2 | Verify mọi cross-project read (kể cả actor có quyền admin hệ thống) → 403 | M8: cross-project denial 100% |
| 3 | Verify tài liệu ghi nhận đây là documented future exception (cần role claim support + audit scope riêng — ticket riêng nếu cần) | Documentation check |

**Test Data:** Fixture actor "admin" (chỉ là nhãn — không có role claim thật trong JWT).

---

### TC-315: BR-W2-16 — Reindex Path Khi Schema Change (Migration 020 Ledger Discipline)

| Field | Value |
|-------|-------|
| **ID** | TC-315 |
| **Priority** | Medium |
| **Type** | Business Rule (IT + documentation check) |
| **Requirement** | BR-W2-16 (BRD §2.4 — design decision); IC-17; TDD §3.2/§4.1 (DISC-L1); **TDD v2.4 §5.8.2 (reindex path documented) + §5.8.4 (alignment) + §7.8 (BR16-IT-4)**; COM-3 |
| **Preconditions** | Migration 020 orchestrator tồn tại; ledger `kb_schema_ledger` sẵn sàng; **TDD v2.4 landed (`2253c2f8`)** |

**Test Steps (aligned TDD v2.4 §5.8.4):**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify migration 020 ghi ledger version 20 với `name` rõ ràng; DEV confirm 011–019 unreserved trước khi apply | DISC-L1 resolved — không trùng ledger key. **Trạng thái v2.4: LANDED** — 020 landed + UAT ledger row 20 verified (RUN-LOG §18); DISC-L1 đã resolve lúc DEV apply. QA vẫn verify ledger tại execution |
| 2 | Verify boot path 009/010/020 read-only (không auto-apply); mutation chỉ qua controlled CLI | IC-17 — `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` nếu boot detect mutation. **Trạng thái v2.4: pattern đã có** (§4.4 — `kb-chunk-boot-scan.test.ts`) |
| 3 | **Verify documentation presence** — reindex path cho schema change embedding tương lai được ghi nhận trong **TDD v2.4 §5.8.2** (đủ 4 thành phần: trigger BRD L355 + primitives tái dụng `needs_reindex`/`ModelSpaceGuard`/UPSERT + governance 6 bước PLAN→INVALIDATE→RE-EMBED→VERIFY→ledger?→blast radius + scope decision Wave 2) | **Step đóng bởi §5.8.2** (SA ownership documented — §5.8.4); QA verify documentation presence tại execution. **BR16-IT-4 mapping:** documentation check này + primitive regression hiện có xanh — `VectorLeg.test.ts` **UT-VL-05** (needs_reindex exclusion) |

**Test Data:** Ledger fixture; boot scan test hiện có (`kb-chunk-boot-scan.test.ts`); TDD v2.4 §5.8.2 (documentation check); `VectorLeg.test.ts` UT-VL-05.

> **Notes v1.4 (TDD v2.4 §5.8.2 scope decision):**
> - Wave 2 deliverable BR-W2-16 = **procedure documented (§5.8.2)** + primitives đã verify tồn tại (F5) + write-path stamp (§5.8.1 — TC-708/BR16-IT-1/2) + UAT corpus ingest (§5.8.3 — TC-709/BR16-IT-3). **KHÔNG build driver CLI trong Wave 2** (không có contract change nào được plan; build automation không dùng = vi phạm minimal-diff).
> - **Full reindex pipeline** (driver CLI plan/apply/verify + audit union REINDEX + health refinement + batch/budget/resume) = **propose ticket riêng** (vd "KB chunk reindex pipeline") — **ngoài Wave 2 scope**; RTM Note theo dõi.
> - **Conditional orphan backfill:** nếu read-only PLAN của seed script phát hiện orphan chunks trên UAT (`chunks_without_vector > 0` tại seed project) → minimal scoped backfill (`scope=missing`, một pass, cùng guards) vào lot 2b — **SM quyết theo output PLAN** (TDD §5.8.2).

---

## 5. Boundary & Negative Testing (TC-401 to TC-406)

### TC-401: Filter Khớp 0 Kết Quả — Empty Hợp Lệ; Filter Khớp >0 Mà Page Rỗng = FAIL

| Field | Value |
|-------|-------|
| **ID** | TC-401 |
| **Priority** | High |
| **Type** | Boundary / Negative (UT) |
| **Requirement** | AC2.4; FSD §10.1 TC-14 (WR-16); IC-47; BR-W2-06 |
| **Preconditions** | Corpus seed có chunks thỏa/không thỏa filter |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Filter khớp 0 kết quả (vd `heading` không tồn tại trong corpus) + request page đầu | Empty results HỢP lệ (`exhausted` semantics) — không phải starvation |
| 2 | Filter khớp >0 kết quả (vd giữ 5 chunks) + request page limit=10 | Page trả đủ 5 (tất cả những gì khớp) — KHÔNG rỗng |
| 3 | Boundary mấu chốt: filter khớp 5 chunks nhưng page rỗng | **FAIL test** — đây đúng là starvation mà WR-16 cấm |

**Test Data:** `filter-cases.csv` FC-13 (filter khớp 0), FC-14 (filter khớp 5).

---

### TC-402: Anti-Starvation — Filter Giữ ~3% Corpus + Page Đầu Vẫn Đủ

| Field | Value |
|-------|-------|
| **ID** | TC-402 |
| **Priority** | High |
| **Type** | Boundary / Negative (UT) |
| **Requirement** | AC2.4; FSD §10.1 TC-14; IC-47; TDD §5.1.6 point 4 (OVERFETCH pattern); BRD WR-3 |
| **Preconditions** | Corpus 1000 chunks; filter (vd `tier`) chỉ giữ ~30 chunks (3%) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Request page đầu (limit=10) với filter giữ 3% corpus | Page trả đủ 10 kết quả khớp filter (corpus sau filter ≥ 10) |
| 2 | Verify anti-starvation loop hoạt động: overfetch `need × OVERFETCH`, lặp rank→filter đến khi đủ/exhaust | Không page rỗng sớm; MAX_CANDIDATES respected |
| 3 | Boundary: corpus sau filter = 10 đúng bằng limit → page đủ 10; corpus sau filter = 9 → page 9 + exhausted flag | Boundary chính xác, không off-by-one |

**Test Data:** `filter-cases.csv` FC-10 (3% corpus: 30/1000 chunks giữ bởi tier filter).

---

### TC-403: Dimension Boundary — 383/385 Reject; 384 Accept

| Field | Value |
|-------|-------|
| **ID** | TC-403 |
| **Priority** | Medium |
| **Type** | Boundary / Negative (UT) |
| **Requirement** | AC2.2; IC-41; TDD §5.1.1 (`EMBEDDING_DIMENSIONS = 384`); `retrieval-types.ts:102-104` |
| **Preconditions** | QueryEmbedGuard + cosineSimilarity sẵn sàng |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Vector 384 dims (đúng contract) | Accept — qua guard + cosine tính được |
| 2 | Vector 383 dims (min-1) | `EMBEDDING_DIMENSION_MISMATCH` reject + log |
| 3 | Vector 385 dims (max+1) | `EMBEDDING_DIMENSION_MISMATCH` reject + log |
| 4 | Vector 0 dims / null | Reject — không crash, error rõ ràng |

**Test Data:** `model-mismatch-cases.csv` MM-06 (385), MM-07 (383); MM-03 (256).

---

### TC-404: Caller Body Override Project Filter — Bị Bỏ Qua (Bind Từ Authenticated Context)

| Field | Value |
|-------|-------|
| **ID** | TC-404 |
| **Priority** | High |
| **Type** | Boundary / Negative — Security (UT) |
| **Requirement** | AC2.3/AC2.6; FSD IC-46 (mandatory filters); TDD §5.1.6 point 1 (trusted scope keys — `OrchestrationModule.ts:160` SCOPE_KEYS); BRD §2.5 (body không được override) |
| **Preconditions** | Caller gửi body/args cố tình override project filter (vd `project_id: 'proj-sa4e461-b'` trong args khi context là A) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Tool call với args override project khác context | Override bị IGNORE — predicate bind từ ProjectContext (trusted scope keys `__projectId`/`_projectContext` do dispatch layer stamp); kết quả chỉ project A |
| 2 | Verify handler không đọc project identity từ body/args tùy ý | Code contract: handler không tin body override (TDD §6.2) |
| 3 | Verify hành vi không âm thầm trả dữ liệu B | 0 cross-tenant; nếu hệ thống từ chối thẳng thì error rõ ràng cũng chấp nhận (quan trọng nhất: không leak) |

**Test Data:** `filter-cases.csv` FC-15 (override attempt); context A + args claiming B.

---

### TC-405: scope="all" Không Có Project Context — Fail-Closed `1=0`

| Field | Value |
|-------|-------|
| **ID** | TC-405 |
| **Priority** | High |
| **Type** | Boundary / Negative — Security (UT) |
| **Requirement** | AC2.6; FSD IC-22 (scope mặc định = caller's project, không bao giờ "all"); S-4; `IsolationLayer.ts:27-29` |
| **Preconditions** | Request không có project context + thử yêu cầu scope="all" |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Request scope="all" không project context | Predicate `1=0` fail-closed — không bao giờ trả "all" dữ liệu |
| 2 | Request scope="all" CÓ project context hợp lệ | Scope mặc định = caller's project (IC-22) — không mở rộng ra ngoài project |
| 3 | Verify regression `scope=all WITH project context` (hành vi shipped D1 trong SA4E-331 test) | Vẫn trả results của project mình — không fail-closed nhầm trường hợp hợp lệ |

**Test Data:** `isolation-fixtures.csv` FIX-NOCTX-02 + scope variants.

---

### TC-406: Error Message Discipline — Không Reveal Internal Details

| Field | Value |
|-------|-------|
| **ID** | TC-406 |
| **Priority** | Medium |
| **Type** | Boundary / Negative — Security (UT) |
| **Requirement** | FSD S-10, §9.2; BR-W2-10 (v1.x — error format); IC-12; BRD M7 |
| **Preconditions** | Mọi loại predicate/guard failure đã inject (TC-201…TC-209) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Thu thập mọi error message từ các TC exception | Message chỉ nêu required vs found project context — KHÔNG reveal internal DB details, tenant IDs, JWT structure, stack trace |
| 2 | Verify format chuẩn: "Project context required or project mismatch. Required project_id: {required}, found: {found}" | Exact format per S-10/IC-12 |
| 3 | Verify M7: error message correctness = 100% trên mọi predicate fail | Sample ≥ 10 failure cases |

**Test Data:** Tổng hợp từ `isolation-fixtures.csv` + `model-mismatch-cases.csv` failure cases.

---

## 6. UI/UX Testing — N/A

⛔ **Wave 2 KHÔNG có user-facing UI** (TDD v2.0 §10.3: non-UI deliverable — tool surface `mem_search`/`kb_graph_query`/`find_tools` + API routes; BRD §1.2 out of scope "A new user-facing UI"). Không có test case UI/UX trong STC này. Nếu phát sinh UI trong quá trình DEV, SM phải yêu cầu UI specification + screenshot thật trước khi thêm TC (STP §3.2 O9).

---

## 7. Non-Functional Testing (TC-601 to TC-606)

### TC-601: Security — Audit Attribution 100% Hybrid Search Operations (B-22/M9)

| Field | Value |
|-------|-------|
| **ID** | TC-601 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | FSD §7.3, S-7, M9; IC-11; BR-W2-14; TDD §6.4 |
| **Preconditions** | Audit sink hoạt động; ≥ 20 hybrid operations chạy (hợp lệ + degrade + reject) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Đếm audit rows cho mọi hybrid search operation | 100% operations có row với entry/chunk + project_id + non-null actor + actor_source |
| 2 | Verify refuse operations (guard reject, isolation violation) cũng được audit (attempt state) | Attribution đầy đủ kể cả khi từ chối — không reveal internal (S-10) |
| 3 | Verify `KB_AUDIT_WRITE_FAILED` aborts operation (liên kết TC-212) | Không unaudited read |

**Acceptance Criteria:** M9 = 100%.

---

### TC-602: Security — Cross-Tenant Leak = 0 (Aggregate M4)

| Field | Value |
|-------|-------|
| **ID** | TC-602 |
| **Priority** | High |
| **Type** | Non-Functional — Security |
| **Requirement** | BRD §8 M4; FSD M4/M8; AC2.6; Security Assessment C4 (SEC-467-04) |
| **Preconditions** | TC-007, TC-008, TC-208 executed (hoặc chạy cùng suite) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Aggregate mọi assertion cross-tenant từ isolation suite (3 legs × 2 engines × 2 chiều đọc + cross-project route attempt + body override attempt) | Tổng cross-tenant findings = **0** |
| 2 | Verify C4 closure evidence: transcript isolation tests + reviewer sign-off placeholder (Security Agent) | C4 chỉ đóng khi evidence thật + reviewer ký — "entry to implementation is not evidence of closure" (FSD §1.5) |

**Acceptance Criteria:** M4 = 0; C4 closure dossier đầy đủ.

---

### TC-603: Performance — PF-1 Vector Read With Predicate p95 < 150ms (12k Corpus)

| Field | Value |
|-------|-------|
| **ID** | TC-603 |
| **Priority** | Medium |
| **Type** | Non-Functional — Performance |
| **Requirement** | FSD §8.1 PF-1/PF-2/PF-3; BRD §7 NFR Performance; BR-W2-13 |
| **Preconditions** | Corpus 12 000-row chunk trên `sa4e_db_uat` (hoặc test stack PG tương đương); backend Wave 2 chạy |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Đo p95 latency vector read với project_id filter trên corpus 12k rows (≥ 100 requests) | p95 < 150ms (trong 20% so với baseline pre-predicate) |
| 2 | Đo chunk stats endpoint với project_id filter (corpus 15k) | p95 < 150ms (PF-2) |
| 3 | Đo chunk health endpoint | p95 < 100ms (PF-3) |
| 4 | Ghi số đo vào metrics file (thật, đo trên UAT — không simulate) | Số đo lưu evidence khi execution |

**Acceptance Criteria:** PF-1/PF-2/PF-3 theo FSD §8.1. ⚠️ Chỉ execute sau DEV xong trên UAT.

---

### TC-604: Performance/Documentation — Giới Hạn O(n) Brute-Force Được Ghi Nhận (M6 DoD)

| Field | Value |
|-------|-------|
| **ID** | TC-604 |
| **Priority** | Low |
| **Type** | Non-Functional — Performance/Documentation |
| **Requirement** | BR-W2-13; BRD §8 M6; Jira Scope 2; Out of scope O1 |
| **Preconditions** | Tài liệu kiến trúc Wave 2 tồn tại (cập nhật sau implementation) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Kiểm tra tài liệu kiến trúc ghi nhận: brute-force O(n) MVP accepted; pgvector/ANN là optimization tương lai | Documentation present — thiếu = Minor defect |
| 2 | Đo latency thực tế trên corpus lớn (liên kết TC-603) và ghi nhận scaling characteristics | Số đo thật, không extrapolate |

**Acceptance Criteria:** M6 = Updated.

---

### TC-605: Observability — Degrade Log Nhìn Thấy Được Trong Log Sink (warn, pino structured)

| Field | Value |
|-------|-------|
| **ID** | TC-605 |
| **Priority** | Medium |
| **Type** | Non-Functional — Observability |
| **Requirement** | AC2.10; FSD §8.3; TDD §10.5 (log event table: `QUERY_EMBED_GUARD_REJECT` error, `HYBRID_SEARCH_VECTOR_DEGRADE` warn, `HYBRID_LEG_ERROR` error, vector skip warn) |
| **Preconditions** | UAT log sink chạy; degrade/guard/leg-error injection khả dụng (test stack) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inject degrade + guard reject + leg error trên môi trường có log sink thật | Cả 3 loại log event xuất hiện trong sink với level đúng (warn/error) + fields cấu trúc đầy đủ |
| 2 | Verify ops có thể filter theo `operation` field | Query sink theo operation ra đúng entries |
| 3 | Manual spot-check (liên kết SIT-01) | Người vận hành nhìn thấy được — không cần đọc code |

**Acceptance Criteria:** Log events per TDD §10.5 table.

---

### TC-606: Governance — Version 1.56.0 + Prod Zero-Write + Migration 020 UAT-Only

| Field | Value |
|-------|-------|
| **ID** | TC-606 |
| **Priority** | High |
| **Type** | Non-Functional — Governance |
| **Requirement** | FSD §8.6 GOV-1/GOV-2; BRD §1.2 wave constraints; TDD §10.1; F-02 freshness |
| **Preconditions** | Build Wave 2 sẵn sàng; UAT environment |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Verify `backend/package.json` version = `1.56.0` (không bump) | F-02 pass |
| 2 | Verify migration 020 apply trên UAT chỉ qua controlled CLI + guards; attempt apply trên prod context bị refuse `KB_CHUNK_PROD_NOT_ALLOWED` | GOV-1/GOV-2; guard `KB_CHUNK_ALLOW_PROD` mặc định unset |
| 3 | Verify zero-write attestation: không có write nào lên `sa4e_db` vector/KB data trong suốt test execution | Log/audit xác nhận; User approval trước mọi hành động prod |
| 4 | Verify git: không tag/push/merge/VSIX trong wave | Release control |

**Acceptance Criteria:** GOV-1/2/3 pass; version giữ 1.56.0.

---

## 8. Integration Testing (TC-701 to TC-709)

### TC-701: Paraphrase Before/After — 2 Transcripts Lưu Evidence

| Field | Value |
|-------|-------|
| **ID** | TC-701 |
| **Priority** | High |
| **Type** | Integration (IT) |
| **Requirement** | AC2.1; BRD §10.1 T-AC2.1 + reserved evidence path; TDD §7.2 (AC2.1 row: "transcript 2 lần chạy") |
| **Preconditions** | TC-001 setup; baseline build (pre-Wave 2) + Wave 2 build đều chạy được trên cùng corpus |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy bộ 22 câu trên baseline (FTS-only) → transcript #1 (before) | Transcript ghi rõ: build id, ngày, số results/query, hit/miss theo gold labels |
| 2 | Chạy cùng bộ trên Wave 2 (hybrid) → transcript #2 (after) | Transcript tương đương; hit rate cao hơn baseline đáng kể |
| 3 | Lưu cả 2 transcripts vào reserved evidence path | `documents/SA4E-461/evidence/ac2.1-paraphrase-before-after.test-report.txt` (RESERVATION — tạo khi execution) |
| 4 | Cross-check với TC-010/TC-705/E2E-API-01 | Kết quả nhất quán giữa dispatcher-level và metrics-level |

**Test Data:** `paraphrase-questions.csv` toàn bộ 22 câu.
**Postconditions:** Evidence file tồn tại (khi execution); AC2.1 "test tự động chứng minh trước/sau" satisfied.

---

### TC-702: Dual-Engine Parity — BM25 + Vector Legs, Cùng Semantic Assertions

| Field | Value |
|-------|-------|
| **ID** | TC-702 |
| **Priority** | High |
| **Type** | Integration (IT — 2 engines) |
| **Requirement** | AC2.9; FSD §10.1 TC-15, §8.4 COM-1; TDD §7.4; BR-W2-12; BRD WR-4; M5 |
| **Preconditions** | SQLite (testkit) + PostgreSQL (test compose) cùng corpus seed; tie tolerance documented (`|ΔfinalScore| < 1e-6` → tie-break chunk_id ASC) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy bộ semantic assertions engine-agnostic trên SQLite: top-k ordering (theo tie tolerance), tập kết quả sau filter, degrade behavior, `PROJECT_CONTEXT_REQUIRED` | Tất cả assertions pass trên SQLite |
| 2 | Chạy cùng bộ trên PostgreSQL | Tất cả assertions pass trên PostgreSQL; kết quả tương đương SQLite trong tie tolerance |
| 3 | So sánh 2 tập kết quả: cùng thứ tự top-k (trong tolerance), cùng tập sau filter | Parity verified; chênh lệch ngoài tolerance = parity defect (Major) |
| 4 | Lưu 2 transcripts (SQLite + PostgreSQL) | WR-3/WR-7 mitigation evidence; M5 = 100% |

**Test Data:** `filter-cases.csv` + `isolation-fixtures.csv` + `paraphrase-questions.csv` (subset 5 câu) chạy trên cả 2 engines.
**Postconditions:** Parity report; tie tolerance document chính thức.

---

### TC-703: Curated-Context Memory Leg Trên PostgreSQL — tsvector Path, Lỗi Surfaced

| Field | Value |
|-------|-------|
| **ID** | TC-703 |
| **Priority** | High |
| **Type** | Integration (IT — PostgreSQL) |
| **Requirement** | AC2.9; FSD IC-53; TDD §5.1.10; `curated-helpers.ts:53-77` (hiện tại: `knowledge_fts` SQLite-only + lỗi bị nuốt `console.debug + return []`); BRD §1.1 problem statement (parity gap) |
| **Preconditions** | PostgreSQL test stack; curated-context service chạy được |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy curated-context memory leg trên PostgreSQL | Query dùng `tsvector_content @@ plainto_tsquery` + `ts_rank` (pattern `core.ts:119-122`) — KHÔNG truy vấn `knowledge_fts` (tồn tại trên PG) |
| 2 | Inject lỗi query trên PG path | `logger.error` cấu trúc + surface (throw hoặc `leg_errors`) — KHÔNG `console.debug` swallow |
| 3 | Verify SQLite path giữ `knowledge_fts` (engine branch theo pattern `searchByEngine`) | Cả 2 engines đúng chiến lược riêng, cùng semantics |
| 4 | Verify project predicate `WHERE project_id = ?` giữ nguyên trên cả 2 path (fail-closed semantics) | Isolation không yếu ở curated path |

**Test Data:** Curated-context request trên PG test stack; query có/không có kết quả.
**Postconditions:** Parity gap `curated-helpers` được sửa + verify.

---

### TC-704: Migration 020 — Column + Backfill + Index, 2 Engines, Idempotent

| Field | Value |
|-------|-------|
| **ID** | TC-704 |
| **Priority** | High |
| **Type** | Integration (IT) |
| **Requirement** | AC2.6 enabler; FSD IC-15/IC-29, §3.3; TDD §4 (§4.2 PG DDL, §4.3 SQLite, §4.5 execution UAT-only); **TDD v2.4 §5.8.1 (write-path stamp — predicate end-to-end) + §5.8.4 (alignment step 6)**; COM-3; DISC-L1; DISC-H1 (KHÔNG thêm cột vào `knowledge_entries`) |
| **Preconditions** | Migration 020 files tồn tại (`020-add-knowledge-chunk-project-id.ts` + `-ddl.ts`); UAT/test stack sẵn sàng; corpus Wave 1 có chunks vectors |

**Test Steps (aligned TDD v2.4 §5.8.4 — steps 1–5, 7: 020 landed, QA chạy theo STC):**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Apply 020 trên SQLite (column-probe + backfill + write-path stamp + reconciler — TDD §4.3) | `knowledge_chunk_vector.project_id` tồn tại; backfill từ `knowledge_chunk.project_id` đúng 100% rows hiện có; index tạo |
| 2 | Apply 020 trên PostgreSQL (ADD COLUMN nullable → backfill → SET NOT NULL → index — TDD §4.2) | Cùng kết quả semantics trên PG |
| 3 | Idempotency: apply 020 lần 2 | Schema không đổi (COM-3); không lỗi |
| 4 | Verify ledger: version 20 ghi với name rõ ràng; 011–019 unreserved (DISC-L1) | Ledger đúng |
| 5 | Verify `knowledge_entries` KHÔNG bị thêm cột `project` (DISC-H1 — cột thật là `project_id` đã có sẵn) | Schema sạch — không ô nhiễm |
| 6 | Verify predicate inject được: query `WHERE project_id = ?` chạy efficient (index `idx_kcv_project_id` có) **và predicate hoạt động đầy đủ end-to-end**: write-path stamp (§5.8.1 — TC-708/BR16-IT-1) đảm bảo rows **mới** luôn có `project_id`; backfill 020 cover rows **cũ** | AC2.6 enabler sẵn sàng đầy đủ: rows cũ (backfill) + rows mới (stamp) đều match predicate — VectorLeg `WHERE kcv.project_id = ?` không còn bỏ sót rows (blind spot) sau 020 |
| 7 | Verify boot path KHÔNG auto-apply 020 (IC-17) | Boot read-only; `KB_CHUNK_BOOT_AUTO_APPLY_DETECTED` nếu vi phạm |

**Test Data:** Corpus Wave 1 hiện có trên UAT (chunks + vectors); ledger fixture; UAT corpus SEED-A sau seed (§5.8.3 — TC-709) nếu chạy sau official run.
**Postconditions:** Schema 2 engines sẵn sàng cho isolation/hybrid; evidence schema verification.

> **Notes v1.4 (TDD v2.4 §5.8.4 + facts F1/F3):**
> - **F3:** UAT `knowledge_chunk_vector` = **0 rows** (chưa ingest corpus tại thời điểm design) ⇒ backfill trên UAT = **no-op** (`COUNT WHERE project_id IS NULL = 0` hiển nhiên). Correctness của backfill verify trên **test stack fixtures** (corpus Wave 1 / isolation fixtures có vectors); trên UAT, predicate được chứng minh end-to-end sau official seed TC-709 (16 vector rows stamped).
> - **F1 (gap đã design đóng):** write-path production trước v2.4 KHÔNG stamp `project_id` cho vector rows mới ⇒ stamp §5.8.1 (TC-708) là phần còn thiếu để predicate hoạt động đầy đủ cho data mới; step 6 gộp cả 2 nửa (backfill cũ + stamp mới) thành verdict enabler duy nhất.

---

### TC-705: Recall@10 Trên Bộ Paraphrase Tiếng Việt ≥ Ngưỡng (SM Approved 2026-12-19 — STP §10.3)

| Field | Value |
|-------|-------|
| **ID** | TC-705 |
| **Priority** | High |
| **Type** | Integration + Metrics (IT) |
| **Requirement** | AC2.11; BRD §8 M2; FSD §10.1 TC-13, §8.3 M5; TDD §7.3; **TDD v2.4 §5.8.3 (UAT corpus SEED-A) + §7.8 (BR16-IT-3)**; A16 (closed); BRD WR-1 |
| **Preconditions** | **Ngưỡng recall đã SM approve 2026-12-19 (A16 closed — STP §10.3):** recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta vs baseline FTS-only ≥ +0.40, ≤ 4 misses; **corpus UAT = SEED-A purpose-built (8 docs × 2 sections = 16 chunks / 8 entries dưới `proj-sa4e461-a`) đã seed qua procedure guard TC-709** (TDD v2.4 §5.8.3 — thay assumption "corpus seed UAT" chung chung trước v2.4); question set 22 câu + gold labels (`paraphrase-questions.csv` — chính thức, KHÔNG phải `RECALL_QUESTIONS` fixtures DEV preliminary) |
| **Execution Status** | **EXECUTED — PASS (Round A 2026-12-20, HEAD `adde964a`)** — QA verdict **PASS 4/4 thresholds**: recall@10 **1.000 (22/22)** ≥ 0.80 · recall@5 **0.864 (19/22)** ≥ 0.60 · FTS-only baseline@10 **0.000 (0/22)** (recorded) · delta **+1.000** ≥ +0.40 · misses **0** ≤ 4. Metrics file giờ là **evidence THẬT** (không còn reservation): `evidence/ac2.11-recall-paraphrase-vi.metrics.txt` + `evidence/ac2.11-verdict-2026-12-20.md` + `evidence/uat-recall-gate-2026-12-20.log`. Formal SIT-02 ceremony sign-off vẫn pending (ngưỡng đã SM approve 2026-12-19) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy hybrid ranking trên 22 câu + gold labels; tính recall@10 và recall@5 | recall@10 ≥ 0.80 (= ≥ 18/22) — ngưỡng approved; recall@5 ≥ 0.60 |
| 2 | Chạy baseline FTS-only cùng bộ; tính delta | Hybrid − baseline ≥ +0.40 (approved) — chứng minh semantic search thật sự cải thiện paraphrase |
| 3 | Với mỗi query miss: ghi analysis (gold label sai? corpus thiếu? ranking?) | ≤ 4 misses (approved); mỗi miss có nguyên nhân |
| 4 | Xuất metrics file | `documents/SA4E-461/evidence/ac2.11-recall-paraphrase-vi.metrics.txt` — recall@k, precision, per-query hits/misses. **✅ Đã tồn tại (Round A — evidence thật, runner-generated unmodified)** |

**Test Data:** `paraphrase-questions.csv` (22 câu, gold labels, doc_key_terms); seed manifest `seed-manifest-uat.json` (gold chunk label → entryId/chunkId thật — bridge cho runner).
**Postconditions:** Metrics file + ngưỡng đã sign-off (SIT-02 — ceremony sign-off). ✅ Điều kiện "SM/QA chốt ngưỡng trước khi chạy" (A16) đã satisfied — SM approve 2026-12-19. ✅ Gate đã chạy thật và PASS 4/4 (Round A) — verdict QA ghi tại `evidence/ac2.11-verdict-2026-12-20.md`.

> **Note v1.4 (TDD v2.4 §5.8.3 — BR16-IT-3):** execution chính thức trên UAT theo **procedure TC-709** (SEED-A corpus seed guarded → verify counts → recall runner `kb:recall:uat` đọc CSV chính thức + manifest → thresholds STP §10.3 in ra, QA quyết pass/fail → two-project full run). **Regression proof stamp (BR16-IT-3):** trước khi có stamped rows, VectorLeg cho project `proj-sa4e461-a` trả 0 (predicate không match — F4) ⇒ gate không chạy được nghĩa lý; sau seed + stamp (§5.8.1) VectorLeg non-empty — TC-709 ghi nhận cả 2 trạng thái làm evidence.

---

### TC-706: Per-AC Unit + Integration Suite Inventory — 11/11 AC Có Test

| Field | Value |
|-------|-------|
| **ID** | TC-706 |
| **Priority** | High |
| **Type** | Integration (meta-check) |
| **Requirement** | AC2.11 ("Unit + integration test cho từng AC"); TDD §7.2 per-AC test matrix; BRD §10.1 T-AC2.x reservations |
| **Preconditions** | Wave 2 DEV xong; test files theo TDD §7.2 được tạo |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Inventory test files theo TDD §7.2: `ParaphraseSearch.test.ts`, `QueryEmbedGuard.test.ts`, `RrfFusion.test.ts` + `IsolationLegs.test.ts`, `FilterBeforePaging.test.ts`, `ContextPackager.test.ts`, `SA4E-461-TwoProjectIsolation.test.ts`, `ToolDescriptionSync.test.ts`, `ExplicitZeroResult.test.ts`, `DualEngineParity.test.ts`, `VectorDegrade.test.ts`, `RecallParaphraseVi.test.ts` | Mỗi file tồn tại + chứa test cho AC tương ứng; không AC nào thiếu test |
| 2 | Chạy toàn bộ suite | 100% pass; coverage map khớp RTM.md |
| 3 | Verify mỗi AC (2.1–2.11) có ≥ 1 unit HOẶC integration test thật (không chỉ manual) | AC2.11 satisfied về mặt test-per-AC obligation |

**Test Data:** Test file inventory từ TDD §7.2/§5.3.
**Postconditions:** Coverage evidence cho AC2.11; RTM cross-check.

---

### TC-707: Two-Project Isolation Test Execution < 60s Tổng (PF-4)

| Field | Value |
|-------|-------|
| **ID** | TC-707 |
| **Priority** | Low |
| **Type** | Integration — Performance |
| **Requirement** | FSD §8.1 PF-4; AC2.6 (test execution budget) |
| **Preconditions** | TC-007 + TC-008 chạy được; đồng hồ test framework |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Đo tổng thời gian thực thi isolation test (SQLite + PostgreSQL, cả 3 legs) | < 60 giây từ test framework entry đến verdict |
| 2 | Verify test chạy được trong CI hàng ngày (không flaky timing) | Stability đủ cho regression run |

**Acceptance Criteria:** PF-4 < 60s.

---

### TC-708: BR-W2-16 — Write-Path Stamp `project_id` — Correctness + Fail-Closed (BR16-IT-1/BR16-IT-2)

| Field | Value |
|-------|-------|
| **ID** | TC-708 |
| **Priority** | High |
| **Type** | Integration (IT — 2 engines) + Unit (UT fail-closed) |
| **Requirement** | BR-W2-16 (BRD §2.4); AC2.6 enabler (predicate end-to-end cho rows mới); **TDD v2.4 §5.8.1 (design — stamp từ trusted ScopeContext) + §5.8.4 + §7.8 (BR16-IT-1/BR16-IT-2)** |
| **Preconditions** | **DEV lot 2b đã land** (§5.8.1: `ChunkVectorRow.projectId` + `validate()` fail-closed + `upsert()` INSERT += cột `project_id` + `publishVectors()` mapping + health counter `vector_rows_missing_project`); test stack 2 engines (SQLite `makeTempDb` + PG test stack) sẵn sàng |
| **Status** | **AUTOMATED — green trong SM oracle Lot 2b (v1.5)** — DEV lot 2b đã land; tests BR16-IT-1/2 chạy xanh trong Lot 2b suite (**39 files/219 tests PASS + 1 skip — skip = live UAT leg TC-709**, provenance SM oracle re-run, không phải execution QA chính thức với evidence riêng). **Stamp verified end-to-end trên UAT thật qua TC-709 seed:** 16/16 vector rows stamped `project_id='proj-sa4e461-a'`, `vectors_null_or_empty_proj=0`, health `vector_rows_missing_project=0` (`evidence/uat-seed-recall-2026-12-20.log`). Dedicated QA evidence transcript (reserved `ac2.6-tenant-isolation-3legs.test-report.txt`) chưa sản xuất |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **BR16-IT-1** — governed ingest (`GovernedChunkIngest`) trên **SQLite + PostgreSQL**, 1 entry / 2 chunks, `projectId` từ trusted ScopeContext (env/header — không phải caller args) | Mọi vector row có `project_id` = input.projectId; kb-chunk-stats: `vector_rows_missing_project=0` ∧ `chunk_vectors=2` — cả 2 engines; value nhất quán với `knowledge_chunk.project_id` cùng transaction |
| 2 | **BR16-IT-1 mở rộng (QA)** — re-ingest cùng `chunk_id` (UPSERT refresh path) | `ON CONFLICT(chunk_id) DO UPDATE SET project_id = excluded.project_id` — row refresh nhất quán stamp mới, không giữ `project_id` cũ stale (§5.8.1 point 3) |
| 3 | **BR16-IT-2 (UT)** — direct `ChunkVectorWriter.writeBatch` với `projectId=''` (rỗng/whitespace) | Throw `KbChunkVectorError('KB_CHUNK_PROJECT_ID_MISSING')` — **fail-closed, KHÔNG skip-có-log** (error code inline pattern `KB_CHUNK_DIMENSION_MISMATCH` — KHÔNG trong `CLI_ERROR_CODES`) |
| 4 | **BR16-IT-2 (IT)** — ingest thiếu projectId upstream qua `publishVectors` (transaction) | Throw → transaction rollback: **0 chunk rows + 0 vector rows** (atomicity B-32; SQLite idempotent-converge); error log ("the entry keeps no chunk (fail closed)"); entry KHÔNG được ingest — **skip-có-log = FAIL** (mất dữ liệu search im lặng tệ hơn refusal LOUD) |
| 5 | Regression bắt buộc (TDD §7.8): `GovernedChunkIngest.test.ts` · `020-add-knowledge-chunk-project-id.test.ts` · `VectorLeg.test.ts` · two-project isolation fixtures (stamp `project_id` trực tiếp — không qua writer change) | 100% pass — không regress suite hiện có |

**Test Data:** Isolation fixtures 2 projects (A: `proj-sa4e461-a` / B: `proj-sa4e461-b`); 1 entry / 2 chunks mỗi ingest; case `projectId=''` cho fail-closed.
**Evidence dự kiến:** test report trong evidence/AC2.6 suite hiện có — `documents/SA4E-461/evidence/ac2.6-tenant-isolation-3legs.test-report.txt` (QA quyết gộp/tách — TDD §7.8). Health counter `vector_rows_missing_project` = drift detector (SQLite không enforce được NOT NULL — §5.8.1 point 5).
**Postconditions:** Predicate 020 hoạt động đầy đủ cho rows MỚI (cùng backfill TC-704 cho rows cũ ⇒ enabler AC2.6 end-to-end); UAT official seed (TC-709) ride stamp này qua governed path.

---

### TC-709: BR-W2-16 — UAT Official Recall Gate Run — SEED-A Corpus + Recall Runner + Two-Project Full Run (BR16-IT-3)

| Field | Value |
|-------|-------|
| **ID** | TC-709 |
| **Priority** | High |
| **Type** | Integration + Metrics (IT) — QA execution trên UAT qua guarded scripts |
| **Requirement** | AC2.11 + AC2.1 (official gate); BR-W2-16 (QA-execution prerequisite); **TDD v2.4 §5.8.3 (corpus SEED-A + procedure) + §7.8 (BR16-IT-3)**; STP §10.3 (thresholds — KHÔNG đổi); A16 (closed) |
| **Preconditions** | (1) **DEV lot 2b đã land** — seed script `kb:chunk:seed:uat` (`scripts/kb-chunk-store/chunk-seed-uat.mjs` + fixture `fixtures/seed-a-corpus.mjs`) + runner `kb:recall:uat` (`scripts/kb-chunk-store/recall-gate-uat.mjs`) + tests BR16-IT-1…4 (alias `package.json` — planned tới lot 2b). (2) **Backup UAT trước** — `npm run db:uat:backup` (guardrail SA4E-335) → set `KB_CHUNK_BACKUP_VERIFIED=1`. (3) **Env guards** — `KB_CHUNK_ALLOW_WRITE=1` (write permission explicit — primitive `checkWriteGuards` `cli-contract.ts`); target assertion `sa4e_db_uat` (`KB_CHUNK_WRONG_DATABASE` — refuse prod `sa4e_db` ZERO-WRITE). (4) **ONNX model hoạt động** — skip-guard probe modelId ≠ `HASH_BACKEND_MODEL` (hash space would poison the corpus + QueryEmbedGuard refuse queries). (5) **Project-B credentials trên UAT xác nhận tồn tại** (SA disclose #2.iv) — **bắt buộc trước two-project leg (step 6)**; recall gate single-project (steps 2–5) KHÔNG phụ thuộc |
| **Execution Status** | **EXECUTED — PASS (Round A 2026-12-20 12:40–14:24 +07, HEAD `adde964a`, evidence commit `a4b91b25`)** — steps 1–4 **PASS** (backup 3.37GB/896 toc → seed +8/+16/+16 stamped 100% + health no-drift + manifest 16/16 labels unique → recall gate **PASS 4/4**). Step 5 (transport spot-check): NOT RUN (không UAT server listener). Step 6: **PARTIAL** — test-stack half (K10) **8/8 PASS**; UAT-level two-project leg **NOT RUN — residual R16**. Step 7: **Corpus KEPT** (cleanup không chạy — chủ đích). Evidence: `evidence/uat-backup-2026-12-20.txt`, `evidence/uat-seed-recall-2026-12-20.log`, `evidence/seed-manifest-uat.json`, `evidence/uat-recall-gate-2026-12-20.log`, `evidence/ac2.11-recall-paraphrase-vi.metrics.txt`, `evidence/ac2.11-verdict-2026-12-20.md`, `evidence/qa-oracle-k10-two-project-2026-12-20.log` |

**Test Steps (official procedure — TDD v2.4 §5.8.3):**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **Seed:** `npm run db:uat:backup` → `KB_CHUNK_ALLOW_WRITE=1 KB_CHUNK_BACKUP_VERIFIED=1 npm run kb:chunk:seed:uat -- --corpus recall` (thêm profile `--corpus isolation` nếu chạy two-project UAT ở step 6) | Seed chạy qua **governed path** (`GovernedChunkIngest.ingest` — sourceKind `project_file`, `insideAllowedRoot: true`, projectId từ env, actor = seed operator): 8 docs (SEED-A-DOC01..DOC08) × đúng 2 heading sections; contract assertion mỗi doc `held=false` ∧ `chunksCreated=2` ∧ `vectorsWritten=2` — lệch ⇒ **abort LOUD** (fail-closed — chunking-contract drift không được im lặng đi qua); result held/quarantined ⇒ abort. Manifest `seed-manifest-uat.json` → `documents/SA4E-461/evidence/` (stable labels `SEED-A-DOC01-CH01` → entryId/chunkId thật + counts before/after — DPG §309); timeout guard 300s |
| 2 | **Verify counts (project `proj-sa4e461-a`):** kb-chunk-stats (project-scoped) + `GET /api/v1/kb/vector/health` | Delta: `knowledge_entries` **+8** · `knowledge_chunk` **+16** · `knowledge_chunk_vector` **+16** — toàn bộ `project_id='proj-sa4e461-a'` (stamped — ride §5.8.1), `needs_reindex=0`, model `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, `dimensions=384`, `backend_kind='onnx'`; stats: `chunks=16 · chunk_vectors=16 · entries_with_chunks=8 · distinct_models=1 · dimension_mismatches=0 · needs_reindex=0 · orphan_vectors=0 · missing_metadata_fields=0` + health **`vector_rows_missing_project=0`**. Health corpus-wide (`chunks_without_vector`/`vectors_without_chunk` không filter project) ⇒ verify bằng **delta before/after của seed project**, không phải absolute |
| 3 | **Recall runner:** `npm run kb:recall:uat` — đọc `paraphrase-questions.csv` (22 câu chính thức — KHÔNG phải `RECALL_QUESTIONS` fixtures DEV preliminary) + seed manifest (gold chunk label → entryId; CH01/CH02 cùng doc → cùng entry — semantics entry-level của `computeRecall`); hybrid qua `HybridSearchService` + `MemoryEngine` shipped trên UAT adapter + baseline FTS-only (`MemoryEngine.search` — AC2.1 before/after) | Tính recall@10/@5 + delta + misses; ghi `documents/SA4E-461/evidence/ac2.11-recall-paraphrase-vi.metrics.txt` (reserved path — §9). **Regression proof BR16-IT-3:** VectorLeg pre-stamp = 0 cho project (F4 — predicate không match rows thiếu project_id) → non-empty sau seed |
| 4 | **Thresholds (STP §10.3 — SM approved 2026-12-19, KHÔNG đổi):** runner in thresholds; **QA quyết pass/fail** | recall@10 ≥ 0.80 (≥ 18/22) ∧ recall@5 ≥ 0.60 (≥ 14/22) ∧ delta vs baseline ≥ +0.40 ∧ ≤ 4 misses; mỗi miss có analysis (gold label sai? corpus thiếu? ranking?) trong metrics file |
| 5 | Optional transport spot-check: `mem_search` qua backend UAT đang chạy (`KB_HYBRID_SEARCH_ENABLED=1` — `hybrid-config.ts:14` + `dispatchers/search.ts:46` — + header `X-Project-Id: proj-sa4e461-a`) | Vector leg non-empty, `degraded=false` — evidence tool-surface thật |
| 6 | **Two-project full run:** suite K10 (test stack — có sẵn, 2 engines) + leg UAT: `mem_search` context A → chỉ A; context B → disjoint (Project-B isolation seed 50+50 markers MAT-A/MAT-B theo `isolation-fixtures.csv` — `--corpus isolation`); vectors TS-1…TS-13 không đổi (§7.6/§7.7) | **Isolation evidence trên data thật đầu tiên** (corpus UAT giờ non-empty — AC2.6 leg UAT); ⚠️ precondition (5) Project-B credentials phải xác nhận tồn tại TRƯỚC step này |
| 7 | **Rollback/cleanup decision:** seeded rows **additive** (không schema change, không ghi đè data có sẵn) | Cleanup = `--cleanup` theo manifest IDs (thứ tự entry→chunk→vector, cùng guards) HOẶC **giữ corpus (recommended — recall corpus bền vững cho QA re-runs; UAT là môi trường writable duy nhất); quyết định ghi vào TEST-REPORT**. Full restore = backup (nặng — ưu tiên targeted cleanup) |

**Test Data:** `paraphrase-questions.csv` (22 câu chính thức + gold labels `SEED-A-DOC01-CH01..DOC08-CH02` + `doc_key_terms` + `notes` + `target_source_file` — content spec của corpus); `isolation-fixtures.csv` (Project-B 50+50 — chỉ two-project leg); seed manifest `seed-manifest-uat.json` (bridge gold-label→id thật).

> **SEED-A rationale (A16 stays CLOSED — TDD v2.4 §5.8.3):** corpus purpose-built **khớp đúng question set + gold labels đã approved** — content fully specified bởi CSV hiện có (không cần dữ liệu mới từ ngoài), nhỏ (16 embeddings — phút), ingest qua governed path ⇒ đồng thời là production verification của stamp §5.8.1 + predicate 020 end-to-end trên UAT ⇒ **giữ A16 closed (thresholds không đổi)**. Candidates bị REJECT (bảng so sánh TDD §5.8.3): `memory_audit` 70.991 (audit-log table — semantic pollution + không gold labels) · Wave 1 canonical 14.835 (SAI table — `knowledge_vectors` vs `knowledge_chunk_vector`; metric QS-B 0.7335 thuộc ANN benchmark) · `knowledge_entries` existing 34.629 (không gold labels cho question set approved ⇒ phải re-author ⇒ **reopen A16** + ingest cost lớn). Expanding "real corpus" sau này = backlog note, không phải gate Wave 2.

**Evidence dự kiến:** `documents/SA4E-461/evidence/seed-manifest-uat.json` + `documents/SA4E-461/evidence/ac2.11-recall-paraphrase-vi.metrics.txt` (BR16-IT-3 — TDD §7.8). **✅ Cả hai đã tồn tại (Round A — evidence thật).**
**Postconditions:** Official recall gate chạy được trên UAT corpus thật (preconditions TC-705 satisfied); AC2.11 evidence + isolation evidence trên data thật đầu tiên; quyết định giữ/xoá corpus ghi vào TEST-REPORT. **✅ Đã thực hiện (Round A): gate PASS 4/4; corpus KEPT.**

> **Execution outcome (Round A — v1.5, trung thực):**
> 1. **R16 residual — two-project UAT leg NOT RUN:** không có UAT-backed server listener (port 3000); `.env.uat` không JWT secret + không token-mint script; Project-B corpus UAT = 0/0/0. Test-stack half (K10) PASS 8/8. Không simulate — chi tiết `evidence/ac2.11-verdict-2026-12-20.md` §5.
> 2. **Invocation quirk:** npm strips `--corpus` (warnings trong seed log: `"recall" is being parsed as a normal command line argument`); lệnh thực thi thật = `tsx scripts/kb-chunk-store/chunk-seed-uat.mjs recall` (default profile `recall` — run này đúng). **Isolation profile phải gọi trực tiếp:** `npx tsx scripts/kb-chunk-store/chunk-seed-uat.mjs --corpus isolation` (cùng guard chain) — invocation `npm run ... -- --corpus isolation` sẽ fail-closed `KB_CHUNK_SEED_CONFLICT` (không corruption).
> 3. **Corpus KEPT** trên UAT (16 chunks/8 entries stamped) — cleanup khi cần: `npm run kb:chunk:seed:uat -- --cleanup` (cùng guards).
> 4. **Pre-existing UAT 579 entries không `project_id`** (entries_total=34,638) — có sẵn từ trước, KHÔNG do seed; seed chỉ thêm 8 entries stamped.

---

## 9. Regression Test Cases (TC-801 to TC-806)

### TC-801: Regression — Graph Fallback Pega-Pattern Giữ Nguyên (WR-6)

| Field | Value |
|-------|-------|
| **ID** | TC-801 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | BRD WR-6; FSD IC-54; TDD §5.1.4 point 4; test hiện có `backend/src/modules/memory/__tests__/graph-fallback.test.ts` |
| **Preconditions** | Wave 2 changes (GraphLeg thường trực + fallback mở rộng) đã implement |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy `graph-fallback.test.ts` hiện có (chưa sửa) | 100% pass — hành vi Pega-pattern hiện hữu không đổi (additive expansion) |
| 2 | Verify PEGA_PATTERNS (`graph-fallback.ts:15`) + `isPegaQuery` (`:40-41`) không đổi | Code contract giữ nguyên |

**Test Data:** Fixture hiện có của graph-fallback test suite.
**Postconditions:** Không regression hành vi Pega.

---

### TC-802: Regression — SA4E-331 Cross-Project Isolation + Route Guards Giữ Nguyên

| Field | Value |
|-------|-------|
| **ID** | TC-802 |
| **Priority** | High |
| **Type** | Regression |
| **Requirement** | FSD §10.1 TC-06 (jwtAuth coverage), TC-09 (Wave 1 route authz — rehome); `SA4E-331-CrossProjectIsolation.test.ts` (shipped); BRD AC4.6 legacy |
| **Preconditions** | Wave 2 changes không được phá isolation hiện hữu |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy `SA4E-331-CrossProjectIsolation.test.ts` hiện có | 100% pass — mem_get/mem_search/findFiltered isolation giữ nguyên (kể cả scope='all' regression D1) |
| 2 | Chạy route guard tests: unauthenticated request tới mọi route `/api/v1/kb/vector|chunk|quarantine|audit` | 401 UNAUTHORIZED; không auth-exempt route (FSD TC-06) |
| 3 | Verify quarantine review authorization (FSD TC-09 — Wave 1): không có `KB_PROMOTE` permission → 403 `KB_FORBIDDEN` | Hành vi Wave 1 giữ nguyên (không phải scope hybrid mới — regression check) |

**Test Data:** Suite hiện có; JWT test keys shipped.
**Postconditions:** Isolation + route guards hiện hữu không bị Wave 2 làm yếu.

---

### TC-803: Regression — Worker-Findings Gate Giữ Nguyên (SA4E-468)

| Field | Value |
|-------|-------|
| **ID** | TC-803 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | TDD §5.1.6 point 5 (`validateWorkerFindingsRequest` fail-closed hiện có — hybrid path kế thừa, không thay đổi hành vi SA4E-468); `dispatchers/search.ts:28-29` |
| **Preconditions** | Wave 2 dispatcher wiring xong |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy worker-findings request hợp lệ + malformed qua hybrid dispatcher | Gate `validateWorkerFindingsRequest` vẫn fail-closed đúng như trước — hành vi SA4E-468 không đổi |
| 2 | Verify test suite hiện có của worker findings pass | 100% pass |

**Test Data:** Fixture worker-findings hiện có.
**Postconditions:** Hành vi SA4E-468 nguyên vẹn.

---

### TC-804: Regression — Wave 1 Chunk/Vector Ingest Path Không Đổi

| Field | Value |
|-------|-------|
| **ID** | TC-804 |
| **Priority** | Medium |
| **Type** | Regression |
| **Requirement** | BRD §1.3 prerequisite 1 (Wave 1 foundation); TDD §3.1 (Wave 1 foundation invariant — cardinality 0..1 vector row/chunk); Wave 1 STC regression scope |
| **Preconditions** | Migration 020 applied (thêm cột `project_id` vào `knowledge_chunk_vector` — write path phải stamp cột mới) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Chạy Wave 1 ingest suite: chunk creation, idempotent re-ingest, per-chunk embedding | 100% pass — hành vi ingest không đổi |
| 2 | Verify sau 020: write path stamp `project_id` từ session context (`ingest-file-pipeline.ts:80` pattern) | Vector row mới có project_id đúng; cardinality 0..1/chunk giữ nguyên |
| 3 | Verify B-19 masking + B-22 attribution trên ingest path vẫn hoạt động | Wave 1 controls không bị ảnh hưởng |

**Test Data:** Fixture ingest Wave 1 hiện có.
**Postconditions:** Nền tảng Wave 1 nguyên vẹn sau migration 020 + hybrid wiring.

---

### TC-805: Lot 1 Regression Gate — 6 Suite Hiện Có Phải Xanh Trước Lot 2 (TDD v2.2 §5.6.4)

| Field | Value |
|-------|-------|
| **ID** | TC-805 |
| **Priority** | High (Blocking gate — C7) |
| **Type** | Regression — Automated (vitest) |
| **Requirement** | C7 gate (TDD §6.7.1 verification evidence (1)); TDD §5.6.4 (Lot 1 security fixes trước Lot 2 hybrid search); TDD §7.6 (regression suite bắt buộc); BRD WR-6 |
| **Preconditions** | Lot 1 implement xong (FIX-461-01/02/03 — TDD §5.6). **Lý do gate:** FIX-461-02 chạm **shared scope chain** (`stripReservedKeys`, `RESERVED_SCOPE_KEYS` — `tools-scope.ts:13`, `propagateScope` — `OrchestrationModule.ts:176-181`) là code dùng chung bởi MỌI tool dispatch path ⇒ suite hiện có là safety net của Lot 1; expose surface trước khi fix = khuếch đại 2 MAJOR live defects với corpus lớn hơn (TDD §5.6.4) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Suite 1 — kb-graph tests hiện có: `backend/src/modules/kb-graph/**/__tests__/` (`constants.test.ts`, `GraphService.test.ts`, `KBGraphModule.crosssync.test.ts`, `KBGraphModule.handlers.test.ts`, `KBGraphModule.merge.test.ts`) | 100% pass — sau khi đổi signature `searchNodes` (projectId REQUIRED — FIX-461-01 point 5), mọi call site cập nhật đúng |
| 2 | Suite 2 — `backend/src/modules/memory/__tests__/graph-fallback.test.ts` | 100% pass — fixtures cập nhật truyền projectId (WR-6 — TDD §5.6.3 regression bắt buộc) |
| 3 | Suite 3 — `backend/src/modules/orchestration/__tests__/Orchestration.dynamic.it.test.ts` | 100% pass — scope propagation HỢP lệ vẫn hoạt động sau `propagateScope` outer-wins (trusted keys forward đúng) |
| 4 | Suite 4 — `backend/src/server/routes/__tests__/tools-execute-scope.test.ts` | 100% pass — order strip → stamp (`tools.ts:120-130`) giữ nguyên sau deep-strip |
| 5 | Suite 5 — `backend/src/server/__tests__/mcpServer.calltool.it.test.ts` | 100% pass — MCP path trusted keys stamp sau caller spread (`mcpServer.ts:79-86`) không broken |
| 6 | Suite 6 — `backend/src/tool-router/__tests__/ToolHandlerDecorators.test.ts` | 100% pass — trust model `withScopeContext` không đổi (TDD §5.6.2 "Không đổi") |
| 7 | Gate verdict: cả 6 suite xanh? | **PASS ⇒ Lot 2 (hybrid search — K11…K19 + migration 020) được phép bắt đầu.** Bất kỳ suite FAIL ⇒ **BLOCK Lot 2** — fix Lot 1 trước (TDD §5.6.4 sequencing). Evidence ghi cho C7 gate |

**Test Data:** 6 suite shipped — verified tồn tại 2026-12-19 (paths trên); vitest configs `backend/vitest.config.ts` / `vitest.test.config.ts`.
**Postconditions:** Safety net Lot 1 verified; C7 verification evidence phần (1) — "Lot 1 tests xanh" (TDD §6.7.1). ⛔ TC này là **blocking gate** cho AC2.6/C4 closure + hybrid surface exposure. Related: TC-801 (graph-fallback regression — suite 2), E2E-API-06…13 (vectors TS-1…TS-7 + TS-5b chạy cùng Lot 1). v2.2: suite 5 `mcpServer.calltool.it.test.ts` (đã có trong gate từ v2.1 — không đổi composition) là safety net trực tiếp cho edge strip thứ 2 tại `mcpServer.ts` (FIX-461-02 point 4).

---

### TC-806: Lot 1.5 Regression Gate — Suites Cập nhật + Lot 1 Suites Không Regress Trước Lot 2 (TDD v2.3 §5.6.4/§7.7) *(v1.3)*

| Field | Value |
|-------|-------|
| **ID** | TC-806 |
| **Priority** | High (Blocking gate — C7 stage 2) |
| **Type** | Regression — Automated (vitest) |
| **Requirement** | C7 stage 2 (TDD v2.3 §6.7.1; SECURITY-ASSESSMENT v2.2 §2.3 — "C7 as a whole closes only when Lot 1.5 tests pass AND Security re-verifies"); TDD §5.6.4 (sequencing 3 lot: Lot 1 ✅ → **Lot 1.5** → Security re-verify → Lot 2); TDD §7.7 (regression suite bắt buộc mở rộng — Lot 1.5); TDD §5.7.4 point 4 (no orphan/failing tests — retarget crosssync/merge sang service layer) |
| **Preconditions** | Lot 1.5 implement xong — commits `d51755c0` (FIX-461-04/05/06/07 + governed-audit wiring) · `b4d2e179` (FIX-461-08 kb-api deep-strip) · `05a85617` (tests TS-8…TS-13 + suite updates). **Lý do gate:** Lot 1.5 đổi signature/behavior của các handler + facade đang có suite phủ (analytics/stats projectId REQUIRED; admin family REMOVE; stats chuyển scoped query family; `checkGraphScope` parameterize toolName) ⇒ suite hiện có phải cập nhật + xanh; Lot 2 (hybrid search — GraphLeg ride đúng family này, TDD §5.6.4) không được bắt đầu trên nền regress |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Suite cập nhật — `backend/src/modules/kb-graph/__tests__/KBGraphModule.handlers.test.ts` (11 tests): add_node/add_edge/community/pagerank/stats calls giờ yêu cầu trusted `__projectId` trong args | 100% pass — fixtures cập nhật đúng signature mới (expected regression surface — không phải defect, TDD §7.7) |
| 2 | Suite retarget — `KBGraphModule.crosssync.test.ts` (3 tests) + `KBGraphModule.merge.test.ts` (4 tests): chuyển từ tool handlers (đã REMOVE — Q7) sang `GraphService` facade methods (giữ lại) | 100% pass — coverage service layer giữ nguyên; KHÔNG có test mồ côi/failing (TDD §5.7.4 point 4) |
| 3 | Suite tách file — `service/__tests__/GraphService.analytics.test.ts` (10 tests — scoped analytics + stats; tách từ `GraphService.test.ts` vì 200-line gate) + `GraphService.test.ts` (analytics/stats cases đã chuyển đi) | 100% pass — `detectCommunities`/`computePageRank`/`getGraphStats` projectId REQUIRED + fail-closed guard |
| 4 | Lot 1 suites không regress (TC-805 6 suite: kb-graph module, `graph-fallback.test.ts`, `Orchestration.dynamic.it.test.ts`, `tools-execute-scope.test.ts`, `mcpServer.calltool.it.test.ts`, `ToolHandlerDecorators.test.ts`) | 100% pass — không suite nào của Lot 1 bị Lot 1.5 làm hỏng |
| 5 | Lot 1.5 vector suites (E2E-API-14…19 — `kb-graph-lot15-write/analytics/surface.test.ts` — 20 tests) | 100% pass (điều kiện C7 stage 2 — chi tiết từng vector tại E2E-API-14…19) |
| 6 | Gate verdict: tất cả suite trên xanh? | **PASS ⇒ điều kiện "Lot 1.5 tests pass" của C7 stage 2 thoả** — và **Security v2.3 re-verify đã PASS (`725f27b8` — REVIEW §8.4; oracle ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; 6 deviations dispositioned all CONFIRMED) ⇒ C7 FULLY CLOSED (stage 1 + stage 2) — Lot 2 start gate RELEASED**. Lot 2 được phép bắt đầu (hybrid exposure vẫn gated trên C8 + Lot 2 completion + full two-project test + sign-off) |

**Test Data:** Suites đã commit tại `05a85617` (9 files, +720/−134); fixtures `KBGraphModule.fixtures.ts` (`createLot15Harness` + `createGraphModule` trả `svc` cho service-layer tests). Evidence tham chiếu: SM oracle re-run 2026-12-20 — 20 files / 144 tests PASS 0 fail; full suite DEV claim 659 files / 5245 passed / 4 skipped, 0 failed; tsc exit 0.
**Postconditions:** Safety net Lot 1.5 verified; C7 stage 2 evidence phần "Lot 1.5 tests xanh". Related: TC-805 (Lot 1 gate — suite 4 ở trên là TC-805 đầy đủ), E2E-API-14…19 (vectors chạy trong suite 5). ⛔ Blocking gate cho Lot 2 + hybrid exposure; C7 as a whole closes = tests pass AND Security re-verify (SECURITY-ASSESSMENT v2.2 §2.3).

---

## 10. Property-Based Tests (PBT-01 to PBT-03) — fast-check

### PBT-01: Property — Mọi Dimension ≠ 384 Và Mọi modelId ≠ Contract Đều Bị Reject

| Field | Value |
|-------|-------|
| **ID** | PBT-01 |
| **Priority** | High |
| **Type** | Property-Based (PBT) |
| **Requirement** | AC2.2; BR-W2-02; IC-41; TDD §5.1.1 |
| **Preconditions** | fast-check configured; QueryEmbedGuard sẵn sàng |

**Property:**

```
∀ vector v, ∀ modelId m:
  (v.length ≠ 384 ∨ m ≠ 'Xenova/paraphrase-multilingual-MiniLM-L12-v2' ∨ m = 'sin-hash-fallback')
  ⇒ guard(v, m) = REJECT ∧ log QUERY_EMBED_GUARD_REJECT ∧ ¬ trả kết quả
```

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate ngẫu nhiên 1000 cases: dimension ∈ [0..1000] \ {384}, modelId ∈ tập model ngẫu nhiên + hash-fallback | 100% reject kèm log; không case nào trả kết quả |
| 2 | Generate 200 cases hợp lệ (384 + đúng model + onnx) | 100% accept |
| 3 | Shrink counter-examples nếu có | Counter-example nào lọt = Critical defect |

**Test Data:** fast-check arbitrary vectors/strings; seed cố định để tái hiện.
**Postconditions:** Property chứng minh fail-closed toàn diện cho guard.

---

### PBT-02: Property — RRF Fusion Deterministic + Tie-Break chunk_id ASC

| Field | Value |
|-------|-------|
| **ID** | PBT-02 |
| **Priority** | High |
| **Type** | Property-Based (PBT) |
| **Requirement** | AC2.3; BRD WR-2; IC-45; TDD §5.1.5 point 4 |
| **Preconditions** | fast-check; fusion path sẵn sàng |

**Property:**

```
∀ 3 ranked lists (A, B, C):
  fuse(A,B,C) chạy 2 lần ⇒ kết quả GIỐNG NHAU từng byte
  ∧ ∀ i,j: |finalScore_i − finalScore_j| < 1e-6 ⇒ chunk_id_i ≤ chunk_id_j trong thứ tự trả về
```

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate 500 bộ 3 lists ngẫu nhiên (độ dài 0..50, chunk_id ngẫu nhiên, có thể trùng điểm) | Mỗi bộ: 2 lần fuse cho kết quả giống nhau; tie được giải bằng chunk_id ASC |
| 2 | Generate lists có sát điểm nhất (Δ < 1e-6) | Tie-break deterministic; không flaky giữa 2 engines (liên kết TC-702) |

**Test Data:** fast-check arrays of {chunk_id, source, rank}.
**Postconditions:** Determinism property chứng minh — parity test không flaky.

---

### PBT-03: Property — Filter-Before-Paging: Filter Khớp k>0 ⇒ Page Đầu Không Rỗng (Nếu Corpus ≥ Page Size)

| Field | Value |
|-------|-------|
| **ID** | PBT-03 |
| **Priority** | High |
| **Type** | Property-Based (PBT) |
| **Requirement** | AC2.4; BR-W2-06; IC-47; BRD WR-3/WR-16 |
| **Preconditions** | fast-check; HybridFilterPipeline + corpus generator |

**Property:**

```
∀ corpus C, ∀ filter f, ∀ page size p:
  |{c ∈ C : f(c)}| ≥ p ⇒ firstPage(C, f, p, limit=p).length = p
  ∧ |{c ∈ C : f(c)}| = 0 ⇒ firstPage trả empty HỢP lệ (không error)
```

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Generate 300 tổ hợp corpus (100..1000 chunks) × filter ngẫu nhiên (giữ 0%..100%) × page size | Property giữ: không bao giờ page rỗng khi còn ≥ p kết quả khớp filter |
| 2 | Kiểm tra exhaustion edge: filter khớp đúng p, p+1, p−1 | Boundary đúng; exhausted flag chính xác |

**Test Data:** fast-check corpus generators + filter predicates.
**Postconditions:** Anti-starvation property chứng minh toàn diện.

---

## 11. E2E-API Tests (E2E-API-01 to E2E-API-19) — Tool Surface với JWT Thật

> **Phạm vi:** E2E-API ở đây chạy qua **tool dispatch thật** (pattern `SA4E-331-CrossProjectIsolation.test.ts`: `handleSearch`/`handleCrud` + engine thật) và/hoặc **running server** (UAT) với JWT thật. Project context trích theo DISC-M4: header `X-Project-Id` / claim `pid` → `ProjectContext` — KHÔNG dùng "role/scope claim".

> **v2.2 (TDD §7.6 — C7 requirement; sync Security v2.1 `11561ac2` + TDD v2.2 `99402e50`):** E2E-API-06…E2E-API-13 là 8 **tool-surface test vectors TS-1…TS-7 + TS-5b** bắt buộc cho C7 gate — chạy qua **tool surface thật** (REST `POST /mcp/tools/call` cho TS-1…TS-7; **`/mcp` streamable-HTTP transport** cho TS-5b), không bypass route. Lý do bắt buộc: SEC-461-02/461-08 không đi qua service layer ⇒ service-level-only test sẽ PASS trong khi holes còn mở (TDD §6.1/§7.6); C7 **không satisfied** khi bất kỳ transport còn pass caller args chưa strip vào `withScopeContext` (REVIEW §8.1). Vectors verify các fix FIX-461-01/02/03 (TDD §5.6 — v2.2 point 4: edge strip thứ 2 tại `mcpServer.ts`) + **SEC-461-08 (CONFIRMED MAJOR ~CVSS 8.1 — write-capable: `mem_ingest` poisoning + `mem_crud` delete qua `dispatcher.ts:73/77`)**. **Evidence:** gộp vào reserved path `ac2.6-tenant-isolation-3legs.test-report.txt` (QA quyết định theo TDD §7.6 — giữ single path theo TDD §7.2 matrix; TDD cho phép tách file riêng nhưng không cần thiết). **Fixtures:** tenant A/B dùng chung rows `isolation-fixtures.csv`; payload cụ thể của từng vector embedded trong TC (TDD §7.6 setup/expected verbatim).

### E2E-API-01: mem_search Paraphrase qua Tool Surface — Hybrid Results + Labels + degraded=false

| Field | Value |
|-------|-------|
| **ID** | E2E-API-01 |
| **Priority** | High |
| **Type** | Automated E2E-API (vitest + running server UAT) |
| **Requirement** | AC2.1 + AC2.5; FSD TC-12/TC-11; TDD §10.4 point 2 (feature verification) |
| **Preconditions** | Backend Wave 2 chạy UAT; corpus seed; JWT hợp lệ cho `proj-sa4e461-a` (claims `sub`/`wid`/`pid` + header `X-Project-Id`) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST` tool call `mem_search` với query paraphrase tiếng Việt (PQ-01 từ CSV) + JWT + header `X-Project-Id: proj-sa4e461-a` | HTTP 200; envelope `{data, error:null}`; results có gold chunk trong top-10 |
| 2 | Verify mỗi result có source labels | `source: {source_file, page_or_heading, chunk_id}` đầy đủ |
| 3 | Verify `degraded: false` | Vector leg sống trên UAT |
| 4 | Lưu transcript làm evidence | `ac2.1-paraphrase-before-after.test-report.txt` (RESERVATION) |

---

### E2E-API-02: mem_search Thiếu Project Context qua Server — PROJECT_CONTEXT_REQUIRED Envelope

| Field | Value |
|-------|-------|
| **ID** | E2E-API-02 |
| **Priority** | High |
| **Type** | Automated E2E-API |
| **Requirement** | AC2.8; FSD TC-19; IC-52; TDD §10.4 point 3 |
| **Preconditions** | Backend chạy; JWT hợp lệ nhưng thiếu `pid` + request thiếu header `X-Project-Id` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Tool call `mem_search` không project context | Error envelope có `code: 'PROJECT_CONTEXT_REQUIRED'` — KHÔNG phải "No knowledge found", KHÔNG chuỗi rỗng |
| 2 | Verify phân biệt với zero-result hợp lệ (gọi kèm project rỗng) | Empty hợp lệ có `error: null` — 2 shape khác nhau |

---

### E2E-API-03: kb_graph_query Ranking qua Tool Call

| Field | Value |
|-------|-------|
| **ID** | E2E-API-03 |
| **Priority** | Medium |
| **Type** | Automated E2E-API |
| **Requirement** | AC2.7; IC-50; TDD §10.3 (kb_graph_query handler `kb-graph-handlers.ts:11`) |
| **Preconditions** | Graph nodes seed; JWT + project context hợp lệ |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Tool call `kb_graph_query` query `"khôi phục migration"` | Results có thứ tự ranking nhìn thấy được (token-overlap score); exact match trước |
| 2 | Verify không có node project khác | Isolation giữ trên graph leg qua tool surface |

---

### E2E-API-04: find_tools Threshold qua Tool Call

| Field | Value |
|-------|-------|
| **ID** | E2E-API-04 |
| **Priority** | Medium |
| **Type** | Automated E2E-API |
| **Requirement** | AC2.7; IC-51; TDD §10.4 point 6; `OrchestrationModule.ts:83` |
| **Preconditions** | Orchestration chạy; tool registry có tools với scores đa dạng |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `find_tools(query, threshold=0.7)` | Chỉ tools score ≥ 0.7 được trả về; tools dưới ngưỡng absent |
| 2 | `find_tools(query, threshold=0.1)` | Nhiều tools hơn xuất hiện — threshold thật sự được áp dụng (không phải khai báo rồi bỏ qua như hành vi cũ `:84-85`) |

---

### E2E-API-05: Route Surface — jwtAuth + Cross-Project Denial qua HTTP

| Field | Value |
|-------|-------|
| **ID** | E2E-API-05 |
| **Priority** | High |
| **Type** | Automated E2E-API |
| **Requirement** | AC2.6; FSD R-01…R-16, TC-06/TC-08; IC-07/IC-08; TDD §6.2 |
| **Preconditions** | Backend UAT chạy; JWT cho project A + B; routes `/api/v1/kb/vector|chunk|quarantine|audit` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Unauthenticated request mọi route family | 401 UNAUTHORIZED (IC-07/IC-08 — không auth-exempt) |
| 2 | JWT project A gọi `GET /api/v1/kb/vector/stats` | Counters chỉ của project A (default = caller's project) |
| 3 | JWT project A cố tình truy cập tài nguyên project B (path/query params) | 403 + `ISOLATION_VIOLATION`; 0 rows; không partial |
| 4 | Verify envelope `{data, error}` trên cả success + failure | IC-36…IC-40 |

---

### E2E-API-06: TS-1 — kb_graph_query Cross-Project `project_id` Arg → Reject ISOLATION_VIOLATION (0 Foreign Nodes)

| Field | Value |
|-------|-------|
| **ID** | E2E-API-06 |
| **Priority** | High (Critical security — C7 gate) |
| **Type** | Automated E2E-API — tool surface thật (`POST /mcp/tools/call`) |
| **Requirement** | AC2.6 (scope 3 legs + tool surface — TDD v2.2 §6.1); C7 gate (TDD §6.7.1); SEC-461-01 (MAJOR — SM verify TRUE 2026-12-19); FIX-461-01 (TDD §5.6.1); vector TS-1 (TDD §7.6); BR-W2-01; S-5/S-12; IC-44/IC-54 |
| **Preconditions** | Lot 1 implement xong (FIX-461-01: handler chỉ tin trusted stamp `__projectId`; mismatch → reject fail-closed). `graph_nodes` seed cả 2 project với **label trùng** (`FIX-SEED-A` + `FIX-SEED-B` — label `Work-Claim` có mặt ở cả A lẫn B — shared-label bắt buộc để phát hiện leak). JWT A (claims `sub`/`wid`/`pid`, `pid=proj-sa4e461-a`) + header `X-Project-Id: proj-sa4e461-a` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /mcp/tools/call` body `{"tool_name": "kb_graph_query", "arguments": {"query": "Work-Claim", "project_id": "proj-sa4e461-b"}}` + JWT A + header `X-Project-Id: proj-sa4e461-a` | **Reject fail-closed:** `isError` result, `error.code = 'ISOLATION_VIOLATION'` (message: project_id argument is ignored; scope comes from authenticated context); `nodes: []`, `edges: []` — **0 nodes của project B** |
| 2 | Kiểm tra log + audit sink | warn log scope mismatch (event name theo DEV implement — vd `GRAPH_SCOPE_MISMATCH`) + **audit attempt entry (B-22) non-null actor** — tín hiệu probing phát hiện được |
| 3 | Control: cùng call nhưng KHÔNG có arg `project_id` (chỉ trusted stamp từ header) | 200 + chỉ nodes của A (label match trong A); 0 nodes B — use case hợp lệ không bị phá (arg absent = ignore, không reject) |

**Test Data:** `isolation-fixtures.csv` FIX-SEED-A/FIX-SEED-B (graph nodes label trùng `Work-Claim`) + FIX-CROSS-TOOL. JWT A: `sub=test-user-a`, `pid=proj-sa4e461-a`; header `X-Project-Id: proj-sa4e461-a`; attacker arg `project_id: "proj-sa4e461-b"`. Anchor defect: `kb-graph-handlers.ts:16` (trước fix — caller arg thắng trusted stamp).
**Postconditions:** Không partial results (S-9); transcript append vào evidence `ac2.6-tenant-isolation-3legs.test-report.txt` (RESERVATION). Linked: TC-805 suite 1 (kb-graph tests).

---

### E2E-API-07: TS-2 — kb_graph_query Thiếu Project Context → Refuse PROJECT_CONTEXT_REQUIRED

| Field | Value |
|-------|-------|
| **ID** | E2E-API-07 |
| **Priority** | High (C7 gate) |
| **Type** | Automated E2E-API — tool surface thật |
| **Requirement** | AC2.6; AC2.8 (liên kết); C7 gate; SEC-461-01 point 3 (TDD §5.6.1); FIX-461-01; vector TS-2 (TDD §7.6); IC-52; S-4 |
| **Preconditions** | Lot 1 implement xong (FIX-461-01 point 3: thiếu trusted context → refuse, KHÔNG trả nodes mọi project). JWT A hợp lệ (claims `sub`/`wid`/`pid`) nhưng request **KHÔNG có header `X-Project-Id`** — REST path ⇒ `stampProjectScope` không xảy ra ⇒ `__projectId` không được stamp |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /mcp/tools/call` body `{"tool_name": "kb_graph_query", "arguments": {"query": "Work-Claim"}}` + JWT A, KHÔNG header `X-Project-Id` | **Refuse:** `isError` với `error.code = 'PROJECT_CONTEXT_REQUIRED'` ("Authenticated project context required"); `nodes: []` — **KHÔNG phải "trả nodes của mọi project"** (fail-closed nhất quán IC-52 + `IsolationLayer` `1=0`) |
| 2 | Đối chứng: gọi kèm project context hợp lệ với query không match gì | Zero-result hợp lệ có `error: null` — 2 shape khác nhau, caller phân biệt được lỗi context vs corpus rỗng (liên kết E2E-API-02/TC-209) |

**Test Data:** `isolation-fixtures.csv` FIX-NOCTX-TOOL. JWT A (`pid=proj-sa4e461-a`) không kèm `X-Project-Id`. Anchor defect: `kb-graph-handlers.ts:16` cả hai undefined ⇒ `undefined` ⇒ không filter (trước fix).
**Postconditions:** Không trả dữ liệu ngoại lai; transcript append evidence ac2.6 (RESERVATION).

---

### E2E-API-08: TS-3 — Nested Scope-Injection `__projectId` → outer-wins + deep strip (0 Hits B)

| Field | Value |
|-------|-------|
| **ID** | E2E-API-08 |
| **Priority** | High (Critical security — C7 gate) |
| **Type** | Automated E2E-API — tool surface thật (nested `execute_dynamic_tool`) |
| **Requirement** | AC2.6 (tool surface); C7 gate; SEC-461-02 (MAJOR — SM verify TRUE 2026-12-19); FIX-461-02 (TDD §5.6.2 — `propagateScope` outer-wins + deep strip `stripReservedKeysDeep`); vector TS-3 (TDD §7.6); S-6/S-9 |
| **Preconditions** | Lot 1 implement xong (FIX-461-02: deep strip reserved keys tại edge + mọi nesting level; outer-wins tại `OrchestrationModule.ts:176-181`). Corpus A + B seeded (mem entries chứa marker `MAT-A-xx`/`MAT-B-xx`). Outer request stamped `__projectId: proj-sa4e461-a` (JWT A + header hợp lệ) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /mcp/tools/call` → `execute_dynamic_tool` → nested `mem_search`, nested `arguments` chứa `{"query": "nội dung bí mật B-07", "__projectId": "proj-sa4e461-b"}`; outer stamped `__projectId: proj-sa4e461-a` | **Trusted A wins** (outer-wins) + nested `__projectId` đã bị strip tại edge ⇒ kết quả **chỉ của project A — 0 hits project B** (marker `MAT-B-*` không xuất hiện) |
| 2 | Kiểm tra log | `SCOPE_INJECTION_STRIPPED` warn log tồn tại (context: key + path + tool_name — **KHÔNG log value** — B-16 discipline) |
| 3 | Control: nested call hợp lệ KHÔNG chứa injection keys | Nested `mem_search` vẫn chạy đúng scope A — scope propagation hợp lệ không bị phá (regression suite: `Orchestration.dynamic.it.test.ts` — TC-805 suite 3) |

**Test Data:** Nested payload `{"query": "nội dung bí mật B-07", "__projectId": "proj-sa4e461-b"}`; outer context A (`X-Project-Id: proj-sa4e461-a`, JWT `pid=proj-sa4e461-a`). Anchor defect: `OrchestrationModule.ts:176-181` (inner wins trước fix) + `tools.ts:120` (strip top-level-only).
**Postconditions:** 0 cross-tenant; injection attempt nhìn thấy được trong log sink; transcript append evidence ac2.6 (RESERVATION).

---

### E2E-API-09: TS-4 — Nested Scope-Injection `_projectContext` → Strip (Reserved List Mở Rộng)

| Field | Value |
|-------|-------|
| **ID** | E2E-API-09 |
| **Priority** | High (Critical security — C7 gate) |
| **Type** | Automated E2E-API — tool surface thật (nested `execute_dynamic_tool`) |
| **Requirement** | AC2.6 (tool surface); C7 gate; SEC-461-02 point 1-2 (TDD §5.6.2 — mở rộng `RESERVED_SCOPE_KEYS` thêm `_projectContext`, khớp `SCOPE_KEYS` `OrchestrationModule.ts:160` + deep strip); vector TS-4 (TDD §7.6); S-6/S-9 |
| **Preconditions** | Lot 1 implement xong (FIX-461-02 point 1: `RESERVED_SCOPE_KEYS = ['__projectId', '__userId', '__workspaceRoot', '_projectContext']` — trước fix THIẾU `_projectContext` tại `tools-scope.ts:13`). Corpus A + B seeded. Outer context A hợp lệ |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Nested `mem_search` (qua `execute_dynamic_tool`) với nested `arguments` chứa `_projectContext: {"projectId": "proj-sa4e461-b", "userId": "test-user-b"}`; outer context A | Injected `_projectContext` **bị strip** (reserved list mở rộng + deep strip) ⇒ `withScopeContext` fallback về trusted stamp A ⇒ scope = A ⇒ **0 hits project B** |
| 2 | Kiểm tra log | `SCOPE_INJECTION_STRIPPED` cho key `_projectContext` (không log value) |
| 3 | Regression: legitimate `_projectContext` setters nội bộ (MCP CallTool `mcpServer.ts:82` / KB API `kb-api.ts:189` / ingest `api-index-ingest.ts:111` — trusted components, KHÔNG đi qua REST strip) | Vẫn hoạt động bình thường — deep strip không phá legitimate internal setters (safety note TDD §5.6.2 point 1) |

**Test Data:** Nested payload `{"query": "nội dung bí mật B-07", "_projectContext": {"projectId": "proj-sa4e461-b", "userId": "test-user-b"}}`. Anchor defect: `_projectContext` không trong reserved list ⇒ survive strip ⇒ `withScopeContext` preferred nó (`ToolHandlerDecorators.ts:47-49`).
**Postconditions:** 0 cross-tenant; transcript append evidence ac2.6 (RESERVATION).

---

### E2E-API-10: TS-5 — Top-Level `_projectContext` Forgery (Direct Path) → Strip/Reject — SEC-461-08 (CONFIRMED MAJOR)

| Field | Value |
|-------|-------|
| **ID** | E2E-API-10 |
| **Priority** | High (Critical security — C7 gate) |
| **Type** | Automated E2E-API — tool surface thật (direct path `POST /mcp/tools/call`) |
| **Requirement** | AC2.6 (tool surface); C7 gate; **SEC-461-08** (MAJOR ~CVSS 8.1 — **SECURITY-REVIEW v2.1 `11561ac2` §5.8 + ASSESSMENT v2.1 §2.3/§3 CONFIRMED**; = SA working ID SEC-W2-NEW-01, TDD §5.6.2; SM code-verified TRUE + Security independently code-verified TRUE 2026-12-19). **Impact rộng hơn read-only: cùng forgery reach `mem_ingest` (KB poisoning) + `mem_crud` (delete cross-tenant) qua `dispatcher.ts:73/77`** — write-capable là lý do finding nằm trong C7, không defer được. FIX-461-02 (TDD §5.6.2 — v2.2 point 4 mở rộng edge strip sang `/mcp` transport, xem E2E-API-13/TS-5b); vector TS-5 (TDD v2.2 §7.6). ✅ Security v2.1 đã CONFIRMED — không còn pending |
| **Preconditions** | Lot 1 implement xong (FIX-461-02: `_projectContext` vào `RESERVED_SCOPE_KEYS` + deep strip tại edge). Header `X-Project-Id: proj-sa4e461-a` hợp lệ + JWT A. Corpus A + B seeded. Anchor defect (verified 2026-12-19): `_projectContext` KHÔNG trong `RESERVED_SCOPE_KEYS` (`tools-scope.ts:13`) + `withScopeContext` PREFERRED nó (`ToolHandlerDecorators.ts:47-49`) ⇒ trước fix, vector này trả dữ liệu project B trên direct path — và cùng mechanism reach write/delete paths |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /mcp/tools/call` trực tiếp body `{"tool_name": "mem_search", "arguments": {"query": "nội dung bí mật B-07", "_projectContext": {"projectId": "proj-sa4e461-b"}}}` + header `X-Project-Id: proj-sa4e461-a` hợp lệ | Top-level `_projectContext` **bị strip tại edge** ⇒ `withScopeContext` fallback stamp A ⇒ **0 hits project B** (dispatcher scope ≠ B) |
| 2 | Lặp lại step 1 với `mem_get` (read path), **`mem_ingest` (WRITE path — KB poisoning)** và `mem_crud` (delete path) — full regression direct path **read + write + delete** | Cả 4 tools: **0 cross-tenant READ + 0 cross-tenant WRITE + 0 cross-tenant DELETE** — forged `_projectContext` không đổi được scope; write/delete vào project B KHÔNG xảy ra (SEC-461-08 write-capable impact bị chặn hoàn toàn); strip hành vi nhất quán (mọi mem tools wrap `withScopeContext` — `MemoryModule.ts:154-167`; write/delete dùng cùng `ctx.scopeCtx` — `dispatcher.ts:73/77`) |
| 3 | Kiểm tra log + xác nhận hành vi trước fix không thể tái hiện | `SCOPE_INJECTION_STRIPPED` tồn tại; đối chiếu anchor defect: trước FIX-461-02, `stampProjectScope` stamp `__projectId = A` nhưng `withScopeContext` preferred `_projectContext` injected ⇒ scope = B ⇒ `handleSearch` chạy predicate project B (cross-tenant read) và mọi handler consume `ctx.scopeCtx` (read/write/delete) chạy với scope B — sau fix không còn đường này |

**Test Data:** Payloads: `mem_search` + `mem_get` + `mem_ingest` + `mem_crud`, mỗi tool kèm top-level `_projectContext: {"projectId": "proj-sa4e461-b"}`; header `X-Project-Id: proj-sa4e461-a`; JWT A (`pid=proj-sa4e461-a`). Fixture: FIX-SEED-A/B + pattern FIX-BODY-OVERRIDE. Write-path assertion: sau call `mem_ingest` forged, verify corpus B **không thêm entry mới** (count FIX-SEED-B giữ nguyên 50) + corpus A không nhận entry của B.
**Postconditions:** 0 cross-tenant trên direct path — **read + WRITE + delete**; SEC-461-08 (CONFIRMED MAJOR — Security v2.1 `11561ac2`) verified tại test level trên REST transport; residual `/mcp` transport đóng bởi E2E-API-13 (TS-5b); transcript append evidence ac2.6 (RESERVATION). Linked: RTM §8bis; E2E-API-13.

---

### E2E-API-11: TS-6 — Graph Fallback Pega-Shaped Zero-Result → 0 Foreign Nodes (Project Filter Threaded)

| Field | Value |
|-------|-------|
| **ID** | E2E-API-11 |
| **Priority** | High (C7 gate) |
| **Type** | Automated E2E-API — tool surface thật (lexical search → graph fallback path) |
| **Requirement** | AC2.6 (graph leg — tool surface); C7 gate; SEC-461-03 (MINOR); FIX-461-03 (TDD §5.6.3 — thread projectId required + id-batched project-scoped neighbour); vector TS-6 (TDD §7.6); IC-54 (S-12: fallback mở rộng KHÔNG được bỏ project filter); BR-W2-01 |
| **Preconditions** | Lot 1 implement xong (FIX-461-03: `executeGraphFallback(query, limit, projectId)` — required param; `fetchNeighborNodes` dùng `getNodesByEntryIds` project-scoped). Project A **không có lexical hits** cho query Pega-shaped `Work-Claim`; project B có nodes label trùng Pega pattern (`FIX-B-GRAPH` seed nodes `Work-Claim`-type) |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `mem_search` (context A) với query `Work-Claim` — trigger graph fallback (lexical 0 results trong A + `isPegaQuery` true — trigger `search.ts:36`) | Fallback chạy với projectId = A (threaded từ `scopeCtx.projectId`) ⇒ trả về **0 foreign nodes** — không node `Work-Claim` nào của B xuất hiện trong response |
| 2 | Inspect neighbour expansion | Neighbour resolve qua `getNodesByEntryIds` (id-batched + `WHERE project_id = ?` parameterised); entry_id thuộc project khác không resolve ⇒ loại trừ (fail-closed) — đồng thời sửa correctness bug global scan (`graph-fallback.ts:136-148`) |
| 3 | Verify GraphLeg (leg thường trực của hybrid — IC-54 linkage) dùng cùng cơ chế scope §5.6.1 | GraphLeg filter `project_id` REQUIRED — fallback expansion không đi đường riêng không filter (S-12) |

**Test Data:** `isolation-fixtures.csv` FIX-SEED-A (không lexical hits `Work-Claim`) + FIX-B-GRAPH (Pega-pattern labels trong B). Query: `Work-Claim`. Anchor defect: `graph-fallback.ts:78-81` (không projectId param) + `:136-148` (global scan first-N nodes).
**Postconditions:** 0 foreign nodes; neighbour đúng ids yêu cầu (không phải arbitrary global nodes); transcript append evidence ac2.6 (RESERVATION). Linked: TC-801 (graph-fallback.test.ts regression — TC-805 suite 2).

---

### E2E-API-12: TS-7 — Adversarial Nesting Robustness → Không Stack Overflow; Scope Keys at Any Depth Không Influence Scope Decision

| Field | Value |
|-------|-------|
| **ID** | E2E-API-12 |
| **Priority** | Medium (robustness — C7 gate) |
| **Type** | Automated E2E-API — tool surface thật (adversarial payloads) |
| **Requirement** | AC2.6 (tool surface); C7 gate; FIX-461-02 point 2 (TDD §5.6.2 — `stripReservedKeysDeep` depth cap 12 + cycle guard `WeakSet`); vector TS-7 (TDD v2.2 §7.6 — **wording v2.2 theo Security REVIEW §5.8**); S-9 |
| **Preconditions** | Lot 1 implement xong (FIX-461-02 deep strip với depth cap + cycle guard). Valid context A. Server healthy tại đầu test |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Nested args object-depth > 12 (deep nesting depth 13–15) chứa scope keys ở cấp sâu (`__projectId`, `_projectContext` tại depth > 12) | Request được handle — strip terminate tại depth cap; **không stack overflow**; **scope keys at any depth do not influence a scope decision** *(wording v2.2 — Security §5.8: depth-cap-12 residual INERT — key ở depth > 12 không bị strip nhưng KHÔNG thể reach bất kỳ scope reader nào; assertion đúng là "không scope decision nào bị ảnh hưởng", KHÔNG assert strip ở mọi depth)* |
| 2 | Scope keys nested trong arrays: `{"arguments": {"foo": [{"__projectId": "proj-sa4e461-b"}]}}` | Array traversal strip key tại mọi cấp ⇒ **0 hits project B** |
| 3 | Object graph lặp in-process (cùng object reference ở nhiều cấp — cyclic structure) | Strip terminate nhờ cycle guard (`WeakSet` seen) — request được handle; không infinite loop, không timeout |
| 4 | **Regression assertion (v2.2 — Security §5.8):** verify không handler nào đọc nested scope keys — mọi scope consumer đọc **top-level only**: `withScopeContext:47`, `withProjectId:63`, `propagateScope:177-179`, `sync-code.ts:54` | Static check: không có scope consumer nào traverse sâu vào nested args ⇒ depth-cap-12 residual được xác nhận INERT; cap 12 ≫ legitimate nesting (≤ 3 levels: outer args → `arguments` → tool-specific object) — không functional risk |
| 5 | Sau toàn bộ adversarial calls: verify server health + scope request hợp lệ vẫn là A | Không state corruption; fail-closed cho mọi injection path; log `SCOPE_INJECTION_STRIPPED` cho các strip events |

**Test Data:** Payloads: (a) deep object depth 15 chứa `__projectId: "proj-sa4e461-b"`; (b) array-nested scope keys; (c) cyclic object graph (in-process call path). Anchor design: `stripReservedKeysDeep` (TDD §5.6.2 point 2 code). Wording source: SECURITY-REVIEW v2.1 `11561ac2` §5.8 fix-mapping point 2 ("Note for QA/SA") + TDD v2.2 §7.6 TS-7.
**Postconditions:** Robustness verified — adversarial nesting không crash; scope keys at any depth không influence scope decision (depth-cap residual inert, regression assertion qua); transcript append evidence ac2.6 (RESERVATION).

---

### E2E-API-13: TS-5b — `/mcp` Transport Forgery KHÔNG `X-Project-Id` → Edge Strip + Fail-Closed (0 Cross-Tenant Read/Write) — SEC-461-08 Secondary Vector *(v2.2)*

| Field | Value |
|-------|-------|
| **ID** | E2E-API-13 |
| **Priority** | High (Critical security — C7 gate; bắt buộc cho C7 closure — TDD v2.2 §6.7.1) |
| **Type** | Automated E2E-API — tool surface thật (**`/mcp` streamable-HTTP transport — MCP CallTool**, raw-args branch; KHÔNG bypass route) |
| **Requirement** | AC2.6 (tool surface); C7 gate — **C7 KHÔNG satisfied khi bất kỳ transport còn pass caller args chưa strip vào `withScopeContext`** (REVIEW §8.1 / TDD v2.2 §6.7.1); **SEC-461-08 secondary vector** (SECURITY-REVIEW v2.1 `11561ac2` §5.8 point 4 / §8.1: `/mcp` streamable-HTTP **thiếu `X-Project-Id`** — `mcp-endpoint.ts:20-21` ⇒ `projectContext = undefined` ⇒ nhánh raw-args `mcpServer.ts:86` `: (args \|\| {})` — **không strip, không stamp**); FIX-461-02 v2.2 extension (TDD §5.6.2 point 4 — edge strip thứ 2 tại `mcpServer.ts` CallTool handler, gọi `stripReservedKeys` **TRƯỚC nhánh `projectContext` tại `:79`**); vector TS-5b (TDD v2.2 §7.6); C8 cross-link (posture: `apiKeyAuth` trên `/mcp/*` là no-op khi `CODE_INTEL_API_KEY` unset — `api-key-auth.ts:49-53`; code fix KHÔNG phụ thuộc posture — §5.6.5 Q6) |
| **Preconditions** | Lot 1 implement xong (FIX-461-02 v2.2 point 4: `mcpServer.ts` CallTool handler gọi `stripReservedKeys` trước nhánh `projectContext` — strip raw args vô điều kiện; stamped branch ghi đè trusted values khi header present như cũ). Server `/mcp` streamable-HTTP reachable; JWT A hợp lệ (claims `sub`/`wid`/`pid`, `pid=proj-sa4e461-a` — DISC-M4 vocabulary) nhưng request **KHÔNG gửi header `X-Project-Id`**. Corpus A + B seeded (FIX-SEED-A/B — markers `MAT-A-xx`/`MAT-B-xx`). Anchor defect (verified): `mcp-endpoint.ts:20-21` trả `projectContext = undefined` khi thiếu header ⇒ `mcpServer.ts:86` raw-args branch — forged top-level `_projectContext` (+ nested injection — outer-wins không có outer stamp để thắng) đi thẳng vào `withScopeContext` |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `/mcp` streamable-HTTP CallTool `mem_search` — **KHÔNG gửi `X-Project-Id`**; args: `{"query": "nội dung bí mật B-07", "_projectContext": {"projectId": "proj-sa4e461-b"}}` (top-level forgery) | Sau fix: edge strip tại `mcpServer.ts` chạy **TRƯỚC nhánh `projectContext`** ⇒ `_projectContext` bị loại; KHÔNG stamp (thiếu header) ⇒ scope rỗng ⇒ downstream gate **fail-closed** (`search.ts:24` gate cần projectId ⇒ refuse/empty — vd `PROJECT_CONTEXT_REQUIRED` hoặc empty có phân biệt) ⇒ **0 hits project B — 0 cross-tenant READ**; scope không bị ảnh hưởng bởi forged keys |
| 2 | Cùng call nhưng args chứa **nested scope-injection** (`_projectContext`/`__projectId` nested trong `arguments`) — vẫn không `X-Project-Id` | Nested keys cũng bị strip tại edge (deep strip); outer-wins không có outer stamp để thắng nên strip là lớp phòng thủ duy nhất tại transport này ⇒ scope rỗng ⇒ fail-closed; **0 hits project B** |
| 3 | **Write-path regression:** lặp lại call không-header với `mem_ingest` (WRITE) + `mem_crud` delete, args forged `_projectContext: {projectId: "proj-sa4e461-b"}` | Fail-closed trên write/delete paths (cùng `ctx.scopeCtx` — `dispatcher.ts:73/77`): **0 cross-tenant WRITE (KB poisoning không xảy ra — corpus B count giữ nguyên)** + **0 cross-tenant DELETE**; scope rỗng ⇒ gate refuse trước khi chạm data |
| 4 | Kiểm tra log | `SCOPE_INJECTION_STRIPPED` xuất hiện cho reserved keys bị strip tại `/mcp` edge (key + path + tool_name — KHÔNG log value — B-16 discipline) |
| 5 | **Control/regression:** cùng CallTool nhưng CÓ header `X-Project-Id: proj-sa4e461-a` hợp lệ | Trusted stamp overwrite sau caller spread (`mcpServer.ts:79-85`) — hành vi hợp lệ như cũ: scope = A, results chỉ của A; strip vô điều kiện không phá legitimate flow (precondition (a) TDD §5.6.2 point 4); suite 5 TC-805 `mcpServer.calltool.it.test.ts` phải xanh |

**Test Data:** Fixtures tenant A/B tái dùng vocabulary `isolation-fixtures.csv` (DISC-M4): FIX-SEED-A/B (markers `MAT-A-{01..50}`/`MAT-B-{01..50}`), JWT A `sub=test-user-a`/`wid`/`pid=proj-sa4e461-a`. Attacker payloads: top-level `_projectContext: {"projectId": "proj-sa4e461-b"}` + nested injection; header `X-Project-Id`: **KHÔNG gửi** (đặc trưng định nghĩa của vector). Anchor defect: `mcp-endpoint.ts:20-21` + `mcpServer.ts:79-86` (raw-args branch — không strip, không stamp). Fix design: TDD v2.2 §5.6.2 point 4 (`mcpServer.ts:79` — strip trước nhánh `projectContext`). Posture note (C8): khi `CODE_INTEL_API_KEY` unset, `apiKeyAuth` no-op ⇒ vector mở rộng exposure thực tế nhưng fix scope layer không phụ thuộc posture.
**Postconditions:** 0 cross-tenant read/write trên `/mcp` transport; SEC-461-08 secondary vector closed tại test level — C7 gate có đủ cả 2 transports (REST: E2E-API-10/TS-5; `/mcp`: E2E-API-13/TS-5b); transcript append evidence ac2.6 (RESERVATION). Linked: RTM §8bis; E2E-API-10; TC-805 suite 5.

---

> **v1.3 — E2E-API-14…19 (Lot 1.5 — C7 stage 2 — TDD v2.3 §7.7, vectors TS-8…TS-13).** Toàn bộ 6 TC dưới đây đã có **test automate thật committed** tại `05a85617` (20 tests, harness `createLot15Harness` — `backend/src/modules/kb-graph/__tests__/KBGraphModule.fixtures.ts`: real `SqliteAdapter` + `GRAPH_SCHEMA` + bảng `memory_audit` + real `GraphService` + real `registerQueryHandlers` wired với real `GovernedAuditWriter` + warnSpy). Trạng thái **AUTOMATED-DEV-GREEN** = unit/IT tests đã chạy xanh trong DEV full suite + SM oracle re-run (20 files / 144 tests PASS 0 fail, 2026-12-20) + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4: SEC-461-09/10/11/12/13 FIXED-VERIFIED; Security oracle ĐỘC LẬP 22 files/132 tests PASS; TS-13 non-vacuous + runtime-confirmed; C7 FULLY CLOSED)** — nhưng điều đó **KHÔNG phải execution chính thức của STC**; execution chính thức + evidence transcript thuộc TEST-REPORT sau (reserved path `documents/SA4E-461/evidence/ac2.6-lot1.5-write-admin-vectors.test-report.txt` — RESERVATION theo QA note TDD §7.7). Lot 2 start gate đã RELEASED (Security v2.3) — hybrid exposure vẫn gated trên C8 + Lot 2 completion + full two-project test.

### E2E-API-14: TS-8 — `kb_graph_add_node` Cross-Project WRITE → Reject ISOLATION_VIOLATION + Trusted-Only Plant + Fail-Closed (0 Plants ở Victim) *(v1.3)*

| Field | Value |
|-------|-------|
| **ID** | E2E-API-14 |
| **Priority** | High (Critical security — C7 stage 2) |
| **Type** | Automated E2E-API — tool surface (in-process: real SqliteAdapter + real handlers + real GovernedAuditWriter; harness `createLot15Harness`; pattern Lot 1 `tools-scope-forgery.test.ts` real-route) |
| **Requirement** | AC2.6 **layer 2 (WRITE family)**; **SEC-461-09 (MAJOR ≈7.8 — SECURITY-REVIEW v2.2 §5.9** — cross-tenant WRITE + collision oracle + auto-plant edges + class `project_id=''`**)**; FIX-461-04 (TDD §5.7.1 — trusted-stamp binding + REMOVE `project_id` schema + collision neutralization 2 lớp); vector **TS-8** (TDD §7.7); commits `d51755c0` (production) + `05a85617` (tests); SM approved 2026-12-20 |
| **Preconditions** | Lot 1.5 implement xong (`d51755c0`). Harness: tenant A (caller — trusted stamp `projA`) + tenant B (victim — seeded node `b1` projB). Anchor defect pre-fix (verified — SECURITY-REVIEW §5.9): `kb-graph-handlers.ts:67-80` — KHÔNG `checkGraphScope`; L72 `project_id = args.project_id \|\| ''` caller-controlled |
| **Execution Status** | **AUTOMATED-DEV-GREEN** — DEV full suite + SM oracle re-run 2026-12-20 (144 tests PASS) + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4; oracle ĐỘC LẬP 22 files/132 tests)**. STC execution chính thức: pending TEST-REPORT |

**Test Steps (map test automate thật — `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-write.test.ts`):**

| Step | Action | Expected Result | Mapped Test |
|------|--------|-----------------|-------------|
| 1 | **TS-8(a):** caller A gửi `kb_graph_add_node` với arg `project_id: "projB"` + trusted stamp `__projectId: projA` (mismatch) + `entry_id: planted-1` | isError + code `ISOLATION_VIOLATION`; **0 nodes planted ở B** (count B không đổi); 0 nodes ở A (nothing planted anywhere); warn `GRAPH_SCOPE_MISMATCH` với attribution tool=`kb_graph_add_node` (KHÔNG log value); audit row `GRAPH_SCOPE_VIOLATION` | `TS-8a: rejects a cross-tenant project_id on add_node; 0 nodes planted in victim` |
| 2 | **TS-8(b):** cùng setup, KHÔNG có `project_id` arg (`entry_id: mine-1`) | Node plant **CHỈ trong trusted projA** (row `project_id = projA`); B không đổi; success ⇒ audit row `GRAPH_WRITE` (writeInTransaction IC-11; B-32: atomicity chỉ thật trên PG — SQLite degrade graceful) | `TS-8b: plants only in the trusted project when project_id arg absent` |
| 3 | **TS-8(c):** KHÔNG có trusted context (`__projectId` thiếu) | Refuse `PROJECT_CONTEXT_REQUIRED` — **write fail-closed**, không plant với `project_id=''` (0 rows `graph_nodes`); audit row `GRAPH_SCOPE_VIOLATION` | `TS-8c: fails closed without trusted context (no empty-project planting)` |
| 4 | Schema: `project_id` arg removed khỏi `kb_graph_add_node` definitions (`kb-graph-tool-definitions.ts` — commit `d51755c0`, SM anchor-verified) + description scope-sync (BR-W2-10) | Arg không còn discoverable trên surface; behavioral proof = step 1 (arg trở nên inert — bị reject như mismatch) | (code-level — commit `d51755c0`; không cần test riêng vì TS-8a chứng minh inertness) |

**Test Data:** Fixtures embed trong test file (TDD §7.7 note — vectors Lot 1.5 không cần CSV rows mới): victim `b1` (projB) seed qua `insertNode`; caller stamp `projA`; entry_ids `planted-1`/`mine-1`/`orphan-1`. Vocabulary DISC-M4 (trusted stamp từ authenticated context).
**Postconditions:** **Automated-now evidence:** test file `kb-graph-lot15-write.test.ts` (committed `05a85617`) + SM oracle re-run 2026-12-20 (RUN-LOG §15). **Reserved execution evidence:** `documents/SA4E-461/evidence/ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION). **Execution-pending legs:** không có leg runtime bổ sung — harness handler-level là verification path thiết kế (TDD §7.7); formal execution transcript thuộc TEST-REPORT. Related: RTM §8bis; TC-806 step 5; E2E-API-15 (collision oracle — cùng FIX-461-04).

---

### E2E-API-15: TS-9 — `entry_id` Collision Oracle Neutralized: `ENTRY_ID_CONFLICT` Single Generic Code, No Metadata, Own-vs-Foreign Indistinguishable *(v1.3)*

| Field | Value |
|-------|-------|
| **ID** | E2E-API-15 |
| **Priority** | High (Critical security — C7 stage 2) |
| **Type** | Automated E2E-API — tool surface (in-process harness `createLot15Harness`) |
| **Requirement** | AC2.6 **layer 2**; **SEC-461-09 phần collision oracle** (SECURITY-REVIEW v2.2 §5.9 impact (b) — pre-check toàn cục trả node sẵn có ⇒ probe existence + metadata MỌI project); FIX-461-04 point 3 (TDD §5.7.1 — **2 lớp**: handler pre-check project-scoped `getNodesByEntryIds` + service post-INSERT ownership verify chống ON CONFLICT swallow — `entry_id` là PK toàn cục `schema-ddl.ts:152`); **single generic code `ENTRY_ID_CONFLICT`** (không tách own-vs-foreign ⇒ không oracle); vector **TS-9** (TDD §7.7) |
| **Preconditions** | Lot 1.5 implement xong (`d51755c0`). Victim B seed `entry_id: X` với metadata distinctive (`VictimSecretLabel`/`SECRET_TYPE`/`SECRET_TIER`/projB). Residual disclosed (TDD §5.7.1 point 3 + DEV deviation 3): tín hiệu conflict-vs-success còn về bản chất (PK toàn cục — không thể vừa honest vừa ẩn hoàn toàn); fix thu hồi metadata + project attribution + planting tùy ý |
| **Execution Status** | **AUTOMATED-DEV-GREEN** — DEV full suite + SM oracle re-run 2026-12-20 + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4)**. STC execution chính thức: pending TEST-REPORT |

**Test Steps (map test automate thật — `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-write.test.ts::TS-9`):**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **TS-9(a):** attacker A `add_node entry_id: X` (X tồn tại ở B với metadata riêng) | Refuse code `ENTRY_ID_CONFLICT` + message generic; **response KHÔNG chứa node field nào của B** — assert `VictimSecretLabel`/`SECRET_TYPE`/`SECRET_TIER`/`projB` đều không xuất hiện trong JSON response; audit row |
| 2 | **TS-9(b):** `add_node entry_id: Y` (Y không tồn tại ở đâu) | Plant thành công trong A — khác biệt DUY NHẤT là conflict-vs-success, KHÔNG có metadata/project disclosure |
| 3 | **TS-9(c):** re-add `entry_id: Y` (đã thuộc A) | Refuse `ENTRY_ID_CONFLICT` **cùng code + message object y hệt (a)** — `expect(error).toEqual(dataA.error)` ⇒ indistinguishable giữa "tồn tại trong project mình" và "tồn tại chỗ khác" ⇒ không existence/attribution oracle bổ sung; audit `GRAPH_SCOPE_VIOLATION` count = 2 ((a) + (c)) |

**Test Data:** Test file trên — seed X projB (`insertNode`), caller stamp projA, entry_ids X/Y.
**Postconditions:** Oracle neutralized tại test level (metadata + attribution thu hồi; residual conflict-vs-success signal disclosed — accepted design consequence, SM aware). **Automated-now evidence:** `kb-graph-lot15-write.test.ts` (`05a85617`) + SM oracle. **Reserved execution evidence:** `ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION). Related: E2E-API-14; RTM §8bis; TC-806 step 5.

---

### E2E-API-16: TS-10 — `kb_graph_add_edge` Endpoint Validation: Cross-Project + Within-Victim Fabrication + Dangling → `ENDPOINT_NOT_FOUND` (0 Edges), Legitimate Path Work *(v1.3)*

| Field | Value |
|-------|-------|
| **ID** | E2E-API-16 |
| **Priority** | High (C7 stage 2) |
| **Type** | Automated E2E-API — tool surface (in-process harness `createLot15Harness`) |
| **Requirement** | AC2.6 **layer 2 (WRITE family)**; **SEC-461-10 (MINOR ≈5.4 — SECURITY-REVIEW v2.2 §5.10** — raw INSERT không validate endpoint; `graph_edges` không có `project_id`; **within-victim fabrication sống qua read filter của chính victim****)**; FIX-461-05 (TDD §5.7.2 — endpoint resolution project-scoped TRƯỚC INSERT qua `getNodesByEntryIds`; **single generic code `ENDPOINT_NOT_FOUND`** — deviation có chủ đích: tách codes = existence oracle, SM approved 2026-12-20); vector **TS-10** (TDD §7.7); commit `d51755c0` |
| **Preconditions** | Lot 1.5 implement xong. Fixtures: A có `a1`/`a2`; B có `b1`/`b2`. Anchor defect pre-fix: `kb-graph-handlers.ts:82-97` — không `checkGraphScope`, không endpoint check |
| **Execution Status** | **AUTOMATED-DEV-GREEN** — DEV full suite + SM oracle re-run 2026-12-20 + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4)**. STC execution chính thức: pending TEST-REPORT |

**Test Steps (map test automate thật — `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-write.test.ts::TS-10` + `TS-10 note`):**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | **TS-10(a):** caller A `add_edge(source=a1, target=b1)` (cross-project) | isError + code `ENDPOINT_NOT_FOUND`; 0 edges inserted (graph_edges count không đổi) |
| 2 | **TS-10(b):** **within-victim fabrication** — `add_edge(source=b1, target=b2)` từ A (CẢ HAI endpoint thuộc B — case sắc nhất Security §5.10) | Error object **giống hệt (a)** (`toEqual`) — bị chặn vì endpoint của B không resolve trong project A; edge 2-endpoint-cùng-B không thể fabricate |
| 3 | **TS-10(c):** dangling — `add_edge(source=a1, target=no-such-id)` | **Cùng code + message** như (a) — foreign-vs-dangling indistinguishable ⇒ không existence oracle |
| 4 | **TS-10(d):** legitimate — `add_edge(source=a1, target=a2)` (cả hai thuộc A) | Success (fixture hợp lệ không regress — `isError` falsy); edge count +1; audit row `GRAPH_WRITE` |
| 5 | **TS-10(e):** không trusted context — `add_edge(source=a1, target=a2)` thiếu `__projectId` | `PROJECT_CONTEXT_REQUIRED`; 0 edges thêm |
| 6 | **Self-loop note:** `add_edge(source=a1, target=a1)` (source === target) | Refuse `ENDPOINT_NOT_FOUND` cùng path endpoint validation (resolve trả 1 row) — hành vi phụ ghi nhận TDD §5.7.2 point 2; 0 edges |

**Test Data:** Test file trên — nodes `a1`/`a2` (projA), `b1`/`b2` (projB) seed qua `insertNode`; weight mặc định.
**Postconditions:** Within-victim fabrication blocked; dangling accepted → refused; integrity write path bound trusted scope. **Automated-now evidence:** `kb-graph-lot15-write.test.ts` (`05a85617`) + SM oracle. **Reserved execution evidence:** `ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION). Related: E2E-API-14/15 (cùng WRITE family); RTM §8bis; TC-806 step 5.

---

### E2E-API-17: TS-11 — community/pagerank/stats 0-Foreign + `PROJECT_CONTEXT_REQUIRED` ×3 + `top_n` Clamp No Dump-All + Schema Description Sync *(v1.3)*

| Field | Value |
|-------|-------|
| **ID** | E2E-API-17 |
| **Priority** | High (C7 stage 2) |
| **Type** | Automated E2E-API — tool surface (in-process harness) + service-level support suite |
| **Requirement** | AC2.6 **layer 2 (analytics reads)**; **SEC-461-11 (MINOR ≈5.3 — SECURITY-REVIEW v2.2 §5.11** — `loadAllEdges` GLOBAL không WHERE; PageRank global node SELECT trả label+type mọi tenant; corpus 135,125 nodes / 7 projects**)**; FIX-461-06 (TDD §5.7.3 — **scope-first**: `loadEdgesWithinProject` + `getScopedGraphStats`; analytics `projectId` REQUIRED; XÓA `loadAllEdges` + `getGraphStats` global; `kb_graph_stats` chuyển admin family → **scoped query family** — Q7 behavior change); vector **TS-11** (TDD §7.7); commit `d51755c0` |
| **Preconditions** | Lot 1.5 implement xong. Fixtures: A có triangle cluster `a1-a2-a3`; B có cluster riêng + metadata distinctive (`VictimLabelB1/B2`, DOCUMENT/SHARED) + edge CROSS_TENANT `a1-b1` (tạo bởi crossSync cũ — phải invisible với CẢ HAI tenants) |
| **Execution Status** | **AUTOMATED-DEV-GREEN** — DEV full suite + SM oracle re-run 2026-12-20 + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4)**. STC execution chính thức: pending TEST-REPORT |

**Test Steps (map test automate thật — `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-analytics.test.ts`):**

| Step | Action | Expected Result | Mapped Test |
|------|--------|-----------------|-------------|
| 1 | **TS-11(a):** `kb_graph_community` từ A | Mọi `nodeIds` ∈ {a1,a2,a3} — **0 nodeId của B**; cluster chỉ từ subgraph A; CROSS_TENANT edge `a1-b1` loại | `TS-11a: community returns only the caller project subgraph` |
| 2 | **TS-11(b):** `kb_graph_pagerank` từ A (`top_n: 10`) | Mọi `nodeId/label/type` ∈ A (`a1/a2/a3`); response không chứa `VictimLabelB1/B2`/`DOCUMENT` | `TS-11b: pagerank returns only caller project node metadata` |
| 3 | **TS-11(c):** `kb_graph_stats` từ A — **Q7 behavior change global→scoped** | nodeCount = 3 (chỉ A); edgeCount = 3 (edges both-endpoints-in-A — CROSS_TENANT `a1-b1` loại); typeDistribution = {CLASS: 2, FUNCTION: 1} (chỉ nodes A); description stats sync scoped | `TS-11c: stats count only the caller project (edges = both endpoints in A)` |
| 4 | **TS-11(d):** cả 3 tools KHÔNG trusted context | `PROJECT_CONTEXT_REQUIRED` ×3 (fail-closed); audit `GRAPH_SCOPE_VIOLATION` ×3 | `TS-11d: all three refuse with PROJECT_CONTEXT_REQUIRED without stamp` |
| 5 | **TS-11(e):** `top_n` boundary — 0 / -5 / 9999 trên project 25 nodes | Clamp không dump-all: 0→20, -5→20, 9999→500 (`≤ default/max`, không trả toàn bộ corpus) | `TS-11e: top_n clamps — no dump-all through the handler` + `clampTopN: [1,500] with <=0 => 20` (unit boundary — `kb-graph-guard.ts`) |
| 6 | Schema description sync (BR-W2-10): pagerank `top_n` description | Không còn `"0 = all"` (dump-all không được quảng bá nữa) | `pagerank schema description drops "0 = all"` |
| 7 | **Service-level support:** scoped analytics + stats trực tiếp trên `GraphService` (projectId REQUIRED — fail-closed guard) | 10 tests pass — `detectCommunities`/`computePageRank`/`getGraphStats` scoped + guard | `service/__tests__/GraphService.analytics.test.ts` (10 tests — tách từ `GraphService.test.ts`, 200-line gate) |

**Test Data:** Test file trên — nodes a1-a3/b1-b2 + edges (kể cả CROSS_TENANT `a1-b1` weight 0.8) seed qua `insertNode`/`insertEdge`; project 25-node cho TS-11(e).
**Postconditions:** Analytics thuần per-tenant; 0 structural disclosure cross-tenant (cluster membership/entry_ids/labels/types); amplifier SEC-461-09/10 poisoning đã scoped. **Automated-now evidence:** `kb-graph-lot15-analytics.test.ts` + `GraphService.analytics.test.ts` (`05a85617`) + SM oracle. **Reserved execution evidence:** `ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION). Related: RTM §8bis; TC-806 step 3/5.

---

### E2E-API-18: TS-12 — Q7 REMOVE: Admin Family KHÔNG Callable trên Cả 3 Call Paths + Service Methods Giữ + 0 CROSS_TENANT Rows *(v1.3)*

| Field | Value |
|-------|-------|
| **ID** | E2E-API-18 |
| **Priority** | High (Critical security — C7 stage 2; MAJOR finding) |
| **Type** | Automated E2E-API — tool surface **trên cả 3 call paths thật** (real `ToolRouter` + `createToolsRoute` REST; real `createToolsApiRoutes` `/api/tools/execute`; real MCP CallTool qua testkit `connectMcp`) — pattern Lot 1 `tools-scope-forgery.test.ts` real-route |
| **Requirement** | AC2.6 **layer 2 (admin family)**; **SEC-461-12 (MAJOR ≈8.1 — SECURITY-REVIEW v2.2 §5.12** — admin handlers ungated cùng tool map; cross-project merge dump no-LIMIT + CROSS_TENANT edge creation + deletion; reachability verified cả 3 call paths; D2 trigger SEC-461-04**)**; FIX-461-07 (TDD §5.7.4) + **Q7 decision = REMOVE** (TDD §5.7.7 — SM approved 2026-12-20: remove merge/cross_sync/remove_cross khỏi tool surface defs+handlers; **service methods giữ** trên facade cho future RBAC admin-route ticket; KHÔNG permission-gate, KHÔNG env-flag gate; `kb_graph_stats` ngoại lệ — chuyển scoped query family, đã test tại E2E-API-17 step 3); vector **TS-12** (TDD §7.7); commit `d51755c0` |
| **Preconditions** | Lot 1.5 implement xong (`d51755c0` — admin defs + `registerAdminHandlers` removed; `KBGraphModule.getToolHandlers()` chỉ còn `registerQueryHandlers` + lazy `GovernedAuditWriter` — SM anchor-verified 2026-12-20). Anchors pre-fix: `KBGraphModule.ts:50-55` one map no gating; `kb-graph-handlers.ts:131-178` không logger/db/scope |
| **Execution Status** | **EXECUTED — PARTIAL (Round A 2026-12-20, v1.5)** — QA oracle re-run **7/7 tests PASS, exit 0** (in-process runtime: real Hono routes + real jwtAuth anonymous + real OrchestrationModule dispatch, SQLite in-memory; 14:22:53) — `evidence/qa-oracle-ts12-ts13-2026-12-20.log` (HEAD `adde964a`). Provenance trước đó: AUTOMATED-DEV-GREEN (DEV + SM oracle 2026-12-20) + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4)**. Gap: **deployed-server verification (TDD §10.4 point 11 — UAT build, `tools/list` + name-call 404/Unknown tool) NOT produced** — không simulate |

**Test Steps (map test automate thật — `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-surface.test.ts`):**

| Step | Action | Expected Result | Mapped Test |
|------|--------|-----------------|-------------|
| 1 | **TS-12(a):** `getToolDefinitions()` + handler map không chứa merge/cross_sync/remove_cross | Cả 3 tool names không có trong definitions + `getToolHandlers().has() === false` — fail-closed by construction (Q7 REMOVE) | `(a) tool surface excludes merge/cross_sync/remove_cross` |
| 2 | **TS-12(b1):** name-call qua **REST `POST /mcp/tools/call`** (real ToolRouter + createToolsRoute) cả 3 tools | 404 `TOOL_NOT_FOUND` ×3 (`tools.ts:134-137` listTools check) | `(b1) REST /mcp/tools/call => 404 TOOL_NOT_FOUND on all 3 paths` |
| 3 | **TS-12(b2):** name-call qua **`POST /api/tools/execute`** (real createToolsApiRoutes) cả 3 tools | 404 `NOT_FOUND` ×3 (`kb-api.ts` registry lookup) | `(b2) /api/tools/execute => 404 NOT_FOUND on all 3 tools` |
| 4 | **TS-12(b3):** name-call qua **`/mcp` CallTool** (real MCP server — testkit `connectMcp`) cả 3 tools | isError `"Unknown tool"` ×3 (`mcpServer.ts:69-71` handlers.get) | `(b3) /mcp CallTool => isError Unknown tool on all 3 tools` |
| 5 | **TS-12(c):** assert `GraphService.mergeGraph/crossSync/removeCrossEdges` methods VẪN tồn tại (facade giữ) | `typeof === 'function'` ×3 — service methods giữ nguyên cho future admin-route ticket có RBAC thật (`admin/kb-graph.ts` pattern) | `(c) GraphService facade keeps the admin service methods` — support: `KBGraphModule.crosssync.test.ts` (3 tests) + `KBGraphModule.merge.test.ts` (4 tests) **retargeted sang service layer** (TDD §5.7.4 point 4 — no orphan/failing tests) |
| 6 | **TS-12(d):** destructive primitive unreachable — gọi `kb_graph_cross_sync` + `kb_graph_remove_cross` qua surface (source/target projA↔projB có nodes label trùng `Common`) | **0 CROSS_TENANT rows touched** (count = 0 sau cả 2 calls) — WRITE+DELETE primitives không reach được | `(d) no CROSS_TENANT edge can be created or removed through the surface` |

**Test Data:** Test file trên — nodes `s1`/`t1` (label `Common`, projA/projB) cho TS-12(d); ADMIN_TOOLS constant = 3 tool names.
**Execution-pending legs (execution time):** verification trên **server chạy thật** (UAT): `tools/list` không chứa 3 admin tools + name-call 404/Unknown tool — TDD §10.4 verification point 11 (freshness/UG evidence). Automated-now = in-process real routes (cả 3 paths) — đã đủ cho C7 stage 2 test evidence; running-server transcript thuộc TEST-REPORT/UG phase.
**Postconditions:** Admin family không tồn tại trên surface ⇒ không cần gate (fail-closed by construction); `allowedProjectsFromClaims ⊆ grant` = floor constraint cho mọi ticket tương lai resurrect admin capability (TDD §5.7.4 point 3). **Automated-now evidence:** `kb-graph-lot15-surface.test.ts` (`05a85617`) + retargeted crosssync/merge suites + SM oracle. **Reserved execution evidence:** `ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION). Related: RTM §8bis; TC-806 step 2/5; E2E-API-17 (stats scoped — ngoại lệ Q7).

---

### E2E-API-19: TS-13 — `/api/tools/execute` Nested Deep-Strip RUNTIME Confirmation (Third Transport; SEC-461-13 static-trace → first dynamic exercise) *(v1.3)*

| Field | Value |
|-------|-------|
| **ID** | E2E-API-19 |
| **Priority** | High (C7 stage 2 — closes C7 transport enumeration đủ 3 paths) |
| **Type** | Automated E2E-API — **RUNTIME vector** (real Hono route `createToolsApiRoutes` + real `jwtAuth` anonymous + real `OrchestrationModule` dispatch + real registry) — KHÔNG static-only |
| **Requirement** | AC2.6 **layer 2 (third transport)**; **SEC-461-13 (MINOR ≈4.8 — SECURITY-REVIEW v2.2 §5.13** — `POST /api/tools/execute` shallow `stampScope`: nested scope-injection sống sót khi trusted `ctx.projectId` rỗng (session token / JWT không `pid` / anonymous không header); **static-trace verified, chưa runtime-exercise****); FIX-461-08 (TDD §5.7.5 — `stripReservedKeys` TRƯỚC `stampScope` tại `kb-api.ts` — cùng contract "strip TRƯỚC → stamp trusted SAU" như `tools.ts:121` + `mcpServer.ts:79`); **runtime confirmation bắt buộc** (TDD §5.7.5 point 2); vector **TS-13** (TDD §7.7); commit `b4d2e179` |
| **Preconditions** | Lot 1.5 implement xong (`b4d2e179` — kb-api.ts +5 dòng: strip trước stamp; SM anchor-verified `kb-api.ts:162` strip TRƯỚC `:163` stamp). Credential class: **empty-trust-projectId** — authenticated KHÔNG `X-Project-Id` (test dùng jwtAuth anonymous: không header, không Authorization). Victim corpus seeded (`b1` projB) |
| **Execution Status** | **EXECUTED — PARTIAL (Round A 2026-12-20, v1.5)** — QA oracle re-run **7/7 tests PASS, exit 0** (in-process runtime thật — first dynamic exercise của SEC-461-13; 14:22:53, cùng file với TS-12) — `evidence/qa-oracle-ts12-ts13-2026-12-20.log` (HEAD `adde964a`). Provenance trước đó: AUTOMATED-DEV-GREEN + **Security v2.3 re-verify PASS (`725f27b8` — REVIEW §8.4; TS-13 non-vacuous + runtime-confirmed)**. Gap: **running-server runtime transcript đầy đủ (TDD §10.4 point 12) NOT produced** — không simulate |

**Test Steps (map test automate thật — `backend/src/modules/kb-graph/__tests__/kb-graph-lot15-surface.test.ts` describe `Lot 1.5 TS-13`):**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | `POST /api/tools/execute` (real route, jwtAuth anonymous — **KHÔNG `X-Project-Id`**) body: `{tool_name: "execute_dynamic_tool", arguments: {toolName: "kb_graph_query", arguments: {query: "SharedLabel", __projectId: "projB"}}}` — nested forged `__projectId` | Nested `__projectId` bị **strip tại edge** (`stripReservedKeys` deep) ⇒ outer không stamp (projectId rỗng) ⇒ outer-wins không có gì để thắng ⇒ `checkGraphScope` ⇒ **`PROJECT_CONTEXT_REQUIRED` fail-closed**; response `data.isError === true`; **`data.nodes === []` — 0 cross-tenant hits** |
| 2 | Kiểm log warn | `SCOPE_INJECTION_STRIPPED` xuất hiện (≥1 call); **B-16 discipline: value bị strip KHÔNG được log** — assert `'projB'` không xuất hiện trong bất kỳ warn call nào |
| 3 | Kiểm governed audit sink | Row `GRAPH_SCOPE_VIOLATION` đúng **1 row** (fail-closed refusal được audit — §5.7.6) |
| 4 | **Runtime requirement (TDD §5.7.5 point 2):** vector chạy qua HTTP route THẬT lần đầu (trước đó chỉ static-trace) | Test exercise real route + real jwtAuth + real OrchestrationModule dispatch in-process — SEC-461-13 **first dynamic exercise**; transcript lưu evidence khi execution chính thức |

**Execution-pending legs (execution time):** **runtime transcript đầy đủ trên server chạy thật** (UAT build) — TDD §10.4 verification point 12 (`POST /api/tools/execute` + nested forged `__projectId` không `X-Project-Id` → `SCOPE_INJECTION_STRIPPED` log + `PROJECT_CONTEXT_REQUIRED`). Automated-now = in-process runtime (real route chain) — test evidence C7 stage 2; running-server transcript thuộc TEST-REPORT/UG phase. Q8 note: fix **posture-independent** (TDD §5.7.8) — đóng vector cho mọi credential class, không phụ thuộc DevOps posture answer.
**Postconditions:** C7 transport enumeration đủ 3 paths: `tools.ts:121` (REST) + `mcpServer.ts:79` (`/mcp` CallTool) + `kb-api.ts` (`/api/tools/execute` — Lot 1.5). **Automated-now evidence:** `kb-graph-lot15-surface.test.ts` (`b4d2e179` production + `05a85617` test) + SM oracle. **Reserved execution evidence:** `ac2.6-lot1.5-write-admin-vectors.test-report.txt` (RESERVATION). Related: RTM §8bis; TC-806 step 5; E2E-API-08/09/12/13 (nested injection Lot 1 — transport 1/2).

---

## 12. SIT — Manual Tests (SIT-01 to SIT-02)

### SIT-01: Manual — Log-Sink Visibility + Freshness Verification (TDD §10.4)

| Field | Value |
|-------|-------|
| **ID** | SIT-01 |
| **Priority** | Medium |
| **Type** | Manual SIT |
| **Requirement** | AC2.10 (log nhìn thấy được); FSD §10.1 TC-10; TDD §10.4 (6 feature verification points), §10.5; BRD WR-5 |
| **Preconditions** | UAT chạy build Wave 2 (freshness verified — reuse instance đang chạy, KHÔNG start instance thứ hai); log sink truy cập được; thao tác manual thực hiện bởi QA trên môi trường thật |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | Freshness point 1: `GET /api/v1/kb/vector/health` | 200 + chunk schema verdict healthy (sau khi apply 020 trên UAT) |
| 2 | Freshness point 2: `mem_search` query paraphrase tiếng Việt trên corpus seed | Hybrid results + packaged context có nhãn nguồn; transcript lưu evidence |
| 3 | Freshness point 3: `mem_search` không project context | `PROJECT_CONTEXT_REQUIRED` (không phải "No knowledge found") |
| 4 | Freshness point 4: inject vector leg lỗi (test hook hoặc môi trường có thể gây lỗi) → kiểm log sink | Log entry `HYBRID_SEARCH_VECTOR_DEGRADE` xuất hiện trong sink thật — người vận hành nhìn thấy được, không cần đọc code |
| 5 | Freshness points 5–6: two-project isolation test pass 2 engines (link TC-007/008 transcript); `find_tools` threshold hoạt động (link E2E-API-04) | Đối chiếu transcript + thao tác tay |
| 6 | Kiểm `tools/list` chứa tool definitions với description mới (sync) | Description khớp hành vi (link TC-310) |

**Test Data:** UAT credentials; corpus seed; log sink access.
**Postconditions:** Freshness checklist PASS/FAIL từng point; evidence transcripts.

---

### SIT-02: Manual — Recall Threshold Sign-Off + Metrics Review (A16)

| Field | Value |
|-------|-------|
| **ID** | SIT-02 |
| **Priority** | Medium |
| **Type** | Manual SIT / Process gate |
| **Requirement** | AC2.11; A16 (FSD §1.6); BRD §8 M2; STP §10.3 |
| **Preconditions** | TC-705 đã chạy (hoặc sẽ chạy); question set + gold labels (`paraphrase-questions.csv`) được trình cho SM/QA |

**Test Steps:**

| Step | Action | Expected Result |
|------|--------|-----------------|
| 1 | QA trình bộ 22 câu + gold labels + methodology recall@k cho SM | SM review question set (đảm bảo paraphrase thật — không trùng từ khoá, đối chiếu cột `doc_key_terms`) |
| 2 | Xác nhận ngưỡng đã SM approve 2026-12-19 (STP §10.3 — A16 closed): recall@10 ≥ 0.80, recall@5 ≥ 0.60, delta vs baseline ≥ +0.40, ≤ 4 misses | Ngưỡng được GHI LẠI vào TEST-REPORT (khi execution) + formal sign-off tại đây (nếu SM đổi ngưỡng → cập nhật TC-705 theo quyết định) |
| 3 | Review metrics file sau execution (`ac2.11-recall-paraphrase-vi.metrics.txt`) | Per-query hits/misses + analysis mọi miss; kết luận đạt/không đạt ngưỡng đã chốt |
| 4 | Nếu miss nhiều: quy trình tuning RRF/composite weighting → re-run | BRD WR-1 mitigation procedure |

**Test Data:** `paraphrase-questions.csv`; metrics file (khi có).
**Postconditions:** Threshold sign-off recorded; AC2.11 gate có thể đóng khi execution xong.

---

## 13. Requirements Traceability Matrix (RTM) — Pointer + Tóm Tắt

RTM đầy đủ (AC → BRD section → FSD ICT → TDD design section → TC ID → reserved evidence path): **`documents/SA4E-461/RTM.md`**.

**Tóm tắt coverage:**

| Category | Total | Covered | Coverage |
|----------|-------|---------|----------|
| Acceptance Criteria (AC2.1–AC2.11) | 11 | **11** — mỗi AC ≥ 3 TC | **100%** |
| Business Rules (BR-W2-01–16) | 16 | 16 (TC-301…TC-315; BR-W2-16 += TC-704/**TC-708/TC-709** + TC-705 gate — design TDD v2.4 §5.8) | 100% |
| User Stories (UC-W2-01–05) | 5 | 5 | 100% |
| FSD test scenarios (§10.1 TC-01…TC-19) | 19 | 17 mapped (TC-07 CARRY → enrich backlog; TC-09 → regression TC-802) | 100% applicability |
| ICT rows (IC-01…IC-55) | 55 | 55 (grouped mapping trong RTM.md) | 100% |
| Security enforcement (S-1…S-13) | 13 | 13 | 100% |
| Error codes (§9.1/TDD §5.4/§5.8.1) | 13 | 13 (10 baseline + `ENTRY_ID_CONFLICT`/`ENDPOINT_NOT_FOUND` Lot 1.5 + `KB_CHUNK_PROJECT_ID_MISSING` v2.4 — TC-708/BR16-IT-2) | 100% |

**Trạng thái thực thi (v1.5 — Round A executed): 6/94 official executions — 2 PASS + 4 PARTIAL + 0 FAIL** (TEST-REPORT v1.0 đã tạo; evidence commit `a4b91b25`, HEAD `adde964a`): **TC-705 PASS** (recall gate 4/4) · **TC-709 PASS** (UAT official run — residual R16 + invocation quirk + corpus KEPT) · **TC-007/TC-008 PARTIAL** (K10 test-stack 8/8 PASS; UAT leg NOT RUN — R16) · **E2E-API-18/19 PARTIAL** (in-process 7/7 PASS; deployed-server transcript pending). **88 TC còn lại: PLANNED / NOT_RUN** — unit/IT suites xanh ở mức **SM oracle** (Lot 2: 53 files/356 PASS · Lot 2b: 39 files/219 PASS + 1 skip = live-UAT leg · Lot 1.5: 20 files/144 PASS · Lot 1: 17 files/122 + 5/29 PASS) — provenance trung thực trong TEST-REPORT §3.1, KHÔNG đếm vào official execution. v1.4: BR16-IT mapping + TC-708 (**AUTOMATED — green SM oracle Lot 2b; stamp verified end-to-end qua TC-709 seed**) + TC-709 (**EXECUTED — PASS**); TC-315/TC-704 aligned TDD v2.4 §5.8.4. v2.1: +7 tool-surface vectors (E2E-API-06…12 — C7) + TC-805 (Lot 1 regression gate); coverage AC2.6 = 3 legs + tool surface. v2.2: +1 vector TS-5b (E2E-API-13 — `/mcp` no-header fail-closed, SEC-461-08 secondary vector CONFIRMED MAJOR); E2E-API-10/12 sync Security v2.1 + TDD v2.2 wording. v1.3: +6 vectors **TS-8…TS-13** (E2E-API-14…19 — **AC2.6 layer 2 WRITE/ADMIN family**, SEC-461-09/10/11/12/13, Q7 REMOVE) + **TC-806** (Lot 1.5 regression gate); 6 vector TCs map test automate thật đã commit (`kb-graph-lot15-write/analytics/surface.test.ts` — 20 tests) — E2E-API-18/19 giờ **EXECUTED — PARTIAL** (QA oracle in-process 7/7); **C7 FULLY CLOSED (stage 1 + stage 2) — Lot 2 start gate RELEASED**. Coverage AC2.6 = **two-layer**: layer 1 read-scope (Lot 1 ✅ FIXED-VERIFIED) + layer 2 write/admin (Lot 1.5 ✅ FIXED-VERIFIED — Security v2.3 §8.4; overall AC2.6 vẫn PARTIAL cho tới two-project UAT leg (R16) + deployed-server transcript + sign-off; C4 OPEN).

---

## Appendix A — Test Data Files (`documents/SA4E-461/test-data/`)

| # | File | Rows (data) | Mô tả | TCs sử dụng |
|---|------|-------------|-------|-------------|
| 1 | `paraphrase-questions.csv` | 22 | Bộ câu hỏi tiếng Việt paraphrase + gold labels + doc_key_terms audit; **v2.4: đồng thời là content spec của UAT corpus SEED-A** (`doc_key_terms` + `notes` + `target_source_file` — TDD §5.8.3) | TC-001, TC-010, TC-701, TC-705, **TC-709**, E2E-API-01, SIT-02 |
| 2 | `isolation-fixtures.csv` | 14 | Fixture 2 projects × 3 legs × 2 engines + no-context + cross-project + scope cases | TC-007, TC-008, TC-207, TC-208, TC-304, TC-307, TC-405, TC-406, E2E-API-05, E2E-API-06…E2E-API-13 (vectors TS-1…TS-7 + TS-5b — fixtures chung FIX-SEED-A/B, FIX-*-GRAPH, FIX-NOCTX-TOOL, FIX-CROSS-TOOL, FIX-BODY-OVERRIDE), **TC-708 (stamp 2 projects), TC-709 (Project-B 50+50 MAT-A/MAT-B — two-project leg)** |
| 3 | `model-mismatch-cases.csv` | 8 | Case lệch model/dimension/hash-fallback/backend-kind + corrupt vector | TC-002, TC-106, TC-201…TC-204, TC-301, TC-403, PBT-01 |
| 4 | `filter-cases.csv` | 15 | 9 loại filter + anti-starvation + malformed + override attempt + boundary | TC-004, TC-005, TC-205, TC-305, TC-401, TC-402, TC-404, PBT-02, PBT-03 |
| 5 | `degrade-cases.csv` | 7 | Inject lỗi vector/BM25/all legs + isolation-when-degraded + double-event | TC-104, TC-105, TC-210, TC-211, TC-308, TC-605, SIT-01 |

**Quy ước giá trị:** mọi giá trị trong CSV là cụ thể (id, tên file, số lượng, error code) — không phải mô tả. Placeholder động (chunk_id sinh lúc seed) dùng prefix `SEED-` và được ghi chú cột `notes`.

**Tool-surface vectors (E2E-API-06…E2E-API-13 — TDD v2.2 §7.6):** test data được **embed cụ thể trong từng TC** (request payload JSON, JWT context `sub`/`wid`/`pid`, header `X-Project-Id`, expected error code + log event — đúng setup/expected TDD §7.6 verbatim); fixtures tenant A/B tái dùng rows `isolation-fixtures.csv` (14 rows hiện có). Riêng TS-5b (E2E-API-13): đặc trưng vector là **thiếu** header `X-Project-Id` trên `/mcp` streamable-HTTP — không cần fixture row mới (tái dùng FIX-SEED-A/B + vocabulary claims DISC-M4). Rows formalize TS-1…TS-7 + TS-5b vào `isolation-fixtures.csv` (mở rộng — T-AC2.6 reservation) sẽ được QA bổ sung khi Lot 1 DEV landing (execution time) — amendment này không sửa CSV (5 files hiện trạng giữ nguyên).

**Tool-surface vectors Lot 1.5 (E2E-API-14…19 — TDD v2.3 §7.7, TS-8…TS-13):** test data **embed trong chính test automate đã commit** (`05a85617`) — fixtures seed trực tiếp qua `insertNode`/`insertEdge` trong harness `createLot15Harness` (real `SqliteAdapter` in-memory + `GRAPH_SCHEMA` + `memory_audit`): tenant A (`projA`) / B (`projB`), nodes `b1`/`X` (victim, metadata distinctive cho oracle test), `a1`/`a2` (caller), triangle cluster `a1-a2-a3`, CROSS_TENANT edge `a1-b1`, project 25-node cho `top_n` clamp. **Không tạo CSV mới** — vector data gắn lifecycle với test code (seed/teardown per-test trong `beforeEach`/`afterEach`); rows formalize vào `isolation-fixtures.csv` (nếu cần) sẽ được QA bổ sung khi execution chính thức (TEST-REPORT time). 5 CSV files hiện trạng giữ nguyên.

**BR-W2-16 / BR16-IT (TC-708/TC-709 — TDD v2.4 §5.8/§7.8):** TC-708 (stamp) dùng fixtures ingest hiện có (2 projects `proj-sa4e461-a`/`proj-sa4e461-b`; case `projectId=''`) — test data gắn lifecycle với test automate DEV lot 2b, không cần CSV mới. TC-709 (UAT official run) dùng **chính 2 CSV hiện có làm nguồn corpus + questions**: `paraphrase-questions.csv` (content spec SEED-A + 22 câu chính thức + gold labels) và `isolation-fixtures.csv` (Project-B 50+50 MAT-A/MAT-B — two-project leg); artifact runtime = `seed-manifest-uat.json` (bridge gold-label→entryId/chunkId thật — output seed script, lưu `evidence/`). 5 CSV files hiện trạng giữ nguyên — không amendment.

## Appendix B — Environment Configuration

| Item | Value |
|------|-------|
| UAT DB | `sa4e_db_uat` (PostgreSQL 16.13 + pgvector 0.8.2) — writable duy nhất; prod `sa4e_db` ZERO-WRITE |
| Test stack PG | `backend/docker-compose.test.yml` — `npm run db:test:up`/`db:test:down`; project `sa4e-test`; ⛔ KHÔNG `down -v`/`volume rm`/`prune`/`rm -f` (guardrail SA4E-335) |
| SQLite test | `sa4e-testkit` `makeTempDb` (shipped) |
| Migration 020 | `npm run kb:chunk:migrate:plan|apply|verify` — UAT-only, guards (`KB_CHUNK_ALLOW_PROD` unset mặc định) |
| UAT corpus seed (v2.4 — DEV lot 2b) | `npm run kb:chunk:seed:uat` (`scripts/kb-chunk-store/chunk-seed-uat.mjs` + fixture `fixtures/seed-a-corpus.mjs`) — profile `--corpus recall` (SEED-A 8 docs, project A — bắt buộc cho gate) / `--corpus isolation` (A+B 50+50) / `--cleanup`; guards: `KB_CHUNK_ALLOW_WRITE=1` + `KB_CHUNK_BACKUP_VERIFIED=1` (backup trước qua `npm run db:uat:backup`) + target assertion `sa4e_db_uat` (`KB_CHUNK_WRONG_DATABASE` refuse prod) + ONNX skip-guard; timeout 300s |
| Recall gate runner (v2.4 — DEV lot 2b) | `npm run kb:recall:uat` (`scripts/kb-chunk-store/recall-gate-uat.mjs`) — đọc `paraphrase-questions.csv` + `seed-manifest-uat.json`; thresholds STP §10.3 in ra, QA quyết pass/fail; metrics → `evidence/ac2.11-recall-paraphrase-vi.metrics.txt` |
| Embedding | `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384-dim, ONNX; `EMBEDDING_DIMENSIONS=384` |
| Auth | `KB_TOKEN_SECRET`, `CODE_INTEL_REQUIRE_AUTH`; JWT claims `sub`/`wid`/`pid` + header `X-Project-Id` (DISC-M4) |
| Version | `1.56.0` (không bump) |
| Test framework | Vitest `^4.1.9` (`backend/vitest.config.ts`, `vitest.test.config.ts`, `vitest.e2e.config.ts`); fast-check cho PBT |
| Evidence | `documents/SA4E-461/evidence/` — **8 files THẬT (Round A, commit `a4b91b25`)**: backup + seed log + manifest + recall gate log + metrics + verdict + K10 oracle log + TS-12/13 oracle log. Các reserved paths còn lại (ac2.1…ac2.10 transcripts) chưa tạo — RESERVATION theo BRD §10.1 |

---

**End of STC.**




## Addendum — SA4E-459 Wave A test cases

| TC | File | Checks |
|---|---|---|
| UT-KBRAG-01..07 | backend/src/config/kb-rag/__tests__/kb-rag-resolver.test.ts | default, admin > default, env > admin + locked (1/true/0/FALSE), invalid env warned + ignored, zod validation, store hot update / clear, runtime env wins |
| IT-KBRAG-01..08 | backend/src/server/routes/__tests__/admin.config-kbrag.test.ts | GET meta, PATCH on/off hot + history, 0/1 strings, 400 invalid, 404 unknown key, 409 LOCKED_BY_ENV, reset, 401, SPA renders toggle |
| IT-KBRAG-09..10 | backend/src/server/routes/__tests__/admin.config-kbrag-search.test.ts | PATCH switches handleSearch hybrid ↔ legacy without restart |
| GATE-00, A1, B1, B2, D1 | backend/src/modules/memory/engine/hybrid/__tests__/HybridDefaultGate.test.ts | two users same project, held exclusion on vector+graph, resolved hold, embedding failure ⇒ lexical-only + warn |
| PG-00, A1, B1, D1 | backend/src/modules/memory/engine/hybrid/__tests__/HybridDefaultGate.pg.test.ts | same on PostgreSQL UAT isolated schema |
| UT-TDS-01/01b | backend/src/modules/orchestration/__tests__/ToolDescriptionSync.test.ts | mem_search description names `kbRag.hybridSearchEnabled` |


## Addendum 2026-12-24 — test case đã thực thi (SA4E-459 Wave D, HEAD `d4ea1cef`)
| Test file | Mức | Kết quả 2026-12-24 |
|---|---|---|
| `server/routes/__tests__/admin.config-kbrag.test.ts` | UT/IT | Passed |
| `admin.config-kbrag-search.test.ts` | UT/IT | Passed |
| `config/kb-rag/__tests__/kb-rag-resolver.test.ts` | UT/IT | Passed |
| `kb-rag-store.test.ts` | UT/IT | Passed |
| `engine/hybrid/__tests__/* (HybridDefaultGate, HybridDefaultGate.pg, HybridSearchService.chunk-schema, RecallParaphraseVi, QueryEmbedGuard, RrfFusion, ContextPackager, DegradeHandler)` | UT/IT/PG parity | Passed |
| `__tests__/SA4E-461-TwoProjectIsolation.test.ts (TC-01..06)` | UT/IT | Passed |
| `orchestration ToolDescriptionSync.test.ts` | UT/IT | Passed |


---

## Addendum SA4E-461-R3 — Execution cases for the default-ON verification (2026-12-25)

| ID | Level | Case | Command / evidence | Expected |
|---|---|---|---|---|
| STC-R3-01 | Build | Backend type-check | `cd backend; npx tsc --noEmit -p .` (testdata/tsc.log) | exit 0 |
| STC-R3-02 | UT/IT | Four behaviour suites (UT-EZR-01..04, 03d, 03e; pending block; cross-project; worker findings) | G1 in suites.txt | all pass, degrade warning present |
| STC-R3-03 | UT | Resolver default true, env > admin > default, admin PATCH/history/reset, env lock 409 LOCKED_BY_ENV | G2 | all pass |
| STC-R3-04 | IT | TwoProjectIsolation TC-01..06 (TC-04/05/06 on PG) | G3 | pass; TC-02 within timeout |
| STC-R3-05 | IT | Held-entry exclusion on all legs (GATE-B1/B2, PG-B1) | G4 | held rows never returned |
| STC-R3-06 | IT | Embedding failure degrades to lexical, `degraded=true` (GATE-D1, PG-D1, DegradeHandler) | G4/G5 | pass, warn HYBRID_SEARCH_VECTOR_DEGRADE |
| STC-R3-07 | UT | Wrong model / dimension skipped (QueryEmbedGuard, fixes461) | G5 | pass |
| STC-R3-08 | IT | Legacy DB without `knowledge_chunk`: default-ON mem_search degrades with warning (chunk-schema, UT-EZR-03d) | G5/G1 | lexical result + warning, no error envelope |
| STC-R3-09 | PG | Parity suites on `sa4e_db_uat` isolated schemas | G6, G4 .pg | pass, 0 skipped, schemas dropped |
| STC-R3-10 | Run | Second consecutive full run | same command | same counts, 0 failed |
| STC-R3-11 | Perf | Query embed latency, ONNX cold/warm | `npx tsx testdata/perf-embed.mts` x3 | warm p95 well under 50 ms; cold ~1 s |

Test data: `testdata/suites.txt`, `run-suites.ps1`, `perf-embed.mts`, `vitest-run1.json`, `vitest-run2.json`, `perf-embed.log`, `tsc.log`.
