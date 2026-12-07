# LANE D — SA4E-445 Vòng 2 (P0 Mục 4b — Host Guard deterministic chống BỎ SÓT finding `verified:true`)

Bạn là DEV-AGENT thực hiện MỘT vòng sửa code có đặc tả đóng đinh cho ticket SA4E-445, repo `C:\projects\kiro\SDLC-Agents-4-Enterprise` (Windows, pwsh). KHÔNG chạy pipeline SDLC, KHÔNG gọi agent khác, KHÔNG viết tài liệu thiết kế, KHÔNG đụng `documents/**` (trừ listfile build-evidence cho size-scan).

## File sở hữu (CHỈ được sửa / tạo file trong danh sách này)
- MỚI: `extension/src/pi-workflow/session-host/coordinator-verified-appendix.ts`
- `extension/src/pi-workflow/session-host/turn-visible-prompt.ts`   (76 dòng hiện tại)
- `extension/src/pi-workflow/session-host/turn-executor-run.ts`    (197 dòng hiện tại — chỉ được thêm ≤3 dòng)
- MỚI: file test trong `extension/src/pi-workflow/__tests__/` (tiền tố `sa4e-445-uat-part19-replay-verified-appendix-`)
- `extension/src/pi-workflow/session-host/delivered-report-store.ts` — CHỈ ĐỌC, KHÔNG sửa (contract đã chốt)

⛔ TUYỆT ĐỐI KHÔNG sửa: `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turns.ts` (594 dòng — vượt size gate), `scripts/scorecard/**` (Lane C3 sở hữu), `peer/delegation-summary.ts` + `peer/findings-directive.ts` (Lane A sở hữu).

---

## ROOT CAUSE (SM đã verify độc lập trên code thật + transcript phiên `6b8fcb54`)

- Coordinator BỎ SÓT hoàn toàn `#653237` (`d51f19f9`, `backend/src/modules/pega/semantic/analyzer-declare.ts:24-27`, `verified: true`, `declaredCount: 1`) — không đưa vào báo cáo cuối ⇒ `userMetScopes = 0/4` ⇒ G3 chỉ 25%.
- Chỉ dựa vào prompt 16K (Lane A mục 4a) KHÔNG đủ ⇒ cần HOST GUARD deterministic (append phụ lục) như yêu cầu Mục 4b.

## SEAM (SM đã verify — dùng đúng, đừng đoán)

1. `extension/src/pi-workflow/session-host/turn-visible-prompt.ts` → `visibleTextOf(collector, workspaceRoot, tabId, turnOrigin)` (L35–55) là nơi sản xuất TEXT NGƯỜI DÙNG THẤY cho mỗi turn. Peer turn thoát sớm ở L41–43 (`turnOrigin === 'peer'`).
2. `extension/src/pi-workflow/session-host/turn-executor-run.ts` → `runSingleTurn` (L71–94): `const finalStepText = pickFinalStep(collector, ctx.workspaceRoot);` (L80) và `text: await visibleTextOf(collector, ctx.workspaceRoot, ctx.evidenceSessionId, turnOriginTag)` (L84).
3. `extension/src/pi-workflow/pi-workflow-adapter/adapter-session-turns.ts` L505: UI hiển thị `res.finalStepText` nếu có, ngược lại `res.text`.
4. Bộ đo: `scripts/scorecard/cli.mjs` L49 ⇒ `reportText = deliveredReport.used ? deliveredReport.report : (coord.lastText ?? '')`.
   Contract artifact (đã chốt, KHÔNG đổi): `.pi/sessions/<tabId>/delivered-report.json` = `{ "deliveredAt": "<ISO-8601 UTC>", "source": "<label>", "report": "<text đã deliver>" }`; freshness = `deliveredAt >= timestamp assistant cuối` của transcript coordinator.
5. HIỆN TRẠNG artifact CHỈ được ghi ở đường FALLBACK (`turn-visible-prompt.ts` L50, `coordinator-fallback-recovery.ts` L77, `stream-loop-recovery.ts` L92) ⇒ ở đường NORMAL (coordinator có text thật) KHÔNG có artifact ⇒ bộ đo rơi về transcript ⇒ không thấy phụ lục host.

## YÊU CẦU

