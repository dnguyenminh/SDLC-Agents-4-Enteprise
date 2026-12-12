# Coordinator Tool Gate — chặn cứng coordinator tự đọc / poll (Design for review)

> Trạng thái: **DRAFT — chờ review**. Chưa implement.
> Bối cảnh: sm-agent (coordinator) **poll `peer_status` ×5** (→ circuit-breaker trip) và
> **tự đọc `config/index.ts`** (vi phạm directive) → không hội tụ → WORKER_TIMEOUT ×3.
> Directive hiện tại **chỉ là prompt** — không có cơ chế cứng.

---

## 1. Kiểm kê enforcement HIỆN TẠI (cái gì đã có, cái gì thiếu)

| Cơ chế | Bảo vệ gì | Đủ không? |
|---|---|---|
| Directive (`findings-directive.ts`) | "đừng tự đọc / đừng poll" | ❌ chỉ là prompt — model phớt lờ (đã thấy) |
| Anti-loop guard (`repetitive-tool-call-guard`) | Trip sau 3 lần lặp cùng call | ⚠️ **quá muộn + phá hoại**: trip = hủy turn (mất toàn bộ) thay vì steer |
| Tool approval gate (`createToolApprovalGateHandler`, mode-aware) | Chặn tool **nguy hiểm** (bash/write/edit) theo mode | ❌ không aware "coordinator không được explore"; `read`/`grep` không qua gate |
| AwaitingChildren (mới) | Turn kết thúc sau khi spawn → hết cửa sổ poll SAU spawn | ⚠️ chỉ che **một phần**: trong turn (trước/khi spawn, continuation) model vẫn đọc/poll được |

**Root cause của poll**: model **không có primitive "chờ"** — cách duy nhất biết task async xong là
poll `peer_status`. Và khi idle, hành vi mặc định của model là **đọc file**.

---

## 2. Các phương án (phân tích ưu/nhược)

### A. Loadout strip — bỏ tool khỏi loadout của coordinator
- Cách: tại session creation, với role coordinator (hoặc khi có pending children), **không đăng ký**
  `read`/`read_code_block`/`grep`/`find`/`ls`/`code_search`/`peer_status`/`peer_list`.
- ✅ Tuyệt đối (tool không tồn tại → model không gọi được).
- ❌ **Tĩnh** (quyết định lúc tạo session, trong khi "đang phối hợp" là trạng thái động);
  coordinator mất luôn khả năng đọc hợp lệ sau khi con xong; loadout tính trước không theo state.
- Đánh giá: dùng **phụ trợ** (cho coordinator role thuần túy), không đủ làm cơ chế chính.

### B. **Gate + steer** (chặn tại tool-call, trả lý do corrective) — **KHUYẾN NGHỊ**
- Cách: một **coordinator gate** đứng TRƯỚC tool execution: khi `hasPendingChildren(tabId)` và
  tool ∈ {read, read_code_block, grep, find, ls, code_search, peer_status, peer_list} →
  **REJECT** với lý do có cấu trúc (steer message), KHÔNG hủy turn.
- ✅ **Động theo state** (chỉ chặn khi đang phối hợp); model nhận **feedback** (biết phải làm gì);
  tái dùng hạ tầng gate sẵn có (approval-gate); không phá turn; nhấc gate khi con settle.
- ❌ Model có thể retry (nhưng denial rẻ; kèm steer → model nhỏ cũng hiểu).
- Đánh giá: **cơ chế chính**.

### C. Primitive "chờ" — `peer_wait(taskId)` blocking
- Cách: tool mới block server-side trên `tasks.awaitTerminal(taskId, NO_TIMEOUT)` → model gọi
  **1 lần** thay vì poll N lần; kết quả trả về trong chính call.
- ✅ **Đánh trúng gốc rễ poll** (không còn nhu cầu poll).
- ❌ Tool mới; turn bị block lâu → va chạm watchdog 20' (peer_wait phải loại khỏi watchdog
  hoặc bounded); tăng diện tích API.
