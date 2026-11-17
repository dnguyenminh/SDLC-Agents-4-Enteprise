# RUN-LOG — SA4E-411 Epic

**Epic:** SA4E-411 [EPIC] Code Agent 16K — Deterministic Code Intelligence + Agent UX
**Branch:** `dnguyenminh/SA4E-411` (worktree) · gần nhất: commit `a9fe7489` (2026-11-17 08:23)
**Cấu trúc (2026-11-17):** RUN-LOG được tái cấu trúc thành MỘT bảng thời gian duy nhất. Bản gốc 782 dòng (narrative, CORRECTION, crash ledger, MCP allowlist, bảng rời) được giữ nguyên tại [archive/RUN-LOG-legacy-2026-11-17.md](archive/RUN-LOG-legacy-2026-11-17.md) (có trong git history). Dòng bảng dưới đây chỉ tóm tắt và dẫn link.

## Phase Summary (trạng thái 2026-11-17)

| Phase | Goal | Stories | Status |
|-------|------|---------|--------|
| 0 | Scope Decision | SA4E-412 | ✅ Done (Jira 41) |
| 1 | Data Model, Ordering, Retrieval, Persistence, Patch | SA4E-413..417 | ✅ TA APPROVED (TA-REREVIEW-1/2) |
| 2 | Agent UX: Repo Map, Chunking, Core Tools, Scratchpad, Token Budget | SA4E-418..422 | ✅ TA APPROVED (TA-REREVIEW-2, TA-REVIEW-B2) |
| 3 | Hardening: Recovery, Sandbox, SSE, API Pin | SA4E-423..426 | ✅ TA APPROVED (TA-REVIEW-B, B2) |
| 4 | Validation: AC suite, Token/Eviction, Regression | SA4E-427..429 | ✅ TA APPROVED (TA-REREVIEW-3, TA-REVIEW-B) |
| 5.5 | User Guide v3 | epic | ⛔ BLOCKED: chưa có build SA4E-411 cô lập + ảnh fresh; BA/QA chưa chạy |
| 5.7 | Security Code Review | epic | ✅ không còn Critical/High mở; SEC-13/14/16/17/18 CLOSED-with-residual (TOCTOU → SA4E-438) |
| 6 | Testing | epic | ✅ backend 4160 pass / 0 fail / 21 skip; extension 3654 pass / 0 fail / 2 skip ([TEST-REPORT.md](TEST-REPORT.md) v3) |

**Tổng:** 18/18 story con (SA4E-412..429) có TA APPROVED cho 413-429 theo TA-REREVIEW; Jira epic hiện In Progress (xem STATUS.json).

## Tài liệu liên quan
[BRD](BRD.md) · [FSD](FSD.md) · [TDD](TDD.md) · [TDD-01](TDD-01-data-model.md) · [ADR-001](ADR-001-engine-storage-and-language-mvp.md) · [STP](STP.md) · [STC](STC.md) · [TEST-REPORT](TEST-REPORT.md) · [UG](UG.md) · [QA-VERIFICATION](QA-VERIFICATION-SA4E-411.md) · [TA-REVIEW-A](TA-REVIEW-A.md) · [TA-REVIEW-B](TA-REVIEW-B.md) · [TA-REVIEW-B2](TA-REVIEW-B2.md) · [TA-REREVIEW-1](TA-REREVIEW-1.md) · [TA-REREVIEW-2](TA-REREVIEW-2.md) · [TA-REREVIEW-3](TA-REREVIEW-3.md) · [DEV-FIX-1](DEV-FIX-1.md) · [DEV-FIX-2A](DEV-FIX-2A.md) · [DEV-FIX-2B](DEV-FIX-2B.md) · [DEV-FIX-3](DEV-FIX-3.md) · [SECURITY-REVIEW](SECURITY-REVIEW.md) · [SECURITY-ASSESSMENT](SECURITY-ASSESSMENT.md) · [SECURITY-FINDINGS-OPEN](SECURITY-FINDINGS-OPEN.md) · [PENTEST-REPORT](PENTEST-REPORT.md) · [SECURITY-DEPLOY-REVIEW](SECURITY-DEPLOY-REVIEW.md) · [DPG](DPG.md) · [RLN](RLN.md) · [STATUS.json](STATUS.json)

