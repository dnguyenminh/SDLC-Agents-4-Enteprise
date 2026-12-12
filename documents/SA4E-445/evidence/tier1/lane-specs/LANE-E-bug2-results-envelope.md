# LANE E — SA4E-445 Vòng 2 (P0 BUG 2 — mất TOÀN BỘ results khi 1 worker rejected)

Bạn là DEV-AGENT thực hiện MỘT vòng sửa code có đặc tả đóng đinh cho ticket SA4E-445, repo `C:\projects\kiro\SDLC-Agents-4-Enterprise` (Windows, pwsh). KHÔNG chạy pipeline SDLC, KHÔNG gọi agent khác, KHÔNG viết tài liệu thiết kế, KHÔNG đụng `documents/**` (trừ listfile build-evidence cho size-scan).

## File sở hữu (CHỈ được sửa / tạo file trong danh sách này)
- `extension/src/pi-workflow/peer/spawn-parallel.ts`
- `extension/src/pi-workflow/peer/spawn-parallel-results.ts` (chỉ nếu thật sự cần)
- `extension/src/pi-workflow/peer/delegation-spawn.ts`
- file test MỚI (tiền tố `sa4e-445-uat-part19-replay-bug2-`) đặt trong `extension/src/pi-workflow/__tests__/`
- Nếu cần tách module để giữ ≤200 dòng/file: file MỚI trong cùng thư mục, tên `*-<concern>.ts`

⛔ TUYỆT ĐỐI KHÔNG sửa `peer/classify*` hay bất kỳ file nào ngoài danh sách (Lane A sở hữu `peer/citation/**`, `peer/worker-*`; Lane B sở hữu `peer/delegation-estimate-*`, `delegation-scopes-split`, `delegation-budgeted-rounds`, `delegation-next-spec`; Lane D sở hữu `session-host/**`).

---

## ROOT CAUSE (SM đã verify độc lập trên code thật — KHÔNG phải giả thuyết)

Có 3 tầng lồng nhau:

1. `extension/src/pi-workflow/peer/spawn-parallel.ts`:
   - `ParallelSpawnParams.joinStrategy?: 'allSettled' | 'all'` được PARSE (L37) nhưng **KHÔNG BAO GIỜ ĐƯỢC DÙNG**.
   - `runBlockingSpawn()` L134 **luôn** gọi `joinAllResult(results)` (chiến lược `'all'`) ⇒ khi ≥1 worker bị `rejected`, hàm trả về `textResult({ error: { code:'PEER_003', message, details: { results } } })`.

2. `extension/src/pi-workflow/peer/tool-results.ts` L7–9:
   `textResult(result)` trả `{ content: [{type:'text', text: JSON.stringify(result)}], details: result }`
   ⇒ envelope thực tế là `{ content, details: { error: { code, message, details: { results } } } }`
   ⇒ **`raw.details.results` KHÔNG tồn tại**; results nằm ở `raw.details.error.details.results`.

3. `extension/src/pi-workflow/peer/delegation-spawn.ts` L95–103:
   ```ts
   const raw = (await executeSpawnParallel(...)) as { details?: { results?: ParallelWorkerResult[]; workers?: unknown[] } };
   return raw?.details?.results ?? [];
   ```
   ⇒ luôn trả `[]` ⇒ `spawnRound` mất TOÀN BỘ kết quả ⇒ `classifyWorkerResult(undefined)` = `'dead'` (`delegation-next-spec.ts` L25) ⇒ **8/8 scope bị gắn "DEAD (attempt 1): no result"** dù 7/8 worker thực tế `stop=stop`.
   - Trong khi `buildSpawnParams()` L73 của chính file này yêu cầu `joinStrategy: 'allSettled'` ⇒ Ý ĐỊNH của delegation là **giữ kết quả của các worker sống**, nhưng code không tôn trọng.

## YÊU CẦU (root cause, 2 phần)

(a) `spawn-parallel.ts` — TÔN TRỌNG `joinStrategy`:
   - Truyền `joinStrategy` xuống `runBlockingSpawn` (mặc định `'allSettled'`).
   - CHỈ gọi `joinAllResult(results)` khi `joinStrategy === 'all'`.
   - Với `'allSettled'` ⇒ trả `textResult({ summary: summarize(results), results })` (đúng shape hiện tại khi không có worker rejected).
   - Khi KHÔNG có worker nào rejected ⇒ hành vi phải giữ nguyên 100% (vẫn `{ summary, results }`, không envelope lỗi).
   - `joinAllResult` giữ nguyên hợp đồng (nó là chiến lược `'all'` hợp lệ).