### 1. Module MỚI `session-host/coordinator-verified-appendix.ts`
- `export const HOST_APPENDED_VERIFIED_HEADING = '[HOST-APPENDED VERIFIED FINDINGS]';`
- `export function appendMissingVerifiedFindings(reportText: string, workspaceRoot: string, sessionId: string): string`
  - Đọc index bằng helper CÓ SẴN `readWorkerFindingsIndex(sessionId, workspaceRoot)` (`session-host/worker-findings-index.ts` L25) — KHÔNG viết lại.
  - Lọc entry thỏa CẢ 3: `entry.verified === true` AND `(entry.declaredCount ?? 0) > 0` AND `entry.kbId !== null`.
  - Với mỗi entry, xác định "tên file chính":
    * ưu tiên: dòng khớp `file.ext:line` trong body của entry — body đọc bằng helper CÓ SẬN `readLocalBody(entry)` (`session-host/fallback-coordinator-findings.ts` L30, signature `readLocalBody(entry: { localPath?: string }): string | undefined`) — KHÔNG viết lại helper đọc file;
    * fallback: basename từ `entry.scope` khi scope là một file.
  - ĐÃ CÓ trong report ⇒ bỏ qua entry đó: report chứa `#${kbId}` HOẶC chứa basename file chính (so khớp KHÔNG phân biệt hoa thường).
  - THIẾU ⇒ dựng 1 dòng: `- [#<kbId>] <scope> — <excerpt>`; `excerpt` = dòng có `file:line` trong body (fallback: dòng text đầu tiên khác rỗng), cắt ≤ 300 ký tự, bỏ newline.
  - Có ≥1 entry thiếu ⇒ trả `reportText + '\n\n' + HOST_APPENDED_VERIFIED_HEADING + '\n' + lines.join('\n')`; không có entry nào thiếu ⇒ trả `reportText` **KHÔNG ĐỔI**.
  - Fail-open: lỗi đọc index / file ⇒ trả `reportText` gốc, KHÔNG throw.
  - KHÔNG bịa: chỉ dùng nội dung thật của entry (kbId + scope + excerpt từ body).

### 2. Wire guard + persist ở `session-host/turn-visible-prompt.ts`
- Trong `visibleTextOf`, sau khi xác định được text cuối (kể cả nhánh fallback) và khi `turnOrigin !== 'peer'`:
  - áp `appendMissingVerifiedFindings(text, workspaceRoot, tabId)`;
  - nếu session CÓ worker findings (index có entry) ⇒ `persistDeliveredReport(workspaceRoot, tabId, guardedText, 'coordinator-report')` — nhánh NORMAL cũng phải có artifact. `source` dùng label `'coordinator-report'` (tự do); KHÔNG đổi shape/tên file của `delivered-report-store.ts`.
  - nếu KHÔNG có index ⇒ trả text gốc, KHÔNG persist, KHÔNG tạo file.
  - fail-open toàn bộ: lỗi bất kỳ ⇒ trả text gốc, KHÔNG throw.
- KHÔNG được áp guard lên peer turn (worker report không được gắn phụ lục của coordinator).
- LƯU Ý: `visibleTextOf` được gọi MỘT LẦN cho mỗi turn ⇒ artifact được ghi lại mỗi turn; lượt CUỐI của coordinator là lượt báo cáo ⇒ artifact cuối là báo cáo. Đây là hành vi mong muốn (freshness contract phụ thuộc nó).

### 3. Áp guard cho `finalStepText` (text UI hiển thị) — `session-host/turn-executor-run.ts`
- `finalStepText` phải mang CÙNG phụ lục ⇒ dùng cùng helper `appendMissingVerifiedFindings`.
- File này đang 197 dòng ⇒ chỉ được thêm TỐI ĐA 3 dòng và file vẫn phải ≤200 dòng, mọi hàm ≤20 dòng logical SLOC. NẾU KHÔNG VỪA ⇒ BỎ phần này và báo cáo rõ gap (UI có thể hiện text chưa có phụ lục; artifact vẫn đúng ⇒ bộ đo vẫn đúng). TUYỆT ĐỐI KHÔNG vượt 200 dòng.

## AC (test bắt buộc — file test MỚI)

Dùng workspace giả: `fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-appendix-'))`, tự tạo `.pi/sessions/<tab>/worker-findings-index.json` (JSON đúng schema `WorkerFindingsIndexFileSchema`: mỗi entry cần `kbId`, `role`, `scope`, `round`, `verifier`, `chars`, `createdAt`; thêm `verified`, `declaredCount`, `localPath`) + file local chứa `analyzer-declare.ts:24-27`.

