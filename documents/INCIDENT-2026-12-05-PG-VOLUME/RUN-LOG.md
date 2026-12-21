# Run Log — INCIDENT: Postgres volume bị xóa + restore sai (2026-12-05)

## Tóm tắt

Một AI session khác đã phá bỏ data Postgres của stack `sa4e-postgres` (đóng góp bởi
`docker compose down -v` / volume recreate — vi phạm guardrail SA4E-335) và restore
nhầm data của project khác. Toàn bộ data gốc đã được **phục hồi 100%** từ volume
ẩn danh còn sót lại.

## Timeline (UTC, từ bằng chứng Docker/Postgres)

| Thời điểm | Sự kiện | Bằng chứng |
|---|---|---|
| 2026-07-18 03:53 | Volume ẩn danh `c34b456dce9f…` (9.135 GB) được tạo — data cluster PG16 thật của SA4E sống ở đây từ đó | `docker volume inspect` CreatedAt; file PG_VERSION, postgresql.conf mtime |
| 2026-12-04 23:04:35/45 | 2 volume ẩn danh mới xuất hiện (container dựng lại không gắn volume cũ) | CreatedAt của `f7b5eb…` (0B), `16223a…` (70.78MB) |
| 2026-12-04 23:13:39 | Postgres GỐC tắt SẠCH CHỮNG lần cuối | log `sa4e-rescue-pg`: "database system was shut down at 2026-12-04 23:13:39 UTC" |
| 2026-12-04 23:13:45 | Volume mới `sa4e_postgres_data` tạo (fresh initdb) — volume gốc thành orphan | CreatedAt volume; LINKS=0 của `c34b456…` |
| sau 23:13 | "Restore" sai: DB khác (`obpm`) đổ vào; `sa4e_db` 0 bảng; mất `PegaRULES` | psql trong container prod lúc kiểm tra |
| 2026-12-05 02:00 (+07) | Task `SA4E-PG-Backup` chạy — FAIL (LastTaskResult=1), `backend/backups/` RỖNG (không có dump nào từ trước tới nay) | Get-ScheduledTaskInfo |
| 2026-12-05 ~06:20 (+07) | Phát hiện + phục hồi (xem dưới) | |

## Phát hiện then chốt

1. **Data gốc KHÔNG mất**: `PGDATA` thật nằm trong volume ẩn danh `c34b456dce9f9dfa9ba1bdeb47b5509e58f1dcedab2841346345b55b8d61f660`
   (9.135 GB) — không container nào gắn vào (LINKS=0) nên `down -v` của compose không xóa được nó.
2. Container prod đang chạy trên volume `sa4e_postgres_data` MỚI (91 MB) chứa dữ liệu restore SAI:
   `sa4e_db` = 0 bảng, có `obpm`/`obpm_e2e` schema rỗng, MẤT `PegaRULES`.
3. Backup: `backend/backups/` rỗng hoàn toàn; task scheduler fail. **Không hề có dump PG nào tồn tại** dù script + task được tạo từ 2026-11-23 (SA4E-335 follow-up).

## Phục hồi (đã thực hiện)

| # | Bước | Kết quả |
|---|---|---|
| 1 | Clone `c34b456…` → volume có tên `sa4e_rescue_20261205` (nguồn mount :ro) | ✅ 8.6 GB |
| 2 | Dự container tạm `sa4e-rescue-pg` (port 5433) trên bản clone để verify | ✅ clean shutdown 23:13:39, không cần crash recovery |
| 3 | Verify: `sa4e_db` 102 bảng / 6296 MB; `PegaRULES` 1988 MB; pending_tasks ~101.788; modules 115; mcp_tools 101 | ✅ |
| 4 | pg_dump từ bản clone → `/tmp/sa4e_db.dump` + `/tmp/PegaRULES.dump` trong `sa4e-rescue-pg` (bảo hiểm) | ✅ (docker cp về `backend/backups/`) |
| 5 | Clone volume restore-sai → `sa4e_broken_restore_backup_20261205` (88 MB) phòng đối chiếu | ✅ |
| 6 | `docker stop sa4e-postgres`; thay nội dung `sa4e_postgres_data` bằng data rescue; `docker start` | ✅ WAL redo 19 kB, DB ready |
| 7 | Verify prod: 102 bảng; pending_tasks 101.788; modules 115; mcp_tools 101; đủ 7 DB (PegaRULES, obpm owner bpm_user…) | ✅ khớp tuyệt đối |
| 8 | `npm run db:backup` (prod) sau khi vá script | ✅ `sa4e_db_2026-12-05-07-14-34.dump` (2.265 GB) + `index.db_2026-12-05-07-14-34` (SQLite) — **lần đầu tiên kể từ 2026-11-23 pipeline backup chạy OK** |
| 9 | Backend `/health` 48721 | ✅ HTTP 200 (kết nối DB OK); login probe trả 401 đúng kỳ vọng (đường đọc PG users hoạt động) |
| 10 | Dọn dẹp: xóa container tạm `sa4e-rescue-pg` (giữ nguyên toàn bộ volume) | ✅ |

