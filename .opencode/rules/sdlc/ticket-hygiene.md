# Ticket Hygiene — KHÔNG NHÂN TICKET (binding)

> Nguồn: chỉ thị của user ngày 2026-12-11 — *"Tại sao càng làm càng tạo ra nhiều ticket vậy? … Không thể như thế này được"*.
> Áp dụng cho **mọi agent** trong pipeline (SM, BA, TA, SA, QA, DEV, DevOps, UI, Security).

## 1. Quy tắc cốt lõi

⛔ **KHÔNG tạo ticket Jira MỚI nếu chưa được user duyệt trước.**

Mỗi lần mở thêm 1 ticket là 1 lần **tăng tải quản lý** cho user và làm loãng lịch sử release-gate.
Vì vậy, **phát hiện thêm việc/lỗi KHÔNG đồng nghĩa với quyền mở ticket**.

### Được làm (mặc định)

Việc/lỗi phát hiện giữa ticket ⇒ ghi vào **backlog nội bộ của ticket đang chạy**:

| Nơi lưu | Cách ghi |
|---|---|
| `documents/{TICKET}/STATUS.json` | khối `openItems[]` = `{ id, desc, owner, status, trigger }` |
| `documents/{TICKET}/RUN-LOG.md` | 1 dòng ghi nhận + mục "Việc còn lại" |
| KB | `mem_ingest` (lưu ý: `mem_ingest` có thể cấp **id trùng** ⇒ phải merge + read-back) |
| Jira | 1 dòng trong comment cuối của ticket ("Việc còn lại có owner") — **không** mở ticket |

### Được mở ticket mới **CHỈ** khi

1. **User yêu cầu** (một lệnh rõ ràng), **HOẶC**
2. Việc đó **chặn release** (đỏ cổng I1/I2/I3, HV, ΔH, G4…) **VÀ** agent đã **nêu rõ lý do + xin user duyệt** trước khi tạo.

Nếu không rõ → **hỏi user** (1 câu), đừng tự tạo.

## 2. Khi đã lỡ tạo ticket không được duyệt

1. **KHÔNG** để nó nằm mở ⇒ đóng: `jira_transition_by_name(transition_name: "Done")` + `jira_update_issue(fields: { resolution: { id: "10035" } })` ⇒ resolution **`Declined`** ("This work item was not approved").
   *Lưu ý kỹ thuật:* transition `Done` **không** nhận field `resolution` (HTTP 400) ⇒ phải **transition trước, set resolution sau**; `comment` truyền kèm transition cũng **không** được ghi ⇒ phải `jira_add_comment` riêng.
2. **KHÔNG** xoá ticket (mất audit trail) ⇒ đóng + giữ nội dung trong backlog nội bộ + 1 comment giải thích.
3. **Nói rõ với user** trong báo cáo: đã đóng ticket nào, vì sao, nội dung nằm ở đâu, có reopen được không.

## 3. Ánh xạ backlog nội bộ (ví dụ đã áp dụng 2026-12-11)

| Mã | Nội dung | Owner | Trạng thái |
|---|---|---|---|
| OI-2 | verdict tag không ngoặc / title-case | backlog nội bộ SA4E-451 | backlog (SA4E-452 đã đóng `Declined`) |
| OI-3 | citation lệch +3 dòng | backlog nội bộ SA4E-451 | backlog (SA4E-452 đã đóng `Declined`) |
| S-4 | coordinator sinh heading `[CONFIRMED]` rỗng | backlog nội bộ SA4E-451 | backlog (SA4E-452 đã đóng `Declined`) |
| F-7 | pass cũ cáo buộc oan prose / table-header | backlog nội bộ SA4E-451 | backlog (SA4E-452 đã đóng `Declined`) |
| KB-ID-COLLISION | `mem_ingest` cấp id trùng ⇒ ghi đè entry | backlog nội bộ SA4E-451 | backlog (SA4E-453 đã đóng `Declined`) |
| OI-4 | live E2E xác nhận `I2=0` trên shape thật | devops-agent + qa-agent | deferred *sau khi merge* |

## 4. Kiểm tra trước khi kết thúc ticket

- [ ] Không có ticket Jira nào mới do phiên này tạo mà chưa được user duyệt.
- [ ] Mọi việc tồn đọng đã có `id` trong `openItems` của ticket đang chạy (không trôi trong comment).
- [ ] Số ticket **mới** trong RUN-LOG = 0 (trừ khi có lý do chặn release + đã xin duyệt).
- [ ] Comment Jira cuối nêu rõ: việc còn lại + nơi lưu + ai làm.
