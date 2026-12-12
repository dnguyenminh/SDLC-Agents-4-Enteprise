# TA Re-Review 3 — SA4E-427 / SA4E-428 (test tickets)

Worktree: main (`ab6594d8`), thay đổi chưa commit trong working tree. Baseline: `TA-REVIEW-B.md` §10, §11 + `DEV-FIX-*.md`. Không sửa code, không commit.

## 1. Chạy kiểm tra

| Lệnh | Kết quả |
|---|---|
| `cd backend; npx vitest run src/engine/acceptance` | 3 file / 17 test PASS |
| `cd extension; npx vitest run acceptance-ac17 token-eviction.integration` | 2 file / 11 test PASS |
| `npm run test:ac` (root) | **FAIL: Missing script** |
| `test:ac` / `test:token` trong `package.json` root, backend, extension | **Không tồn tại**. `git log --all -S"test:ac"` và `-S"test:token"` không có commit nào từng thêm chúng |

## 2. SA4E-427 — blocker baseline

| # | Blocker baseline | Trạng thái | Bằng chứng |
|---|---|---|---|
| 1 | AC-04/06 chỉ đọc lại fixture | **Resolved (có giới hạn công bố)** | `acceptance-ac01-08.test.ts:95-105` gọi `CoreAgentTools.getFileSkeleton` thật theo từng snapshot (path cũ/mới ở S1/S2/S3). `:115-130` pin S3 qua `resolvePinnedContext`, `symbolByName`, `lexicalSearch`, `searchSymbols`, và kiểm `PIN_COMMIT_MISMATCH`. Rename detection và index merge commit không được test, và được ghi rõ trong comment test + matrix §1 |
| 2 | AC-09 "recall" tự so với chính nó | **Resolved** | `acceptance-ac09-12.test.ts:41-47,60-84`: oracle brute-force độc lập trên 300 vector seed, 20 query, recall@10 ≥ 0.99, snapshot distractor chứa đúng vector query không bị rò, đếm kết quả theo snapshot |
| 3 | AC-16 chỉ 1 run | **Resolved** | `acceptance-ac13-16.test.ts:118-139`: 2 run xen kẽ replay `[1..6]`, tail từ cursor 3, sau `runRetention` cursor đã prune ném `CURSOR_PRUNED` |
| 4 | AC-17 mock/hằng số | **Resolved (giới hạn công bố)** | `acceptance-ac17.test.ts` (không đổi trong working tree): số token tính từ text, assert URL `/tokenize` gốc, cả prompt lẫn schema đi qua tokenizer, khác estimate chars/4, chạy được với llama-server thật qua `SA4E_LLAMA_BASE_URL`. Giới hạn: `create-host` vẫn nhận estimate cho schema tool (file ghi rõ) |
| 5 | Câu chữ ACCEPTANCE-MATRIX | **Resolved một phần** | §1 có bảng "Faked/stubbed vs Real" cho AC-01/10/11/15/17/04/06. AC-12 khớp (`summarizeForResume` có ở `agent-state-recovery.ts:162`). **Nhưng §1 và §4 còn khẳng định gate `npm run test:ac` không tồn tại** (xem mục 4) |
| 6 | AC-01 không kiểm cách ly S1/S6 | **Resolved** | `:55-63`: `getFileSkeleton` S1 trả `['s-auth1']`, không chứa `s-adapter2`; S6 trả `['s-adapter2']` |

Tính hợp lệ của test: không có tautology hay mock rỗng trong 16 test backend. Stub còn lại (handler D/E/F của pipeline ở AC-01/10/11, policy-only ở AC-15) đều được công bố và chỉ kiểm điều phối. Traceability: 17 AC trong matrix §2 khớp 1-1 với tên test và FR-AC-02 (16 backend + 1 extension); fixture 2 repo / 5 commit / 8 snapshot khớp FR-AC-03.

### Vấn đề mới / còn mở (427)

| ID | Mức | Nội dung |
|---|---|---|
| N427-1 | **Blocker** | Script `test:ac` (root/backend/extension) mà matrix §1, §4 và FR-AC gate dựa vào **chưa từng tồn tại** trong git. Matrix mô tả sai trạng thái thực |
| N427-2 | **Blocker** | Bản test sửa (V8 fixture, AC-12/14/16 xanh) **chưa commit**. HEAD vẫn chứa test cũ, 3 test đỏ trên HEAD theo `DEV-FIX-3.md`. `ac-fixtures.ts` và 3 file test phải vào cùng một commit với matrix |
| N427-3 | Thấp | `acceptance-ac01-08.test.ts:105,131` và `acceptance-ac09-12.test.ts:85` có `});  it(` trên cùng một dòng (thiếu xuống dòng giữa test). Chỉ là định dạng |
| N427-4 | Thấp | Matrix vẫn đếm AC-04/06 là "covered 17/17" dù rename detection và index merge commit không được test. Nên ghi cột "phạm vi" ở §2 thay vì chỉ ở §1 |