- Đánh giá: **phase 2** (sau khi gate B đứng vững) — hoặc thay bằng tin rằng continuation
  tự đến (awaitingChildren đã làm điều này → có thể KHÔNG cần C).

### D. Per-tool budget (đếm theo turn)
- Cách: guard đếm `peer_status ≤ 2/turn`, `read ≤ N/turn` cho coordinator; vượt → deny + steer.
- ✅ Đơn giản, bounded.
- ❌ Ngưỡng tùy tiện; thêm 1 guard nữa; kém "giải thích" hơn B.
- Đánh giá: dự phòng nếu B có.

### Kết hợp khuyến nghị: **B (bắt buộc) + loại trừ nhu cầu poll bằng awaitingChildren (đã có)**.
C (peer_wait) chỉ cân nhắc nếu sau gate B model vẫn "kẹt" vì không biết làm gì khi chờ.

---

## 3. Thiết kế chi tiết Gate B

### 3.1 Trạng thái kích hoạt
- Gate **BẬT** khi: `hasPendingChildren(tabId, tasks)` === true (đang AWAITING_CHILDREN).
- Gate **TẮT** khi: children settle (continuation hoàn tất) hoặc `clearChildren(tabId)`.
- Nguồn state: `worker-children.ts` (đã có từ AwaitingChildren design).

### 3.2 Allowlist khi AWAITING (`COORDINATOR_ALLOW_TOOLS`)
```
worker_findings_recall, mem_search, peer_send,
peer_spawn_tab, peer_spawn_parallel
```
- Khi gate đóng, SDK active set = **đúng 5 tool này**; mọi tool khác bị **undeclare** khỏi model.
- **Vì sao allowlist thay vì blocklist**: blocklist luôn thiếu —
  - MCP bridge cụ thể: `jira_*`, `mem_ingest`, `drawio_*`, `export_*`, `playwright_*`, `db_*`…
  - Escape hatch động: `find_tools` + `execute_dynamic_tool` (gọi được MỌI MCP tool)
  - Pi extension bên thứ 3 (tên không biết trước)
  - Tool thêm trong tương lai
- `mem_search` được phép (recall path). `peer_send` (báo cáo) + `peer_spawn_*` (delegation thêm)
  được phép. `peer_status`/`peer_list`/`peer_wait`/`peer_close_tab` bị loại (poll/không cần).
- `write`/`edit` bị loại trong lúc chờ — đây chính là đường ghi **báo cáo sớm** (UAT idx 28).
  Lượt continuation chạy sau khi gate MỞ nên báo cáo cuối vẫn ghi bình thường.
- `bash`/`powershell`/`sandbox_exec` bị loại — cùng lỗ hổng với `read` (shell đọc được mọi file).

### 3.3 Thông báo deny (steer — có cấu trúc, an toàn SEC)
```
COORDINATOR-GATE: You have N subagent task(s) still running. Their consolidated
summary will be delivered to you automatically — do NOT poll or explore.
Allowed now: worker_findings_recall (stored findings), peer_spawn_* (delegate more),
or simply END YOUR TURN and wait for the continuation.
```
- Không chứa path/secret (SEC-04). Turn **không** bị hủy (khác anti-loop guard).

### 3.4 Điểm cắm (implementation point — ĐÃ CHỐT KHI CODE)
- **Engine tools (read/grep/find/ls/code_search/get_curated_context/get_workspace_info/
  read_code_block/read_method)**: KHÔNG có per-call seam (SDK built-ins, `tools` chỉ là allowlist
  tên). Cắm tại **SDK active-tool set** — `AgentSession.setActiveToolsByName(names)` thay thế
  tập active và có hiệu lực ở **request kế tiếp**:
  - `create-host.ts` → `setCoordinatorGate(closed)`:
    - đóng: `allowlist.filter(n => ALLOW_SET.has(n))`
    - mở: `allowlist` gốc (loadout không bị mutate)
  - Module thuần: `session-host/coordinator-tool-gate.ts` (testable, best-effort).
  - Registry: `session-host/registry.ts#setSessionHostToolGate(workspaceRoot, tabId, closed)`.
