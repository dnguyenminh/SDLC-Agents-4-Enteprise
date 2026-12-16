# UAT Database Provisioning — `sa4e_db_uat` (trong prod Postgres)

**Ngày:** 2026-12-16 ~11:05–11:30 · **Người thực hiện:** SM (Scrum Master) · **Loại:** hạ tầng UAT (không phải code)

---

## 1. Quyết định

> **User (2026-12-16 ~11:10):** *"Đừng dùng SQL like để làm UAT, hãy tạo 1 database trong prod postgres để làm UAT, như vậy tốt hơn"*

**Lý do:** hướng cũ (docker test stack `sa4e-test`) không khả thi vì:
- `backend/docker-compose.test.yml` dùng image `postgres:15-alpine` ⇒ **không có pgvector** ⇒ không tạo được index HNSW/ivfflat.
- `npm run db:test:up` **hỏng** (thiếu 6 env var compose) ⇒ test stack không dựng được.
- Compose trong repo **lệch** prod thật ⇒ môi trường test **không giống prod** ⇒ **parity sai** (AC-A.9).

**Hướng mới:** UAT trên database riêng **trong prod Postgres instance** ⇒ **cùng server, cùng PG 16.13, cùng pgvector 0.8.2** ⇒ parity đúng với prod.

---

## 2. Pre-flight (read-only, trên prod PG)

```json
{
  "current_role": [{ "rolname": "sa4e_user", "rolsuper": true, "rolcreatedb": true, "rolcreaterole": true, "rolcanlogin": true }],
  "server": {
    "v": "PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1) on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14+deb12u1) 12.2.0, 64-bit",
    "sv": "16.13 (Debian 16.13-1.pgdg12+1)",
    "mc": "100",
    "sb": "128MB"
  },
  "databases": ["PegaRULES", "obpm", "obpm_e2e", "postgres", "sa4e_db"],
  "vector_available": [{ "name": "vector", "default_version": "0.8.2", "installed_version": "0.8.2" }],
  "extensions_in_current_db": [{ "extname": "plpgsql", "extversion": "1.0" }, { "extname": "vector", "extversion": "0.8.2" }],
  "size": { "cur_db": "9008 MB" }
}
```

**Kết luận:** `sa4e_user` là **superuser + CREATEDB** ⇒ tạo DB được trực tiếp, **không cần đụng docker**. `vector` 0.8.2 có sẵn trên server.

**Disk:** container `sa4e-postgres` → `1007 GB total / 41 G used / 916 G avail` ⇒ restore đầy đủ khả thi.

---

## 3. Tạo DB UAT

```text
[uat-db] created database sa4e_db_uat
{
  "database": "sa4e_db_uat",
  "role": "sa4e_user",
  "server_version": "PostgreSQL 16.13 (Debian 16.13-1.pgdg12+1) ...",
  "vector_extension": { "extname": "vector", "extversion": "0.8.2" }
}
```

---

## 4. Restore dataset prod vào DB UAT

**Nguồn:** `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` (3.308.886.901 byte — backup prod đã validate trước đó bằng `pg_restore --list`: **672 TOC entries**).

**Bước 1 — copy dump vào container** (host Windows không có `pg_dump`/`pg_restore`):

```text
docker cp backend/backups/sa4e_db_2026-12-16-10-40-49.dump sa4e-postgres:/tmp/sa4e_db_uat_seed.dump
cp xong sau 119s
-rwxr-xr-x 1 root root 3308886901 Dec 16 03:48 /tmp/sa4e_db_uat_seed.dump
```

**Bước 2 — drop extension `vector` đã tạo** (TOC dump chứa `EXTENSION - vector` ⇒ nếu không drop sẽ xung đột `create extension` khi restore):

```text
$ docker exec sa4e-postgres psql -U sa4e_user -d sa4e_db_uat -c "DROP EXTENSION IF EXISTS vector CASCADE;"
DROP EXTENSION
$ ... select count(*) from information_schema.tables where table_schema='public';   → 0
$ ... select count(*) from pg_extension where extname='vector';                   → 0
```

**Bước 3 — restore** (log đầy đủ: [`uat-db-provisioning-restore.log`](./uat-db-provisioning-restore.log)):

```text
pg_restore -U sa4e_user -d sa4e_db_uat --jobs=4 --no-owner --no-privileges -v /tmp/sa4e_db_uat_seed.dump
...
pg_restore: finished main parallel loop
EXITCODE=0
```

| Chỉ số | Giá trị |
|---|---|
| Exit code | **0** |
| Số dòng log | **1.796** |
| Số dòng **lỗi** | **0** |
| Kích thước DB UAT sau restore | **7.998 MB** (prod: 9.008 MB) |

---

## 5. Kiểm chứng: UAT khớp prod