**Verdict SA4E-427: CHANGES REQUESTED** (6/6 blocker baseline đã xử lý; còn N427-1 và N427-2).
Cần: (1) thêm `test:ac` vào 3 `package.json` hoặc sửa matrix bỏ lệnh đó; (2) commit ac-fixtures + 3 file test + matrix; (3) tách dòng ở N427-3.

## 3. SA4E-428 — blocker baseline

| # | Blocker baseline | Trạng thái | Bằng chứng |
|---|---|---|---|
| 1 | Backend test gán tay `toolCallId='abc'` | **Resolved** | File backend `backend/src/engine/scratchpad/__tests__/token-eviction.integration.test.ts` (đã commit ở `5f4d6027`, không nằm trong working tree) dựng message qua `historyMessageFromToolResult(..., evidenceIds:['abc'])` (`:59`) và assert exemption `call-keep` (`:68-69`, `:80`) |
| 2 | Thiếu ca trùng `toolCallId` / role khác `tool` | **Resolved** | `:83-93`: `tc-9` dùng chung cho user/assistant/tool, chỉ tool result bị tombstone |
| 3 | Extension `['ALLOW','WARN']` lỏng | **Resolved** | `extension/.../token-eviction.integration.test.ts:85` nay `toBe('ALLOW')` (diff 1 dòng, chưa commit) |
| 4 | FR-INT-04 gate `test:token` "có trong 3 package.json" | **Open (baseline sai)** | Không có `test:token` trong bất kỳ `package.json` nào (xem mục 1) |

Test chạy xanh (extension 11/11 gồm ac17). Phần extension dùng module thật, chỉ mock logger và `fetch` tokenizer. Ca "goal có dấu chấm" nằm ở 421 và đã được commit.

**Verdict SA4E-428: CHANGES REQUESTED (nhẹ).**
Cần: (1) thêm script `test:token` (backend và extension, trỏ vào các file `token-eviction.integration`) hoặc sửa FR-INT-04 tương ứng; (2) commit thay đổi 1 dòng ở extension. Không còn blocker về chất lượng test.

## 4. Ghi chú

- Cả hai ticket cùng thiếu script gate. Nên sửa trong một commit chung `chore(SA4E-427/428): add test:ac, test:token scripts`.
- TA-REVIEW-B §11 dòng "FR-INT-04: Script có trong 3 package.json" là sai, đã đính chính ở đây.

---
# Vòng 2 (re-review sau DEV bổ sung script)
Worktree main, thay đổi chưa commit (commit ở bước sau, không tính blocker). Không sửa code.
## 5. Chạy kiểm tra
| Lệnh | Kết quả |
|---|---|
| `backend: npm run test:ac` | 3 file / 17 test PASS |
| `backend: npm run test:token` | 1 file / 5 test PASS |
| `backend: npm run test:regression` | 2 file / 30 test PASS |
| `extension: npm run test:ac` | 1 file / 2 test PASS |
| `extension: npm run test:token` | 2 file / 11 test PASS |
## 6. Blocker cũ
| ID | Nội dung | Trạng thái | Bằng chứng |
|---|---|---|---|
| N427-1 | Thiếu script `test:ac` | **Resolved** | Có trong `backend/package.json:18` và `extension/package.json:582`; matrix §1 (dòng 14), §4 nay mô tả đúng, ghi "no root-level script" |
| N427-2 | Test sửa chưa commit | **Resolved về nội dung** | `ac-fixtures.ts`, 3 file test và matrix đã sửa trong working tree, xanh. Commit để bước sau |
| N427-3 | `});  it(` cùng dòng | **Resolved** | grep `\}\);\s+it\(` trên `acceptance/__tests__` không còn kết quả |
| N427-4 | Cột phạm vi AC-04/06 | Thấp, giữ nguyên | Đã có ở matrix §1 |
| 428-4 | Thiếu script `test:token` | **Resolved** | `backend/package.json:20`, `extension/package.json:583` |
| 428-3 | Extension assert lỏng, chưa commit | **Resolved về nội dung** | Sửa trong working tree, xanh; commit ở bước sau |
## 7. Non-blocking
- NB-1: gate `test:regression` (backend: `src/engine/regression` + `migration-v7`) hẹp hơn FR-REG-03. Ghi nhận, nên mở rộng sau.
- NB-2: không có script ở root; matrix đã nêu rõ, chạy theo từng package.
## 8. Verdict vòng 2
- **SA4E-427: APPROVED**
- **SA4E-428: APPROVED**
Điều kiện: commit cùng nhóm (ac-fixtures, 3 file test, extension token-eviction test, 2 package.json, matrix).