1. Index có 1 entry `verified:true, declaredCount:1, kbId:653237, scope:'…analyzer-declare.ts', localPath:<file có 'analyzer-declare.ts:24-27'>`; report KHÔNG nhắc `#653237` ⇒ output PHẢI chứa `[HOST-APPENDED VERIFIED FINDINGS]` + `#653237` + `analyzer-declare.ts:24-27`.
2. Report ĐÃ chứa `#653237` ⇒ output === input (KHÔNG thêm heading).
3. Report chứa basename `analyzer-declare.ts` (không có `#id`) ⇒ coi là ĐÃ CÓ ⇒ KHÔNG thêm.
4. Entry `verified:false` ⇒ KHÔNG thêm. Entry `declaredCount:0` ⇒ KHÔNG thêm.
5. Index rỗng / index hỏng (JSON sai) ⇒ output === input, KHÔNG throw.
6. IDEMPOTENT: gọi 2 lần liên tiếp ⇒ kết quả lần 2 === kết quả lần 1 (không nhân bản phụ lục).
7. `visibleTextOf(..., turnOrigin='peer')` ⇒ KHÔNG áp guard, KHÔNG persist (không tạo `delivered-report.json`).
8. `visibleTextOf` (coordinator) khi index có entry ⇒ tạo `.pi/sessions/<tab>/delivered-report.json` với `report` CHỨA phụ lục, `deliveredAt` là ISO-8601 hợp lệ, `source === 'coordinator-report'`.
9. Regression: `visibleTextOf` (coordinator) KHÔNG có index ⇒ KHÔNG tạo file artifact, text trả về không đổi.
10. Regression: test hiện có của Lane B về `visibleTextOf` / `delivered-report` vẫn XANH — đọc `extension/src/pi-workflow/__tests__/sa4e-445-uat-followup-selfrecall-store.test.ts` và `sa4e-445-uat-followup-selfrecall-failopen.test.ts` TRƯỚC khi sửa; nếu một assertion mâu thuẫn với hành vi mới thì cập nhật + báo cáo rõ (file + tên test + vì sao đổi + dòng cũ/mới).

## Quy tắc bắt buộc (repo SDLC-Agents-4-Enterprise)
1. KHÔNG chạy `git add` / `git commit` / `git reset` / `git checkout --` / `git stash` / `git clean`. Repo đang có ~1.414 file sửa chưa commit — TUYỆT ĐỐI không đụng file ngoài danh sách "File sở hữu".
2. KHÔNG sửa `documents/**` (trừ listfile build-evidence cho size-scan), KHÔNG tạo/sửa `.drawio`, KHÔNG dùng Mermaid.
3. Repo standard: ≤200 dòng/file, ≤20 dòng/hàm (logical SLOC) — áp cho MỌI file bạn sở hữu, kể cả file mới.
4. KB-first: (a) `mem_search` qua code-intel MCP — nếu MCP không khả dụng thì ghi rõ trong báo cáo rồi dùng grep/code search; (b) grep `extension/src/pi-workflow/session-host`; (c) `code_search`. Tái sử dụng pattern có sẵn (`readLocalBody`, `readWorkerFindingsIndex`, `persistDeliveredReport`) — KHÔNG viết lại.
5. Test: vitest, chạy từ `extension/`: `npx vitest run <đường-dẫn-từng-file>`. TUYỆT ĐỐI không truyền glob. Trong test dùng `path.resolve(__dirname, ...)` thay `process.cwd()`.
6. Kiểm tra bắt buộc trước khi báo cáo (ghi output thật):
   * `npx tsc -p ./ --noEmit` trong `extension/` ⇒ 0 lỗi;
   * `npx vitest run <file test mới> <file test liên quan>` ⇒ 0 failed;
   * size-scan: listfile `documents/SA4E-445/evidence/tier1/touched-laneD.txt` rồi `cd extension; node ../scripts/uat/tier1/size-scan.cjs ../documents/SA4E-445/evidence/tier1/touched-laneD.txt` ⇒ 0 vi phạm (file `turn-executor-run.ts` 197 dòng phải vẫn ≤200).
7. KHÔNG hạ/skip/xoá test. Root cause only, không workaround, không bypass.
8. Báo cáo cuối (tiếng Việt): (a) file đã sửa + thay đổi cụ thể; (b) file test mới + tên test; (c) output thật của tsc / vitest / size-scan; (d) file/test cũ bị cập nhật + lý do; (e) gap còn lại (đặc biệt phần `finalStepText` nếu bỏ). KHÔNG tự kết luận "đã verify xong" — SM verify độc lập.
