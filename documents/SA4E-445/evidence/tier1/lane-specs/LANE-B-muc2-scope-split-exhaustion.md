# LANE B — SA4E-445 Vòng 2 (P0 Mục 2 — Scope Split + Single-File Scope Exhaustion)

Bạn là DEV-AGENT thực hiện MỘT vòng sửa code có đặc tả đóng đinh cho ticket SA4E-445, repo `C:\projects\kiro\SDLC-Agents-4-Enterprise` (Windows, pwsh). KHÔNG chạy pipeline SDLC, KHÔNG gọi agent khác, KHÔNG viết tài liệu thiết kế, KHÔNG đụng `documents/**` (trừ listfile build-evidence cho size-scan).

## File sở hữu (CHỈ được sửa / tạo file trong danh sách này)
- `extension/src/pi-workflow/peer/delegation-estimate-split.ts`       (MỤC 2a)
- `extension/src/pi-workflow/peer/delegation-scopes-split.ts`        (MỤC 2a)
- `extension/src/pi-workflow/peer/delegation-budgeted-rounds.ts`     (MỤC 2b)
- `extension/src/pi-workflow/peer/delegation-next-spec.ts`           (MỤC 2b)
- `extension/src/pi-workflow/peer/delegation-estimate-files.ts`      (chỉ nếu cần lọc `generated/` + `*.d.ts`)
- `extension/src/pi-workflow/peer/delegation-estimate-constants.ts`  (chỉ nếu cần hằng số)
- file test MỚI (tiền tố `sa4e-445-uat-part19-replay-scope-`) đặt trong `extension/src/pi-workflow/__tests__/`
- Nếu cần tách module để giữ ≤200 dòng/file hoặc để có MỘT nguồn sự thật cho quy tắc loại file: file MỚI trong cùng thư mục, tên `*-<concern>.ts`

Mọi thứ dưới đây đã được SM verify độc lập trên repo thật + transcript phiên `6b8fcb54` — đây là root cause, không phải giả thuyết.

---

## MỤC 2a — Khi split scope: bỏ qua `generated/` + `*.d.ts`, và KHÔNG bỏ rơi file `.ts` ở ROOT thư mục

Sites: `peer/delegation-estimate-split.ts:14-47`, `peer/delegation-scopes-split.ts:67-83` (+ `peer/delegation-estimate-files.ts`).

HIỆN TRẠNG (đo thật từ `6b8fcb54`):
- `delegation-estimate-files.ts` `listCodeFiles()`: `CODE_EXT` (`delegation-estimate-constants.ts` L8) khớp `.ts` ⇒ file `*.d.ts` (declaration) ĐƯỢC tính là code file; thư mục `generated/` cũng được quét ⇒ scope sinh ra gồm `generated/PegaExprLexer.d.ts` (12–13 dòng — file sinh tự động) thay vì file thật.
- `delegation-estimate-split.ts` `splitScope()` (L14–28): khi thư mục có NHIỀU hơn 1 subdir ⇒ trả `subdirs.map(e => `${scope}/${e.name}`)` ⇒ CÁC FILE `.ts` Ở ROOT THƯ MỤC BỊ BỎ RƠI — ví dụ `backend/src/modules/pega/expression/ExprOperators.ts` (93 dòng), `ExprNodeEvaluator.ts`, `ExpressionParser.ts`… Đây là 1 trong 3 golden bug của benchmark (`scripts/scorecard/benchmark.mjs` `BENCH.scopes`).
- `delegation-scopes-split.ts` `splitSmallTierScope()` (L67–74) + `subdirsWithCount()` + `countCodeFiles()`: chỉ nhìn subdir ⇒ cũng bỏ rơi file root.

YÊU CẦU:
(a) Loại `generated/` + `*.d.ts` khỏi MỌI danh sách code file dùng để split/estimate:
   - `listCodeFiles()` phải BỎ QUA thư mục tên `generated` và file có đuôi `.d.ts`;
   - `countCodeFiles()` + `subdirsWithCount()` phải dùng CÙNG một quy tắc (không đếm `generated/` hay `*.d.ts`);
   - quy tắc phải nhất quán giữa estimate và split — dùng MỘT hằng/helper dùng chung (tạo module mới `delegation-scope-files.ts` nếu cần) để KHÔNG copy-paste 2 lệch nhau.