## Hiện trạng sau phục hồi

- `sa4e-postgres`: chạy với data gốc tính đến 2026-12-04 23:13:39 UTC (mọi thứ trước đó giữ nguyên; mất tối đa những gì ghi trong ~9 tiếng từ 23:13 đến sáng hôm sau — với engine dev thì không có ghi nào trong lúc container chết).
- Volume giữ lại (KHÔNG xóa):
  - `c34b456…` — volume gốc nguyên trạng (bằng chứng; có thể xóa sau khi dump đã lưu trữ an toàn)
  - `sa4e_rescue_20261205` — bản clone data gốc
  - `sa4e_broken_restore_backup_20261205` — bản restore sai (đối chiếu nếu cần)
- Container tạm `sa4e-rescue-pg` (port 5433) — dừng/xóa sau khi dump hoàn tất.

## Nguyên nhân gốc & việc cần làm

1. **Vi phạm guardrail SA4E-335**: AI session khác chạy lệnh xóa volume (`down -v`/`volume rm`) trên stack prod.
   → Cần nhắc lại rule trong steering của mọi agent session (không chỉ agent này).
2. **Hệ thống backup vô dụng từ 11-23 — ROOT CAUSE ĐÃ TÌM RA (không còn nghi vấn)**:
   `backup-postgres.mjs` buffer TOÀN BỘ dump qua stdout của `spawnSync` với `maxBuffer: 512 MB`.
   Dump custom-format của `sa4e_db` hiện tại là **2.27 GB** > 512 MB → spawnSync kill child
   (`status=null`) → script báo `pg_dump failed: exit code null` → task 02:00 sáng fail
   (LastTaskResult=1) y hệt. DB lớn dần vượt 512 MB và **chưa từng có backup thành công nào**
   (thư mục `backend/backups/` rỗng từ khi script ra đời 2026-11-23).
   **FIX (root cause, đã apply)**: dump vào file trong container (`pg_dump -Fc -f /tmp/…`)
   → `docker cp` ra host → check magic PGDMP trên file đã copy → xóa file tạm trong container.
   Không còn trần buffer. Verify end-to-end bằng `npm run db:backup` sau fix (xem entry dưới).
3. **PGDATA từng sống trong volume ẩn danh**: volume ẩn danh không có tên → `docker compose down -v` không xóa được (may mắn),
   nhưng cũng dễ bị `docker volume prune` quét sạch. Sau phục hồi, data đã về đúng volume có tên `sa4e_postgres_data`.
4. MCP `code-intel` (OpenCode) báo ECONNREFUSED lúc probe đầu session: server được serve bởi Kiro extension host
   (`http://localhost:9183/mcp`, pid 41596) — lúc đó chưa listen; probe lại sau đó = HTTP 200. Đây là lỗi thứ tự khởi động
   (OpenCode probe trước khi Kiro host lên), không phải mất cấu hình.

## Artifact sau phục hồi

| Artifact | Vị trí | Dung lượng |
|---|---|---|
| Dump sa4e_db (custom format, kiểm chứng PGDMP) | `backend/backups/sa4e_db_2026-12-05-rescued.dump` | 2.27 GB |
| Dump PegaRULES (custom format) | `backend/backups/PegaRULES_2026-12-05-rescued.dump` | 1.03 GB |
| Volume data gốc nguyên trạng (bằng chứng) | Docker volume `c34b456dce9f…` (orphan) | 9.135 GB |
| Volume clone data gốc | Docker volume `sa4e_rescue_20261205` | 8.6 GB |
| Volume bản restore sai (đối chiếu) | Docker volume `sa4e_broken_restore_backup_20261205` | 88 MB |
| KB lesson learned | code-intel mem id 653350 (LESSON_LEARNED) | — |

Container tạm `sa4e-rescue-pg` (port 5433) sẽ được dọn sau khi dump chính thức từ backup script xong.