(b) `delegation-spawn.ts` — ĐỌC RESULTS PHÒNG THỦ:
   - `spawnRound` phải lấy results từ MỌI vị trí hợp lệ, theo thứ tự ưu tiên:
     `raw?.details?.results ?? raw?.details?.error?.details?.results ?? []`
   - ⇒ MỘT envelope lỗi (từ bất kỳ đường nào) KHÔNG được làm mất toàn bộ results.
   - Kiểu TS phải được cập nhật cho đúng (hiện cast đang sai).

## AC (test bắt buộc — viết file test MỚI, KHÔNG sửa test cũ trừ khi thật sự mâu thuẫn)
1. `executeSpawnParallel` với `joinStrategy: 'allSettled'`, 1 worker `rejected` + 2 `fulfilled` ⇒ kết quả **KHÔNG phải** envelope lỗi; `details.results` có ĐÚNG 3 phần tử; phần tử rejected có `status === 'rejected'` và `error` khác rỗng; `details.summary` có chứa số thành công.
2. `executeSpawnParallel` với `joinStrategy: 'all'`, 1 worker `rejected` ⇒ envelope lỗi `PEER_003` như cũ, và `details.error.details.results` có 3 phần tử.
3. `spawnRound` (đường delegation) với `executeSpawnParallel` bị mock trả envelope lỗi `PEER_003` có `details.error.details.results` ⇒ `spawnRound` trả về ĐÚNG mảng results (KHÔNG rỗng) ⇒ `classifyWorkerResult` cho worker `fulfilled` phải là `'ok'`, KHÔNG phải `'dead'`.
4. `spawnRound` với envelope bình thường `{ details: { results: [...] } }` ⇒ trả nguyên vẹn mảng results (không đổi shape).
5. Regression: mọi worker `fulfilled` ⇒ `details.results` có đủ và `details.summary` giữ dạng cũ (`Parallel execution completed: N/N workers succeeded ...`).
6. Regression: `joinStrategy` KHÔNG được truyền (undefined) ⇒ mặc định `'allSettled'` (không lỗi, không mất results).

## Quy tắc bắt buộc (repo SDLC-Agents-4-Enterprise)
1. KHÔNG chạy `git add` / `git commit` / `git reset` / `git checkout --` / `git stash` / `git clean`. Repo đang có ~1.414 file sửa chưa commit — TUYỆT ĐỐI không đụng file ngoài danh sách "File sở hữu".
2. KHÔNG sửa `documents/**` (trừ listfile build-evidence cho size-scan), KHÔNG tạo/sửa `.drawio`, KHÔNG dùng Mermaid.
3. Repo standard: ≤200 dòng/file, ≤20 dòng/hàm (logical SLOC). File sắp vượt ⇒ tách module mới cùng thư mục.
4. KB-first: (a) `mem_search` qua code-intel MCP — nếu MCP không khả dụng thì ghi rõ trong báo cáo rồi dùng grep/code search trong repo; (b) grep `extension/src/pi-workflow/peer`; (c) `code_search`. Tái sử dụng pattern có sẵn, không viết lại cơ chế đã có.
5. Test: vitest. Chạy từ thư mục `extension/`: `npx vitest run <đường-dẫn-từng-file>`. TUYỆT ĐỐI không truyền glob. Trong test dùng `path.resolve(__dirname, ...)` thay `process.cwd()`.
6. Kiểm tra bắt buộc trước khi báo cáo (chạy và ghi output thật):
   * `npx tsc -p ./ --noEmit` trong `extension/` ⇒ 0 lỗi;
   * `npx vitest run <các file test liên quan>` ⇒ 0 failed;
   * size-scan: listfile `documents/SA4E-445/evidence/tier1/touched-laneE.txt` rồi `cd extension; node ../scripts/uat/tier1/size-scan.cjs ../documents/SA4E-445/evidence/tier1/touched-laneE.txt` ⇒ 0 vi phạm.
7. KHÔNG hạ/skip/xoá test. Test đang pin hành vi cũ MÂU THUẪN với yêu cầu mới ⇒ cập nhật theo hành vi MỚI và báo cáo rõ file + tên test + lý do + dòng cũ/mới.
8. Root cause only: sửa gốc, không workaround, không bypass. KHÔNG sửa `classifyWorkerResult` để "chịu" mất results — phải sửa đúng chỗ đọc sai envelope.
9. Báo cáo cuối (tiếng Việt): (a) file đã sửa + thay đổi cụ thể; (b) file test mới + tên test; (c) output thật của tsc / vitest / size-scan; (d) file/test cũ bị cập nhật + lý do; (e) rủi ro hoặc gap còn lại. KHÔNG tự kết luận "đã verify xong" — SM sẽ verify độc lập và có thể bác bỏ claim.