- **Ai bật/tắt**: `worker-children.ts` — `registerChildren` → đóng; `clearChildren` /
  `resetChildren` → mở. `runtime.ts` cài applier một lần (`coordinator-gate-wiring.ts`), tra
  `workspaceRoot` từ peer registry entry của tab. Cơ chế này phủ **cả peer worker VÀ main-chat
  coordinator** (cả hai đều sở hữu session host theo tab) — không cần sửa approval handler.
- **Peer tools (peer_status/peer_list)**: gate per-call trong `peer/tools.ts`
  (`COORDINATOR_DENY_TOOLS` + `COORDINATOR_STEER_MESSAGE`, dùng chung constant) → trả envelope
  `COORDINATOR_GATE` với steer; turn sống.
- **Continuation**: `finalizeAsyncWorkers` `await setSessionHostToolGate(..., false)` TRƯỚC
  `enqueueContinuation` — đảm bảo lượt tổng hợp cuối thấy lại đầy đủ tool (read/grep).
- Vì sao không cắm ở `createToolApprovalGateHandler`: `ToolApprovalGateHandler.requestApproval`
  không có `tabId`, và engine read-only tools được auto-approve TRƯỚC khi tới gate → không thể
  chặn đúng. Active-tool set là seam thật, áp dụng trước cả approval.
- State truy cập: `hasPendingChildren(tabId, tasks)` — module-level, dùng chung cho cả 2 lớp gate.

### 3.5 Bypass hợp lệ (không chặn oan)
- Tool nằm ngoài DENY_SET → qua bình thường.
- Gate tự nhấc khi `clearChildren` (children settle) → coordinator đọc lại được nếu cần.

---

## 4. Edge cases
| # | Trường hợp | Xử lý |
|---|---|---|
| 4.1 | Coordinator cần đọc 1 file để viết báo cáo cuối | Chỉ đọc SAU khi children settle (gate tắt). Trước đó: ghi report từ recall. |
| 4.2 | Model retry deny liên tục | Denial rẻ; anti-loop guard vẫn là lưới cuối (không đổi). |
| 4.3 | `peer_status` hợp lệ (check 1 lần rồi thôi) | Gate chặn hoàn toàn khi AWAITING — vì continuation tự đến; poll là thừa. |
| 4.4 | W đang AWAITING nhưng user yêu cầu trực tiếp (user-turn) | User-turn không qua peer gate → không bị chặn (đúng — user là chủ). |
| 4.5 | Gate state lệch (children đã chết nhưng map chưa clear) | `hasPendingChildren` đọc task state thật (queued/running) → task chết tự rơi khỏi pending. |

---

## 5. Test plan
| Test | Nội dung |
|---|---|
| `coordinator-gate.test.ts` | AWAITING + read/grep/peer_status → REJECTED với steer message; worker_findings_recall → cho qua; children settle → gate tắt (read OK). |
| `gate-state.test.ts` | hasPendingChildren theo task state thật (queued/running vs terminal). |
| integration | coordinator AWAITING poll peer_status → denied (steer) → không circuit-breaker, turn sống, continuation vẫn đến. |

---

## 6. Câu hỏi chốt (review)
1. DENY_SET có đủ/không thừa? (đặc biệt: `mem_search` — cho phép? đề xuất: cho phép — nó là recall path.)
2. Steer message có cần i18n/NG hiển thị cho user không, hay chỉ cho model? (đề xuất: chỉ model.)
3. Có làm luôn **C (peer_wait)** cùng lúc không, hay để phase 2? (đề xuất: phase 2 — awaitingChildren đã bỏ nhu cầu poll.)
4. Gate cho **main-chat coordinator** (không qua peer path) có làm trong đợt này không? (đề xuất: có — cùng logic, cắm ở `createToolApprovalGateHandler`.)

---

## 7. Tóm tắt 1 câu
Chặn cứng = **gate theo state** (`hasPendingChildren`) từ chối các tool explore/poll với steer message
(turn sống, không phá hoại), tái dùng hạ tầng approval-gate; awaitingChildren đã bỏ nhu cầu poll —
gate chỉ việc "rào" lại để model nhỏ không tự hại.