```text
=== DIFF (prod vs uat) ===
DIFF    knowledge_entries: prod=34664 uat=34629
MATCH   knowledge_vectors: prod=0 uat=0
DIFF    pending_tasks: prod=110625 uat=110590
MATCH   code_embedding: prod=1462086 uat=1462086
MATCH   code_chunk: prod=1517669 uat=1517669
DIFF    graph_nodes: prod=133459 uat=133424
MATCH   graph_edges: prod=118335 uat=118335
MATCH   citations: prod=0 uat=0
MATCH   quality_scores: prod=0 uat=0
MATCH   kb_promotion_queue: prod=0 uat=0

prod: CODE_ENRICHMENT  COMPLETED 55731 | FAILED 15372 | PENDING 3911
      TAG_ENRICHMENT    COMPLETED 27518 | PENDING 5258
      VECTOR_EMBEDDING  COMPLETED 2591  | PENDING 244
uat : CODE_ENRICHMENT  COMPLETED 55731 | FAILED 15372 | PENDING 3911
      TAG_ENRICHMENT    COMPLETED 27518 | PENDING 5223
      VECTOR_EMBEDDING  COMPLETED 2591  | PENDING 244

vector ext uat: { "extname": "vector", "extversion": "0.8.2" }
kv indexes uat: ["idx_kv_entry", "knowledge_vectors_pkey"]
ke_with_vector prod= 2591 uat= 2591
```

### Giải thích 3 chênh lệch — **KHÔNG phải lỗi restore**

| Bảng | Prod lúc đo (11:2x) | UAT (snapshot 10:40:49) | Chênh lệch | Nguyên nhân |
|---|---|---|---|---|
| `knowledge_entries` | 34.664 | 34.629 | **+35** | Prod tiếp tục ingest sau thời điểm dump (phiên khác đang chạy) |
| `pending_tasks` | 110.625 | 110.590 | **+35** | 35 task `TAG_ENRICHMENT` mới sinh ra cùng lúc |
| `graph_nodes` | 133.459 | 133.424 | **+35** | 35 node graph sinh theo 35 entry mới |
| `TAG_ENRICHMENT` PENDING | 5.258 | 5.223 | **+35** | Cùng nguyên nhân |

⇒ **UAT là snapshot đóng băng tại 10:40:49**; mọi bảng dữ liệu lõi khớp **tuyệt đối** (`code_embedding` 1.462.086 · `code_chunk` 1.517.669 · `graph_edges` 118.335 · `knowledge_vectors` 0 · `ke_with_vector` 2.591 · `CODE_ENRICHMENT FAILED` 15.372 · `PENDING CODE` 3.911 · `PENDING VECTOR` 244).

### ⚠️ Hệ quả: baseline prod là **mục tiêu di động**

`TAG_ENRICHMENT` PENDING đã đi từ **5.223 (10:40)** → **5.258 (11:2x)** ⇒ backlog **tự sinh** theo tốc độ ingest. Vì vậy **AC-B.3 ("pending về 0")** không thể là tiêu chí tuyệt đối ⇒ phải chốt ngưỡng **theo tốc độ/steady-state** (SM sẽ chốt sau khi có đề xuất từ TDD).

---

## 6. An toàn đã áp dụng

- Mọi lệnh chỉ nhắm **`sa4e_db_uat`**; **không** lệnh nào `DROP DATABASE sa4e_db`.
- **Không** chạy `docker compose down -v` / `docker volume rm` / `docker volume prune` / `docker system prune` / `docker rm -f sa4e-postgres`.
- **Không** kill backend port **48721** (`DEFAULT_BACKEND_URL` của extension).
- Prod backup đã có **trước** khi động vào DB: `backend/backups/sa4e_db_2026-12-16-10-40-49.dump` (3,08 GB) — đã validate `pg_restore --list` (672 TOC entries, PG 16.13).
- Dump vẫn nằm trong container tại `/tmp/sa4e_db_uat_seed.dump` để script `db:uat:reset` (DevOps) dùng lại được — **không** chạm prod.

---

## 7. Script quản lý DB UAT (DevOps — `ses_d828589b8ffeCIBnEpYcmQqWas`)

| Script | Việc |
|---|---|
| `npm run db:uat:info` | In host/port/db, `select version()`, `extversion` của `vector`, **fail-safe** nếu thiếu extension hoặc version quá thấp |
| `npm run db:uat:backup` | Dump `sa4e_db_uat` (custom format, gzip) vào `backend/backups/` có timestamp |
| `npm run db:uat:reset [--dry-run]` | Drop schema + extension rồi `pg_restore` lại từ dump prod — idempotent |
| `npm run db:uat:down [--yes]` | Xoá **chỉ** `sa4e_db_uat` (mặc định chỉ in cảnh báo) |

Đọc creds từ `backend/.code-intel/database.json` (`engines[activeEngine]`, key `username`/`password`/`database`/`host`/`port`) — **không hardcode** host/port/password; chỉ tên DB `sa4e_db_uat` là cố định. Backend trỏ về UAT **qua env** (`DATABASE_URL`/`DATABASE_ADAPTER`), **không** sửa `backend/.code-intel/database.json` (đang chạy thật cho extension).