(b) KHÔNG bỏ rơi file `.ts` ở ROOT khi thư mục có subdir:
   - `splitScope()` khi `subdirs.length > 1` phải trả về CẢ nhóm subdir LẪN file root (file root là 1 scope lẻ, ví dụ `backend/src/modules/pega/expression/ExprOperators.ts`);
   - `splitSmallTierScope()` cũng phải phủ file root;
   - ràng buộc `MAX_SMALL_TIER_MICRO_SCOPES = 6` vẫn phải được tôn trọng: khi vượt, chọn 1 quy tắc dứt khoát và ghi rõ trong comment + test. ƯU TIÊN PHỦ FILE ROOT (file thật, có bug) để không lặp lại bug bỏ rơi `ExprOperators.ts`.
(c) KHÔNG đổi hợp đồng public: `splitScope`, `splitOversizedScopes`, `splitScopesBalanced` giữ nguyên chữ ký; hành vi ngoài 2 điểm (a)(b) giữ nguyên.

AC (test bắt buộc) — dùng FIXTURE tạo trong thư mục tạm của OS (`fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-scope-'))`) hoặc `path.resolve(__dirname, ...)`; TUYỆT ĐỐI không assert phụ thuộc file thật của repo (repo thay đổi theo thời gian):
1. Fixture `scope/` chứa `ExprOperators.ts` (root) + `sub/a.ts` + `sub/b.ts` ⇒ `splitScope` trả về scope chứa `ExprOperators.ts` (root) VÀ các scope con. Assert: file root KHÔNG bị mất.
2. Fixture `scope/generated/PegaExprLexer.d.ts` + `scope/keep.ts` ⇒ KHÔNG scope nào chứa `generated/` hay `.d.ts`.
3. Fixture `scope/root.ts` + `scope/generated/x.d.ts` ⇒ split vẫn phủ `root.ts`.
4. Regression: `splitScopesBalanced(root, ['backend/src','e2e/src','extension/src'], 8, 16384)` vẫn ≤8 scope và vẫn có scope từ mọi root (không mất root nào) — xem test hiện có `extension/src/pi-workflow/__tests__/sa4e-445-uat-bb3-bb4.test.ts` L80.
5. Regression: `splitOversizedScopes` vẫn tôn trọng `SMALL_TIER_SCOPE_FILE_THRESHOLD` — xem test hiện có `sa4e-445-12factors-16k.test.ts` L185 và `sa4e-445-uat-aa1-aa7.test.ts` L390.

---

## MỤC 2b — Single-File Scope Exhaustion: scope là 1 FILE ⇒ `scopeExhausted` TRUE ⇒ KHÔNG retry Round 2

Sites: `peer/delegation-budgeted-rounds.ts:19-32`, `peer/delegation-next-spec.ts:96-111`.

HIỆN TRẠNG (đo thật từ `6b8fcb54`):
- `delegation-budgeted-rounds.ts` `computeRealFilesInScope()` gọi `listScopeFiles(ctx.workspaceRoot, spec.scope, { excludeTests: true })`. Với scope là MỘT FILE, `collectAllFiles()`/`collectFilesRoundRobin()` (`peer/worker-scope-prefetch-files.ts`) gọi `fs.readdirSync(<file>)` ⇒ lỗi ⇒ trả `[]` ⇒ `realFiles = []`.
- `delegation-next-spec.ts` `buildScopeCtx()` (L99): `scopeExhausted = realFiles.length > 0 && realFiles.every(f => coveredFiles.has(f))` ⇒ với `realFiles=[]` luôn FALSE ⇒ worker đã đọc XONG file, trả `FINDINGS: 0` ⇒ `handleCleanZero()` vẫn sinh NEUTRAL RETRY ở round 1 ⇒ Round 2 RETRY lại toàn bộ 5 file lẻ đã đọc 100% ở Round 1 (`astBuilder.ts`, `exprEmit.ts`, `PegaExprLexer.d.ts`, `analyzer-activity.ts`, `analyzer-declare.ts`) ⇒ đốt thêm ~15 phút vô ích.