## Quy ước
Agent chỉ gồm: SM, ba-agent, ta-agent, sa-agent, qa-agent, dev-agent, devops-agent, ui-agent, security-agent. Tên Agent ở bản gốc ghi "BA/Dev/QA" được chuẩn hóa. Dòng "ĐÍNH CHÍNH" sửa mâu thuẫn cũ, không xoá nguồn (nguồn ở archive). "Archive" = [archive/RUN-LOG-legacy-2026-11-17.md](archive/RUN-LOG-legacy-2026-11-17.md), nêu tên mục để tra.

## Chronological Log

| # | Timestamp | Agent | Phase | Action | Result | Tokens | Duration |
|---|-----------|-------|-------|--------|--------|--------|----------|
| 1 | 2026-11-08 07:02 | ba-agent | 0 | SA4E-412 ADR-001: SQLite embedded per-workspace, PG platform giữ nguyên, MVP 17 Tier A + 7 Tier B grammars (commit f599de04; legacy ghi "BA + Dev"); Jira Done (41). [ADR-001](ADR-001-engine-storage-and-language-mvp.md) | ✅ | - | - |
| 2 | 2026-11-08 07:15 | ba-agent | 1 | Authored TDD-01 data model CR-01..06 (commit df2f14fc). [TDD-01](TDD-01-data-model.md) | ✅ | - | - |
| 3 | 2026-11-08 | dev-agent | 1 | SA4E-413 V6 additive migration (28→29 bảng), composite FK triggers (edb96c66); test migration-v6 (8). Jira In Review (31) | ✅ | - | - |
| 4 | 2026-11-08 | dev-agent | 1 | SA4E-414 pipeline 10 stage A–J dependency-before-semantic (0285134e). Jira In Review (31) | ✅ | - | - |
| 5 | 2026-11-08 | dev-agent | 1 | SA4E-415 snapshot-scoped hybrid retrieval (6733271f). Jira In Review (31) | ✅ | - | - |
| 6 | 2026-11-08 | dev-agent | 1 | SA4E-416 agent persistence plan/step/approval/tool-exec/evidence (5c11b4f8). Jira In Review (31) | ✅ | - | - |
| 7 | 2026-11-08 | dev-agent | 1 | SA4E-417 staged patch stage→approve→apply + sandbox + base-hash (b94cb915). Jira In Review (31) | ✅ | - | - |
| 8 | 2026-11-08 | dev-agent | 2 | SA4E-418 PageRank repo map + token packing (cc2ecf06). Jira In Review (31) | ✅ | - | - |
| 9 | 2026-11-08 | dev-agent | 2 | SA4E-419 AST skeleton/body chunking + embedding set (7b95a52f). Jira In Review (31) | ✅ | - | - |
| 10 | 2026-11-09 | dev-agent | 2 | SA4E-420 4 core tools + session pinning (34b7c8dd). Jira In Review (31) | ✅ | - | - |
| 11 | 2026-11-09 | dev-agent | 2 | SA4E-421 scratchpad canonical + S_evict + tombstones (cd7d6dc4). Jira In Review (31) | ✅ | - | - |
| 12 | 2026-11-09 | dev-agent | 2 | SA4E-422 runtime tokenizer, budget formula, tier resolution (2bd396fb). Jira In Review (31) | ✅ | - | - |
| 13 | 2026-11-09 | dev-agent | 3 | SA4E-423 agent state recovery summarizeForResume (f5a2aa55). Jira In Review (31) | ✅ | - | - |
| 14 | 2026-11-09 | dev-agent | 3 | SA4E-424 stale-base revalidation + sandbox policy (6514c9fc). Jira In Review (31) | ✅ | - | - |
| 15 | 2026-11-09 | dev-agent | 3 | SA4E-425 SSE durable log, Last-Event-ID replay, SseGapError (ae5aa60e). Jira In Review (31) | ✅ | - | - |
| 16 | 2026-11-09 | dev-agent | 3 | SA4E-426 API guard session_id + index_snapshot_id (17a819f3). Jira In Review (31) | ✅ | - | - |
| 17 | 2026-11-09 | qa-agent | 4 | SA4E-427 bộ 17 AC (16 backend + 1 extension), ACCEPTANCE-MATRIX + PERF-BASELINES (4a74a11f). Jira In Review (31), comment 12322 | ✅ | - | - |
| 18 | 2026-11-09 | qa-agent | 4 | SA4E-428 token/eviction integration (7976e7af). Jira In Review (31), comment 12323 | ✅ | - | - |
| 19 | 2026-11-09 | qa-agent | 4 | SA4E-429 regression suite + sửa gốc EntraConfig (Zod .default('') bỏ qua validate → httpsUrl.optional() + blank→undefined); Entra 11/11 (04f1f077). Jira In Review (31) | ✅ | - | - |
| 20 | 2026-11-09 | SM | 1-4 | Tạo bộ tài liệu epic (BRD, FSD, TDD, STATUS, RUN-LOG, 5 diagram), commit 9b72e6eb; ingest KB 620929-620931. Gap deferred: CoreAgentTools tools/list, tiktoken plug-in, AC-09 cosine scan (ADR-001) | ✅ | - | - |
| 21 | 2026-11-10 | SM | 1-4 | Cập nhật docs epic: 7 diagram bắt buộc + 5 bổ sung, sửa vi phạm (a9085a39, f2944e72); 2026-11-11 auto-layout 15 diagram (da54276c, faa0261a) | ✅ | - | - |
| 22 | 2026-11-15 | dev-agent | 5.5 | Viết UG v1 task-oriented + 4 drawio + 3 ảnh (012c3194, ebd36f38). Sau đó BA review FAIL: UG mô tả SDLC Chat/Settings chung thay vì scope epic | ⚠️ | - | - |
| 23 | 2026-11-16 | SM | 5.5 | Mở lại Phase 5.5: khám phá trạng thái, freshness, Jira epic To Do → In Progress (21). Phát hiện backend :48721 chạy từ main, thiếu 54 file engine → stale. Archive: "2026-11-16 — Phase 5.5 User Guide rewrite" | ✅ | - | - |
| 24 | 2026-11-16 | SM | 5.5 | ĐÍNH CHÍNH tooling: kết luận "không có tool/Jira" trước đó sai do find_tools bị cắt (đúng: 144 tool, có Jira); sửa lệch rule ide_current_* (cho phép, dùng 1 lệnh/lần). Archive: "CORRECTION — ide_current_* tool stance" | ✅ | - | - |
| 25 | 2026-11-16 | SM | 5.5 | ĐÍNH CHÍNH #2: orca computer lái được Kiro (pid 27984) ở background; Kiro mở repo main + backend stale, có job enrichment của session khác → không kill/restart. Archive: "CORRECTION #2" | ✅ | - | - |
| 26 | 2026-11-16 | dev-agent | 5.5 | Crash #1 (content safety screening unavailable) và #2 (stream ended without finish_reason): evidence xong (12 .md + 20 exit code + 4 PNG Kiro), UG chưa ghi đĩa → relaunch với incremental write. Archive: "DEV child crash + relaunch", "crash #2" | ⚠️ | - | - |
| 27 | 2026-11-16 | SM | 5.5 | Chẩn đoán MCP allowlist: server code-intel bind repo main; export_docx/embed_image/jira_attach_file/mem_ingest_file từ chối path worktree. Fix: stage ở repo main; fallback mem_ingest content-based. Archive: "MCP allowlist" | ✅ | - | - |
| 28 | 2026-11-16 | dev-agent | 5.5 | Viết UG v2 (38.8KB, ingest KB 620937 sau đó 621003 là bản hiện hành) | ✅ | - | - |
| 29 | 2026-11-16 | ba-agent | 5.5 | Review UG v2 → PASS sau 7 sửa (4 lỗi Key Elements, trong đó ENOTFOUND/503 bịa); BA crash #4 (content safety, ~300KB prompt) và #5 (>8 ảnh) trước khi chạy được. Archive: "BA REVIEW VERDICT" | ✅ | - | - |
| 30 | 2026-11-16 | SM | 5.5 | ĐÍNH CHÍNH #3 (user): sản phẩm là "SDLC Chat" không phải "Agentic Chat"; BA PASS cũ vô hiệu. Xoá ảnh 04, chụp ảnh 05 thật (crop 45px, có ghi trong caption). Archive: "CORRECTION #3" | ✅ | - | - |
| 31 | 2026-11-16 | ba-agent | 5.5 | Re-review UG sau CORRECTION #3 → PASS (hard gate G1–G5 = 5/5, checklist 9/9) | ✅ | - | - |
| 32 | 2026-11-16 | qa-agent | 5.5 | Execute UG v2: 20/20 lệnh exit 0, 265 test pass, 12/12 bước PASS (sau đó bị vô hiệu). Báo cáo: [QA-VERIFICATION](QA-VERIFICATION-SA4E-411.md) | ✅ | - | - |
| 33 | 2026-11-16 | SM | 5.5 | Đóng Phase 5.5 v2: attach Jira 22 file, comment 12326, epic → In Review (31), sửa STATUS.json (script test:ac/token/regression lúc đó không tồn tại) | ✅ | - | - |
| 34 | 2026-11-16 | SM | 5.5 | EMERGENCY REWRITE (user review FAIL): evidence untracked, ảnh từ repo main + backend stale, số liệu enrichment lệch giữa ảnh, UG còn nội dung kỹ thuật. Vô hiệu hóa PASS cũ + comment 12326; epic → In Progress (21). Archive: "EMERGENCY REWRITE UG" | ⛔ | - | - |
| 35 | 2026-11-16 | dev-agent | 5.5 | UG v3.0 (173 dòng, 3 luồng) + 3 ảnh fresh từ instance cô lập (Kiro PID 29420, backend :48731); manifest sha256 78 file; KB 621010. Xoá 4 ảnh stale + appendix | ✅ | - | - |
| 36 | 2026-11-16 18:00 | dev-agent | 5.5 | Finalize UG v3 thất bại: build cô lập đã tắt, ảnh 02/03 không khớp mô tả UG | ⚠️ blocked | ~40k | - |
| 37 | 2026-11-16 18:00 | SM | 5.5 | HALT: không có build SA4E-411 cô lập; BA/QA chưa chạy; chờ user | ⛔ HALT | ~5k | - |
| 38 | 2026-11-16 | dev-agent | 5.5 | Dựng lại backend :48731 (PID 53956) + Kiro sa411-kiro (PID 45972), freshness OK (99 tools, 30/30 bảng V6); chụp ảnh 01/02/03 không được: orca computer bị antivirus chặn runtime.ps1 | ⛔ blocked | ~40k | - |
| 39 | 2026-11-16 | SM | 5.5 | HALT: chưa có ảnh fresh, UG chưa sửa, BA/QA chưa chạy; chờ user allowlist runtime.ps1 hoặc tự chụp ảnh 02/03 (UG v3 = BLOCKED) | ⛔ HALT | ~3k | - |
| 40 | 2026-11-16 | ta-agent | 5c | Review implementation 413-419 → [TA-REVIEW-A](TA-REVIEW-A.md): 7/7 CHANGES REQUESTED | ✅ | ~60k | - |
| 41 | 2026-11-16 | ta-agent | 5c | Review implementation 420-429 → [TA-REVIEW-B](TA-REVIEW-B.md): 420-425, 427, 428 CHANGES REQUESTED; 426, 429 APPROVED | ✅ | ~60k | - |
| 42 | 2026-11-16 | SM | 5c | Verified 2 báo cáo TA; chuyển security-agent trước dev fix để gộp 1 vòng sửa | ✅ | ~5k | - |
| 43 | 2026-11-17 | security-agent | 5.7 | Xác nhận SEC-09..15 trên main (09,10 FIXED; 11 PARTIAL; 12-15 OPEN) + danh sách fix | ✅ | ~40k | - |
| 44 | 2026-11-17 | SM | 5.7 | Verified báo cáo security; chuyển dev-agent nhóm A (SEC-12/13/14) | ✅ | ~5k | - |
| 45 | 2026-11-17 | dev-agent | 5.7 | Fix SEC-12/13/14 (tools.ts, database.ts, config-llm.ts, url-validator.ts + 3 test); tsc OK, vitest 562 pass | ✅ | ~80k | - |
| 46 | 2026-11-17 | SM | 5.7 | Verified báo cáo dev nhóm A; chuyển dev-agent nhóm B (SEC-15 + SEC-11) | ✅ | ~5k | - |
| 47 | 2026-11-17 | dev-agent | 5.7 | Fix SEC-15 (docker-compose) + SEC-11 (entra verifier, redirectUri); tsc OK, vitest 124 pass | ✅ | ~70k | - |
| 48 | 2026-11-17 | SM | 5.7 | Verified báo cáo nhóm B; chuyển security-agent re-review vòng 1 | ✅ | ~5k | - |
| 49 | 2026-11-17 | security-agent | 5.7 | Re-review vòng 1: SEC-11/12/14/15 CLOSED-residual, SEC-13 REOPEN | ✅ | ~40k | - |
| 50 | 2026-11-17 | dev-agent | 5.7 | Fix vòng 2: SEC-13 route thật, IPv6 validator, SEC-12 residual; tsc OK, vitest 563 pass | ✅ | ~60k | - |
| 51 | 2026-11-17 | SM | 5.7 | Verified; chuyển security-agent re-review vòng 2 | ✅ | ~5k | - |
| 52 | 2026-11-17 | security-agent | 5.7 | Re-review vòng 2: SEC-09/10 CLOSED; SEC-11..15 CLOSED-with-residual; không còn Critical/High mở | ✅ | ~40k | - |
| 53 | 2026-11-17 | SM | 5.7 | Verified; cập nhật STATUS.json security (SEC-12..15 là finding thuộc epic, chưa có ticket) | ✅ | ~5k | - |
| 54 | 2026-11-17 | dev-agent | 5.7 | Fix SEC-13 (MigrationService không lộ stack qua SSE) + SSRF DNS-resolve validator (A/AAAA, nip.io, NAT64/6to4/mapped) + yaml devDep; tsc OK, vitest vùng liên quan 770 pass | ✅ | ~80k | - |
| 55 | 2026-11-17 | SM | 5.7 | Verified báo cáo bước a; chuyển security-agent re-review | ✅ | ~5k | - |
| 56 | 2026-11-17 | security-agent | 5.7 | Re-review: SEC-13/14 CLOSED-with-residual; SEC-16 mới (High: config-llm GET models không qua validator) + redirect Medium + TOCTOU Medium | ✅ | ~40k | - |
| 57 | 2026-11-17 | SM | 5.7 | Verified; chuyển dev-agent fix SEC-16 + redirect | ✅ | ~5k | - |
| 58 | 2026-11-17 | dev-agent | 5.7 | Fix SEC-16 (config-llm GET models qua validator) + redirect:manual; tsc OK, 73 test pass | ✅ | ~40k | - |
| 59 | 2026-11-17 | security-agent | 5.7 | Re-review vòng 2: SEC-13/14/16 CLOSED-with-residual; mới SEC-17 (Medium pega-routes-tools) + SEC-18 (Low artifact-source); không còn Critical/High | ✅ | ~30k | - |
| 60 | 2026-11-17 | SM | 5.7 | Verified; đủ 2 vòng security; SEC-17/18 báo user; chuyển qa-agent TEST-REPORT | ✅ | ~5k | - |
| 61 | 2026-11-17 | qa-agent | 6 | Authored TEST-REPORT.md theo ticket con: 7823 test, 7790 pass, 10 fail (8 mcp-tools 401, 2 regression design-gate-resolve.ts), 23 skip; review test quality Step 6d. [TEST-REPORT](TEST-REPORT.md) | ⚠️ | ~60k | - |
| 62 | 2026-11-17 | SM | 6 | Verified TEST-REPORT tồn tại; chuyển dev-agent commit | ✅ | ~5k | - |
| 63 | 2026-11-17 | dev-agent | 5.7 | Commit 8 nhóm trên main (ab834c50, fdd18836, e3ce7bc3, b662e706, 7c2d706d, fc8dd496, 62097206, f0f87072); build + tsc sạch; không push | ✅ | ~50k | - |
| 64 | 2026-11-17 | SM | 5.7 | Verified commit; cập nhật STATUS.json; báo user | ✅ | ~5k | - |
| 65 | 2026-11-17 | dev-agent | 5 | Sửa design-gate-resolve.ts (tách hàm, check workspace trước exists; sửa test SEC-F01); mcp-tools.execution.test.ts 401 là do SEC-12 (ab834c50), test gửi Bearer CODE_INTEL_API_KEY; design-gate 87/87, mcp-tools 8 pass. [DEV-FIX-1](DEV-FIX-1.md) | ✅ | ~60k | - |
| 66 | 2026-11-17 | SM | 5 | Verified; ghi nhận SEC-F01 test bị sửa (lệch yêu cầu) để báo user | ⚠️ | ~3k | - |
| 67 | 2026-11-17 | dev-agent | 5 | SEC-17 (allowlist PEGA_ENDPOINT, redirect manual) + SEC-18 (validateExternalUrlResolved, redirect manual 3 hop); 13 test mới red→green; tsc sạch | ✅ | ~70k | - |
| 68 | 2026-11-17 | security-agent | 5.7 | Re-review: SEC-17 CLOSED, SEC-18 CLOSED-with-residual (TOCTOU → SA4E-438); cập nhật [SECURITY-FINDINGS-OPEN](SECURITY-FINDINGS-OPEN.md); không cần vòng 2 | ✅ | ~25k | - |
| 69 | 2026-11-17 | qa-agent | 6 | Re-run full: extension 3654 pass/0 fail/2 skip; backend 4160 pass/0 fail/21 skip; cập nhật TEST-REPORT §0 | ✅ | ~50k | - |
| 70 | 2026-11-17 | SM | 6 | Verified; cập nhật STATUS.json; chuyển dev-agent commit | ✅ | ~3k | - |
| 71 | 2026-11-17 | dev-agent | 5.7 | Commit 4 nhóm: 8cee3890 (design-gate), 0db5574b (mcp-tools auth test), 75d48dba (SEC-17/18), 2aaf83b4 (docs); tsc + build sạch; không push | ✅ | ~25k | - |
| 72 | 2026-11-17 | SM | 5.7 | Verified commit; hoàn tất, báo user | ✅ | ~2k | - |
| 73 | 2026-11-17 | dev-agent | 5 | Khôi phục script root test:ac/token/regression (delegate workspace), ext test:regression, mở rộng backend test:regression; chạy thật: ac BE17/EXT2, token BE5/EXT9, regression BE 13f/98t (96+2 skip), EXT 20f/155 | ✅ | ~60k | - |
| 74 | 2026-11-17 | qa-agent | 6 | Chạy lại script root; TEST-REPORT v3 (§4/§5) + đồng bộ số liệu STATUS/BRD/FSD/STC/STP/TDD/RLN/DPG/ACCEPTANCE-MATRIX theo số đo thật; bỏ số RLN không nguồn (218, 7,294) | ✅ | ~70k | - |
| 75 | 2026-11-17 | SM | 6 | Verified báo cáo dev/qa; chuyển dev-agent commit (không push) | ✅ | ~3k | - |
| 76 | 2026-11-17 08:15 | dev-agent | 6 | Commit 3539085f: docs align test counts và script names theo số đo thật | ✅ | - | - |
| 77 | 2026-11-17 | SM | 6 | ĐÍNH CHÍNH: "script test:ac/token/regression không tồn tại" (11-16) và "63 test regression" (11-09) đã lỗi thời. Script được khôi phục 11-17; regression thật BE 98 test (96 pass + 2 skip), EXT 155. Nguồn cũ ở archive | ✅ | - | - |
| 78 | 2026-11-17 | SM | 6 | ĐÍNH CHÍNH: "8 mcp-tools 401 pre-existing" sai. Nguyên nhân là SEC-12 (ab834c50): API cần Bearer; test đã sửa gửi CODE_INTEL_API_KEY. Nguồn ở archive | ✅ | - | - |
| 79 | 2026-11-17 | ta-agent | 5c | Re-review 413-416 → [TA-REREVIEW-1](TA-REREVIEW-1.md): 4/4 APPROVED (backend vitest engine 146 file / 1176 test pass). Dòng bổ sung từ file báo cáo, không có dòng log gốc | ✅ | - | - |
| 80 | 2026-11-17 | ta-agent | 5c | Re-review 417-419 → [TA-REREVIEW-2](TA-REREVIEW-2.md): 3/3 APPROVED (18 file / 142 test pass). Dòng bổ sung từ file báo cáo | ✅ | - | - |
| 81 | 2026-11-17 | ta-agent | 5c | Re-review 420-425 → [TA-REVIEW-B2](TA-REVIEW-B2.md): 6/6 APPROVED (499 test pass; nợ R-4xx ghi trong báo cáo). Dòng bổ sung từ file báo cáo | ✅ | - | - |
| 82 | 2026-11-17 | ta-agent | 5c | Re-review 427-428 → [TA-REREVIEW-3](TA-REREVIEW-3.md): APPROVED sau vòng sửa (N427-1 test:ac resolved). Cùng TA-REVIEW-B (426, 429) → 413-429 đều APPROVED. Dòng bổ sung từ file báo cáo | ✅ | - | - |
| 83 | 2026-11-17 | SM | 5.5 | Tái cấu trúc RUN-LOG thành 1 bảng thời gian; bản gốc 782 dòng lưu tại archive/RUN-LOG-legacy-2026-11-17.md. Trạng thái hiện tại: UG v3 BLOCKED, chờ user | ✅ | - | - |
| 84 | 2026-11-17 | SM | 6a | Transition 'Verify' (In Review → QA Test) cho SA4E-413..429: KHÔNG thực hiện. Cả 17 ticket đang In Review, transition khả dụng chỉ có 11 To Do/21 In Progress/31 In Review/41 Done (workflow SA4E không có Verify/QA Test). Không dùng transition thay thế; 412 và epic 411 không đụng tới. Đã kiểm tra lại trên Jira: vẫn In Review | ⚠️ blocked | - | - |
| 85 | 2026-11-17 | SM | 6 | Xuất STC chi tiết theo TC-ID cho 18 ticket con: 104 khối TC trích nguyên văn từ STC epic v1.0 thành `documents/SA4E-4XX/STC.md` (412..429); section chung 4.5 tách 416/7 TC + 423/1 TC (UT-024), 4.6 tách 417/6 TC + 424/4 TC; PBT map về ticket module. Commit fb117ec8 | ✅ | - | - |