YÊU CẦU (theo đặc tả đã chốt):
- Trong `computeRealFilesInScope`: nếu `spec.scope` là 1 FILE TỒN TẠI trên đĩa ⇒ `realFilesInScope.set(spec.scope, [normalizedRelPath])`, với `normalizedRelPath` = đường dẫn RELATIVE workspace, dấu `/` (POSIX) — khớp ĐÚNG định dạng mà `AgentRunsRegistry.filesForScope()` trả về (registry lưu path canonical relative POSIX — xem `peer/agent-run-files.ts` `canonicalPath`), để `scopeExhausted` so khớp được.
- Xử lý cả 2 dạng scope: file thật và scope dạng line-range (`file#L1-500`) — `delegation-estimate-split.ts` `lineRangeScopes()` tạo scope `${relScope}#L${start}-${end}` ⇒ base path phải là file KHÔNG có `#L...`.
- Nếu scope là file nhưng file KHÔNG tồn tại ⇒ giữ hành vi fail-open (`[]`, không penalty).
- `delegation-next-spec.ts`: đảm bảo `scopeExhausted` đúng khi scope là 1 file đã đọc; `handleCleanZero()` khi đó trả `undefined` (KHÔNG retry) ở MỌI round (hiện `round === 1` mới neutral retry).
- ĐỪNG đổi logic của scope là THƯ MỤC (giữ nguyên hành vi hiện tại, kể cả neutral retry round 1).

AC (test bắt buộc):
1. Replay: scope = 1 file (path tới file thật trong fixture), registry đã ghi `filesCovered = [relPath]` ⇒ `nextSpecFor(spec, res, 1, { realFilesInScope: new Map([[scope, [relPath]]]) })` ⇒ `undefined` (KHÔNG retry), với `res` báo `FINDINGS: 0` + stopReason `'stop'`.
2. Replay: scope = 1 file, worker CHƯA đọc file ⇒ vẫn retry (không bỏ sót scope).
3. Replay: `computeRealFilesInScope` (export nó ra để test được nếu cần — mở rộng API trong module là chấp nhận được) với scope file ⇒ trả `[relPath]` ĐÚNG ĐỊNH DẠNG (relative POSIX, KHÔNG absolute, KHÔNG có `./`).
4. Regression: scope là THƯ MỤC ⇒ hành vi cũ giữ nguyên (neutral retry ở round 1 khi chưa exhausted).

---

## Quy tắc bắt buộc (repo SDLC-Agents-4-Enterprise)
1. KHÔNG chạy `git add` / `git commit` / `git reset` / `git checkout --` / `git stash` / `git clean`. Repo đang có ~1.414 file sửa chưa commit từ các vòng trước — TUYỆT ĐỐI không đụng file ngoài danh sách "File sở hữu".
2. KHÔNG sửa `documents/**` (trừ listfile build-evidence cho size-scan), KHÔNG tạo/sửa `.drawio`, KHÔNG dùng Mermaid.
3. Repo standard: ≤200 dòng/file, ≤20 dòng/hàm (logical SLOC). File sắp vượt ⇒ tách module mới cùng thư mục.
4. KB-first: trước khi viết code, tìm giải pháp đã có: (a) `mem_search` qua code-intel MCP — nếu MCP không khả dụng thì ghi rõ trong báo cáo và dùng grep/code search trong repo; (b) grep `extension/src/pi-workflow/peer`; (c) `code_search`. Tái sử dụng pattern có sẵn, không viết lại cơ chế đã có.
5. Test: vitest. Chạy từ thư mục `extension/`: `npx vitest run <đường-dẫn-từng-file>`. TUYỆT ĐỐI không truyền glob (vitest không expand `*` trong path). Trong test dùng `path.resolve(__dirname, ...)` thay `process.cwd()`.
6. Kiểm tra bắt buộc trước khi báo cáo (chạy và ghi output thật):
   * `npx tsc -p ./ --noEmit` trong `extension/` ⇒ 0 lỗi;
   * `npx vitest run <các file test liên quan>` ⇒ 0 failed;
   * size-scan: tạo listfile tạm (vd `documents/SA4E-445/evidence/tier1/touched-laneB.txt`, được phép — build-evidence) rồi `cd extension; node ../scripts/uat/tier1/size-scan.cjs ../documents/SA4E-445/evidence/tier1/touched-laneB.txt` ⇒ 0 vi phạm.
7. KHÔNG hạ/skip/xoá test. Test đang pin hành vi cũ MÂU THUẪN với yêu cầu mới ⇒ cập nhật theo hành vi MỚI và báo cáo rõ file + tên test + lý do + dòng cũ/mới.
8. Root cause only: sửa gốc, không workaround, không bypass.
9. Báo cáo cuối (tiếng Việt): (a) file đã sửa + thay đổi cụ thể; (b) file test mới + tên test; (c) output thật của tsc / vitest / size-scan; (d) file/test cũ bị cập nhật + lý do; (e) rủi ro hoặc gap còn lại. KHÔNG tự kết luận "đã verify xong" — SM sẽ verify độc lập và có thể bác bỏ claim.
