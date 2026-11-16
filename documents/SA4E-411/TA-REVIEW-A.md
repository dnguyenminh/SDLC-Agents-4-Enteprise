# TA Review — Implementation SA4E-411, Lô A (SA4E-413..419)

- Reviewer: ta-agent | Branch: `dnguyenminh/SA4E-411` (HEAD 901be475) | Phase 5 Step 5c
- Nguồn đối chiếu: FSD.md, TDD.md, TDD-01-data-model.md, ADR-001, `documents/architecture/16K_CODE_AGENT_ARCHITECTURE.md` (§4,5,6)
- Phương pháp: `git show` từng commit (413 edb96c66, 414 0285134e, 415 6733271f, 416 5c11b4f8, 417 b94cb915, 418 cc2ecf06, 419 7b95a52f) + đọc file ở HEAD.
- Kiểm chứng: chạy lại 17 test file liên quan (migration-v6, pipeline, retrieval, agent, security, map, chunking) → 17 files / 114 tests PASS. Không sửa code, không commit.
- Mức độ: **B** = blocker (phải sửa để APPROVED), **N** = non-blocking (nên sửa / ghi tech debt).

## Tổng hợp verdict

| Ticket | Commit | Verdict | Blocker |
|---|---|---|---|
| SA4E-413 Data model V6 | edb96c66 | CHANGES REQUESTED | 3 |
| SA4E-414 Index pipeline | 0285134e | CHANGES REQUESTED | 2 |
| SA4E-415 Snapshot retrieval | 6733271f | CHANGES REQUESTED | 2 |
| SA4E-416 Agent persistence | 5c11b4f8 | CHANGES REQUESTED | 3 |
| SA4E-417 Patch + sandbox | b94cb915 | CHANGES REQUESTED | 3 |
| SA4E-418 Repo map | cc2ecf06 | CHANGES REQUESTED | 1 |
| SA4E-419 AST chunking/embedding | 7b95a52f | CHANGES REQUESTED | 4 |

## Kết luận chéo (ADR-001)

- Storage SQLite embedded per-workspace: **tuân thủ**. V6 chạy qua `runMigrations` (`migrations.ts`), DDL dual-dialect có PG counterpart. `applyMigrationV6Pg` chưa có caller nào (chấp nhận được theo ADR §4: chỉ là đường nâng cấp).
- Không có pgvector/HNSW trong MVP: **tuân thủ**. Vector search là exact cosine scan trên BLOB float32 (`snapshot-retrieval.ts:107-130`, `retrieval-types.ts:87-102`).
- Additive-only, không động bảng legacy: **tuân thủ**.
- **Vi phạm chéo (B):** 416 và 419 sửa DDL V6 tại chỗ (thêm `agent_event`, đổi `code_chunk.sfr_id` thành nullable). Do V6 dùng `CREATE TABLE IF NOT EXISTS` và runner chỉ chạy khi `current < 6` (`migrations.ts` ~dòng 96), mọi DB đã ở schema_version 6 sẽ không nhận hai thay đổi này. Cần V7 (hoặc ALTER/rebuild idempotent). Tính vào 416 và 419.

---

## SA4E-413 — Migration V6 (data model)

| # | Design item (TDD-01) | Implemented | Conforms? | Note |
|---|---|---|---|---|
| 1 | Additive-only, không sửa bảng F2 | `migration-v6.ts:31-366` chỉ CREATE | Yes | |
| 2 | 6 entity nhóm §3.1-3.5 + chat/agent §4 | Đủ; 29 bảng gồm `agent_event` | Yes | TDD-01 §6 ghi "25 bảng", code ghi 28/29: cập nhật doc |
| 3 | project_id NOT NULL mọi bảng (§5.4) | Có | Partial | `git_commit_parent`, `git_ref` có cột; UNIQUE không chứa project_id (N) |
| 4 | CHECK range/enum | start_line<=end_line, confidence 0..1, status enum | Yes | |
| 5 | Same-snapshot ownership (§5.1, "pattern dùng chung mọi artifact table") | 18 trigger (`:370-480`) cho parent/module/occ.symbol/rel.from-to/chunk.symbol/evidence | **Partial** | Thiếu nhiều cạnh, xem B1 |
| 6 | chat_session pin consistency (§5.2) | trigger insert/update (`:482-500`) | Yes | |
| 7 | Idempotent | IF NOT EXISTS | Yes | |
| 8 | PG dual-dialect | `migration-v6-pg.ts` composite FK thật | Yes | Chưa có caller (xem trên) |
| 9 | FTS5 `code_chunk_fts` | `:185-187` | Partial | Không phải external-content như TDD-01 §6 ghi; tự chứa `content` (xem 419) |

**Blocker**
- B1. Trigger ownership còn thiếu, cho phép ghép artifact giữa snapshot, đúng điều Invariant §5.1 cấm. Thêm trigger BEFORE INSERT/UPDATE trong `migration-v6.ts` (sau dòng 480) và FK tương ứng trong `migration-v6-pg.ts` cho:
  - `code_embedding`: `chunk_id` phải thuộc cùng snapshot với `embedding_set.code_index_snapshot_id` (`:214-220`). Đây là lỗ hổng quan trọng nhất: `vectorSearch` (`snapshot-retrieval.ts:118-125`) lọc theo snapshot của embedding_set, không theo chunk.
  - `symbol_occurrence_resolution`: `occurrence_id` và `resolved_symbol_id` cùng snapshot (`:141-149`).
  - `code_symbol.sfr_id`, `symbol_occurrence.sfr_id`, `code_chunk.sfr_id`: sfr phải cùng `repository_id`+`commit_id` với snapshot (`:111-183`).
  - `dependency_resolution_snapshot.module_id` cùng snapshot (`:189-199`).
  - `repository_ref_index_state.active_code_index_snapshot_id` phải thuộc `repository_id` của dòng (`:222-230`); `git_ref.target_commit_id` cùng repository (`:60-68`).
- B2. Bổ sung test vi phạm cho các cạnh trên trong `__tests__/migration-v6.test.ts` (hiện test 8 ca chỉ phủ các trigger đã có).
- B3. Trigger `trg_16k_chat_pin_*` cho phép pin snapshot status != READY. Thêm điều kiện `s.status = 'READY'` hoặc ghi rõ quy ước chặn ở service (xem 416, B-416-4).

**Non-blocking**
- N1. `code_chunk` `UNIQUE (snapshot_id, sfr_id, chunk_index)` (`:182`) không chống trùng khi `sfr_id` NULL (chunk external, sau 419).
- N2. `code_chunk_fts` không có trigger đồng bộ khi xoá chunk (rác FTS).
- N3. `V6` ghi version bằng `INSERT OR REPLACE` ngoài transaction cùng DDL: nếu DDL lỗi giữa chừng thì idempotent, chấp nhận.

### Deviations from design
| # | Design | Code does | Severity | Justified? |
|---|---|---|---|---|
| 1 | Trigger cho mọi artifact table | Chỉ 7/≥12 quan hệ có trigger | High | No |
| 2 | FTS external-content | FTS tự lưu content | Low | Yes (SQLite FTS5 tiện hơn), cập nhật TDD-01 |
| 3 | "25 bảng" | 29 bảng | Low | Yes, sửa doc |

**Verdict SA4E-413: CHANGES REQUESTED** (B1-B3).

---

## SA4E-414 — SnapshotIndexPipeline

| # | Design item (16K Doc §9, Jira) | Implemented | Conforms? | Note |
|---|---|---|---|---|
| 1 | 10 stage A..J đúng thứ tự | `pipeline-types.ts:19-30` | Yes | |
| 2 | F chờ E theo từng language | `gateAllows` `index-pipeline.ts:140-144` | Yes | |
| 3 | E/F lỗi language X không chặn Y | `runPerLanguage` `:104-137` | Yes | |
| 4 | Capability coverage supported/partial/unsupported/failed | `capabilityFor` `pipeline-types.ts:86-95` | Yes | |
| 5 | Publish all-or-nothing, status flip một lần | `publish()` `:170-192` | **Partial** | xem B1/B2 |
| 6 | Stage không đăng ký → SKIPPED | `:74-87` | Partial | xem N1 |

**Blocker**
- B1. `publish()` với handler J tuỳ chỉnh (`index-pipeline.ts:171-177`): orchestrator không flip status, J trả FAILED chỉ log, `result.snapshotStatus` vẫn READY còn DB kẹt BUILDING. Sửa: sau J custom, nếu outcome FAILED thì `UPDATE ... status='FAILED'` và đặt `snapshotStatus='FAILED'`; nếu OK thì orchestrator vẫn là chủ duy nhất flip READY.
- B2. Không bảo vệ bất biến snapshot: `run()` gọi `markSnapshot('BUILDING')` (`:52, 194-199`) vô điều kiện, nên chạy lại pipeline trên snapshot READY sẽ hạ nó về BUILDING rồi ghi đè. Sửa: `UPDATE ... SET status='BUILDING' WHERE id=? AND status IN ('PENDING','FAILED')` và throw nếu `changes = 0`. Thêm test.

**Non-blocking**
- N1. Thiếu handler cho D (syntax) hoặc I (validation) vẫn publish READY (`:74-87`). Đề xuất: D và I bắt buộc đăng ký cho đường READY, hoặc ghi cờ `degraded` vào diagnostics.
- N2. `run()` không bọc try/catch cho lỗi DB ở `markSnapshot`/`publish`, snapshot có thể kẹt BUILDING.
- N3. Interface `PipelineTarget` (`pipeline-types.ts:72-77`) khai báo nhưng constructor dùng type inline (`index-pipeline.ts:47`).

### Deviations from design
| # | Design | Code does | Severity | Justified? |
|---|---|---|---|---|
| 1 | Snapshot bất biến sau READY | Cho phép hạ READY → BUILDING | High | No |
| 2 | J là điểm publish nguyên tử | J custom có thể để snapshot BUILDING | High | No |
| 3 | Validation (I) trước publish | I tuỳ chọn | Medium | Chưa, cần quyết định |

**Verdict SA4E-414: CHANGES REQUESTED** (B1-B2).

---

## SA4E-415 — Snapshot-scoped retrieval

| # | Design item | Implemented | Conforms? | Note |
|---|---|---|---|---|
| 1 | snapshot_id là filter bắt buộc, chỉ READY | `pinOrThrow` `snapshot-retrieval.ts:27-38`, gọi ở cả 9 đường | Yes | |
| 2 | 9 retrieval paths | pin, resolveActive, symbolByName, lexical, vector, relationships, graph, discoverCategory, hybrid | Yes | |
| 3 | Exact > proven > similarity | `:55-92` | Yes | |
| 4 | Direct vs inferred evidence | `relationshipsOf` `:133-152`, `graph-traversal.ts:37-57` | Yes | |
| 5 | Hybrid RRF (lexical+vector+graph) | `fuseRankedList` `retrieval-types.ts:110-126`, k=60 | Yes | |
| 6 | ADR-001: exact cosine, không HNSW | `cosineSimilarity` + scan `:110-130` | Yes | |
| 7 | Graph: cycle guard, node cap, thứ tự ổn định | `bfsGraph` | Partial | xem B2 |

**Blocker**
- B1. `cosineSimilarity` (`retrieval-types.ts:87-102`) cắt âm thầm theo `Math.min(a,b)` khi khác chiều (`:88`) và dựng `Float32Array(buffer, byteOffset, n)` (`:90-91`) sẽ ném RangeError nếu `byteOffset % 4 != 0` (Buffer từ pool). Sửa: copy sang `Float32Array` căn chỉnh khi lệch, và trả lỗi/skip khi `a.byteLength !== b.byteLength`. Trong `vectorSearch` (`:110-130`) kiểm tra `queryEmbedding.byteLength === embedding_set.dimensions*4` (cần select thêm `es.dimensions`), nếu sai thì throw `EMBEDDING_DIMENSION_MISMATCH`. Thêm test.
- B2. `graph-traversal.ts:60` ghi "both directions" nhưng `edgesFrom` chỉ lấy `r.from_symbol_id = ?` (`:52`), nên chỉ duyệt cạnh đi ra (khác `relationshipsOf` duyệt hai chiều). Hoặc sửa query thành `from = ? OR to = ?` và chọn neighbor đối diện (`:83` hiện dùng `to ?? from`, với cạnh to=NULL trả về chính root), hoặc sửa comment và ghi quyết định "chỉ outgoing" vào TDD. Thêm test caller-direction cho `query_call_graph`.

**Non-blocking**
- N1. `graph-traversal.ts:44`: `kinds` nội suy chuỗi SQL (đã escape nhưng nên bind tham số).
- N2. `maxDepth = 0` vẫn trả node depth 1 (vòng đầu `:78` không kiểm tra).
- N3. `bfsGraph` N+1 query (mỗi neighbor 1 SELECT, `:85`); nên gộp theo frontier.
- N4. `vectorSearch` nạp toàn bộ embedding vào RAM rồi sort (`:118-129`); dùng top-k heap hoặc phân trang khi >~100k chunk. Chấp nhận cho MVP, ghi tech debt.
- N5. `lexicalSearch` nhận chuỗi FTS thô; caller phải escape (MATCH syntax error với input người dùng).
- N6. `symbolByName` nhánh "proven-reference" (`:67-73`) trả symbol mà `src.name` tham chiếu, không phải symbol tham chiếu tới `name`; làm rõ ngữ nghĩa trong TDD.

### Deviations from design
| # | Design | Code does | Severity | Justified? |
|---|---|---|---|---|
| 1 | Cosine chính xác | Cắt vector khi lệch chiều | Medium | No |
| 2 | Graph hai chiều | Một chiều | Medium | No (hoặc sửa doc) |
| 3 | ADR: không ANN | Đúng | None | Yes |

**Verdict SA4E-415: CHANGES REQUESTED** (B1-B2).

---

## SA4E-416 — Agent persistence + durable event log

| # | Design item (TDD-01 §4, 16K Doc §10.6/§15) | Implemented | Conforms? | Note |
|---|---|---|---|---|
| 1 | plan/step/tool/evidence/workspace/changeset/approval/transition | `agent-persistence.ts:25-197` | Yes | |
| 2 | Event durable trước SSE; replay theo Last-Event-ID | `agent-event-log.ts:44-66` | Partial | xem B2 |
| 3 | Payload reference-only, cap 2048 | `assertReferenceOnly` `:26-30` | Yes | |
| 4 | Resume từ step cuối (AC #12) | `resumePoint` `:105-121` | Partial | N1 |
| 5 | Approval workflow, decision_time | `decideApproval` `:182-188` | **Partial** | xem B1 |
| 6 | `agent_event` monotonic id | `migration-v6.ts` AUTOINCREMENT | Partial | xem B3 |

**Blocker**
- B1. `decideApproval` (`agent-persistence.ts:182-188`): `UPDATE ... WHERE id = ?` không ràng buộc `decision = 'PENDING'`. Một approval đã APPROVED có thể bị REJECTED (hoặc ngược lại) và vẫn phát event; id không tồn tại vẫn phát `APPROVAL_DECIDED`. Sửa: `WHERE id = ? AND agent_run_id = ? AND decision = 'PENDING'`, kiểm tra số dòng thay đổi, throw `APPROVAL_ALREADY_DECIDED / NOT_FOUND`. Áp dụng tương tự cho `setPlanStatus` (`:64-67`) và `setStepStatus` (`:89-102`): thêm `agent_run_id` vào WHERE và kiểm tra chuyển trạng thái hợp lệ.
- B2. `AgentEventLog.append` lấy id bằng `SELECT MAX(id) ... WHERE agent_run_id = ?` (`agent-event-log.ts:50-53`), race khi hai append đồng thời cùng run (trả id của event khác); sai id làm hỏng Last-Event-ID. Dùng `last_insert_rowid()` (SQLite) / `RETURNING id`. Ngoài ra mutation + append event không nằm trong cùng transaction (mọi method service); crash giữa hai lệnh làm mất event hoặc state lệch. Bọc bằng `db.transactionAsync` (tránh try/catch nuốt lỗi trong transaction theo code-standards).
- B3. `agent_event` được thêm vào V6 tại chỗ (`migration-v6.ts` +9 dòng, `migration-v6-pg.ts` +11 dòng): DB đã ở version 6 sẽ không có bảng, mọi `append` ném "no such table". Tạo bước V7 (hoặc `ensureAgentEvent` idempotent gọi từ runner).
- B4 (liên quan lifecycle). Thiếu API kết thúc run: không có phương thức cập nhật `agent_run.status` (COMPLETED/FAILED/CANCELLED) + `finished_at` hay `change_set.status` (APPLIED/DISCARDED). `createRun` ghi transition `CREATED → RUNNING` (`:48`) nhưng không có phần đối ứng. Bổ sung `finishRun`, `setChangeSetStatus` (cần cho 417/423).

**Non-blocking**
- N1. `resumePoint` (`:110-113`): `status != 'DONE'` coi cả step SKIPPED/FAILED là "next"; nên loại SKIPPED và xét `dependency_ids`.
- N2. `createSession` (`:25-39`) không kiểm tra snapshot READY (xem 413 B3).
- N3. Dùng `datetime('now')` (`:45, 92, 97, 184`) gắn chặt SQLite; TDD-01 yêu cầu dual-dialect. Truyền timestamp từ app hoặc dùng helper.
- N4. `recordToolExecution` ghi cứng `status='OK'` (`:127`), không có đường cập nhật kết quả/lỗi.
- N5. `replay` không có `LIMIT` (`agent-event-log.ts:60-66`).

### Deviations from design
| # | Design | Code does | Severity | Justified? |
|---|---|---|---|---|
| 1 | Approval là gate bất biến sau quyết định | Có thể ghi đè quyết định | High | No |
| 2 | Event id đơn điệu để replay | id lấy bằng MAX() | Medium | No |
| 3 | Schema chỉ thêm qua migration có version | Sửa V6 tại chỗ | High | No |

**Verdict SA4E-416: CHANGES REQUESTED** (B1-B4).

---

## SA4E-417 — Patch protocol + sandbox + tool schemas

| # | Design item (16K Doc §12, §13) | Implemented | Conforms? | Note |
|---|---|---|---|---|
| 1 | Giới hạn kích thước, path, symlink, workspace, stale base, expected hash | `patch-protocol.ts:73-132` | Partial | B1 |
| 2 | IO tiêm vào (`PatchIo`) | Interface có | Partial | B1 dùng `fs` trực tiếp |
| 3 | Chặn absolute/`..`/symlink escape | `sandbox.ts:25-51` | Yes | tái dùng `resolveContainedPath` |
| 4 | Không nối chuỗi shell, arg vector + `--` | `buildArgVector` `:62-77` | Partial | B3 |
| 5 | Giới hạn container, rootless | `validateContainerLimits` `:103-112` | Yes | Chưa có runner (thuộc 424) |
| 6 | Network deny-by-default + allowlist | `:114-128` | Yes | N5 |
| 7 | 4 tool schema validate | `tool-schemas.ts:30-129` | **Partial** | B2 |

**Blocker**
- B1. Symlink treo (dangling) thoát workspace khi tạo file: `patch-protocol.ts:87` dùng `fs.existsSync(directAbs)`, trả false với symlink trỏ tới đích không tồn tại, nên rơi vào nhánh "creation" (`:93-99`) chỉ kiểm tra thư mục cha rồi `path.join(parentReal, basename)`; `writeContent` sau đó đi theo symlink ra ngoài workspace. Sửa: dùng `fs.lstatSync` (hoặc `io.fileExists` + `lstat`), từ chối nếu `basename` là symlink. Đồng thời bỏ việc gọi `fs` trực tiếp (`:87`) ở lớp có `PatchIo` được tiêm, đưa `lstat/exists` vào `PatchIo` để test in-memory đúng nghĩa như comment `:13-14`.
- B2. `validateToolArgs` bỏ mất tham số path: nhánh `workspace-relative-path` kết thúc bằng `continue` (`tool-schemas.ts:115-120`) trước khi `sanitized[field.name] = s` (`:127`), nên `get_file_skeleton.file_path` và `read_code_block.file_path` hợp lệ nhưng không có trong `sanitized`. Đồng thời `SHELL_METACHARS` (`:28`, áp ở `:111`) chặn `( ) [ ] $ \ ; | & < > { } !` ngay cả với field `free-text` của `search_symbols.query`, nên truy vấn như `foo(bar)` hoặc `List<String>` bị từ chối dù không đi qua shell. Sửa: gán `sanitized` cho path; chỉ áp metachar cho field thực sự đi vào arg vector (hoặc thêm cờ `shellSafe`); bỏ nhánh `replaceAll('\\','/')` không bao giờ đạt tới (`:116`) hoặc cho phép `\` ở path. Thêm kiểm tra `start_line <= end_line` cho `read_code_block`.
- B3. `buildArgVector` không giới hạn `executable` bằng allowlist (`sandbox.ts:62-65`): `bash -c "rm -rf x"` không chứa metachar nào bị cấm nên đi qua. Thêm `ALLOWED_EXECUTABLES` (npm, node, python, mvn, gradle, git…) hoặc yêu cầu truyền qua danh mục lệnh đã khai báo.

**Non-blocking**
- N1. Thứ tự kiểm tra: ownership workspace (`patch-protocol.ts:101-104`) nên chạy trước việc chạm filesystem (`:83-100`).
- N2. `workspaceFileGuard(mustExist=false)` gọi `fs.statSync` trên file không tồn tại và ném ENOENT (`sandbox.ts:133-138`).
- N3. Khoảng TOCTOU giữa đọc hash (`:110-111`) và ghi (`:129`); `writeContent` thật nên so lại hash trước rename.
- N4. Tạo file trong thư mục chưa tồn tại bị báo `SYMLINK_ESCAPE_FORBIDDEN` (thông báo sai) vì `resolveContainedPath` của thư mục cha.
- N5. `isRegistryAllowed` chưa chuẩn hoá host (chữ hoa, cổng); `Boolean(raw)` cho kiểu boolean sai với chuỗi `"false"` (`tool-schemas.ts:103`).

### Deviations from design
| # | Design | Code does | Severity | Justified? |
|---|---|---|---|---|
| 1 | Chặn symlink escape | Dangling symlink vượt qua | High (security) | No |
| 2 | Tool args được sanitize rồi mới thực thi | Path bị mất khỏi `sanitized`; free-text bị chặn nhầm | High | No |
| 3 | "No shell concat" | Cho phép executable bất kỳ | Medium | No |

**Verdict SA4E-417: CHANGES REQUESTED** (B1-B3).

---

## SA4E-418 — Dynamic repository map

| # | Design item (16K Doc §6) | Implemented | Conforms? | Note |
|---|---|---|---|---|
| 1 | W = m × √freq × ln(N/(df+1)) | `termWeight` `repo-map-rank.ts:44-49` | Yes | idf ≤ 0 → 0 (N) |
| 2 | Multiplier ×10 query / ×2 len≥8 / ×0.2 test | `:37-41` | Yes | |
| 3 | PageRank α=0.85, dangling theo personalization | `:128-163` | Yes | Toán đúng |
| 4 | Personalization 100/len_matched, 1/N còn lại | `repo-map-service.ts:104-115` | Yes | |
| 5 | Binary-search pack 1,500 token | `packWithinBudget` `:170-183`, `DEFAULT_TOKEN_BUDGET` | Yes | |
| 6 | Snapshot-pinned | `generate` `:69` | Yes | |
| 7 | Edge A→B với term s | `repo-map-service.ts:99` | **No** | B1 |
| 8 | DSL `lines: signature` | `signatureOf` `:47-59` | Partial | N2 |

**Blocker**
- B1. `repo-map-service.ts:99` truyền `symbolName: from.name`, trong khi `repo-map-rank.ts:82` mô tả (và `FileGraphInput.edges.symbolName`) là tên của symbol **đích** ("terms of the TARGET symbol's name"). Với `from.name`, df/idf tính trên tên symbol gọi chứ không phải symbol được tham chiếu, làm lệch trọng số cạnh (utilities chung không bị giảm trọng số đúng). Sửa thành `to.name` và thêm test: hai file cùng gọi một utility phổ biến có trọng số thấp hơn gọi một symbol hiếm.

**Non-blocking**
- N1. `freq(A,s)` bị khử trùng theo cặp file (`repo-map-rank.ts:88-89`), nên không phản ánh số lần tham chiếu như comment `:60-62` ("reference multiplicity"). Chọn một và sửa doc hoặc code.
- N2. DSL chỉ ghi `kind name` (`signatureOf`), mất `signature` thật (modifier/kiểu trả về) so với ví dụ `public class SecurityConfig` trong Doc §6; dùng `code_symbol.signature` nếu có.
- N3. `symbols.filter(...)` lặp theo từng file (`repo-map-service.ts:129`) và `matched.includes` (`:113`) là O(F×S) / O(F²); dựng Map theo file trước.
- N4. Cắt prefix có thể để lại dòng header `path:` mồ côi ở cuối (`packWithinBudget`); pack theo khối file.
- N5. Repo rất nhỏ (N ≤ 2) làm `idf ≤ 0` nên mọi cạnh có trọng số 0 và rank chỉ còn personalization.

### Deviations from design
| # | Design | Code does | Severity | Justified? |
|---|---|---|---|---|
| 1 | term s thuộc symbol đích | Dùng tên symbol nguồn | Medium | No |
| 2 | DSL có signature | Chỉ kind + name | Low | Chưa |

**Verdict SA4E-418: CHANGES REQUESTED** (B1).

---

## SA4E-419 — Zero-fat AST chunking + embedding

| # | Design item (16K Doc §4, §5; TDD-01 §3.4) | Implemented | Conforms? | Note |
|---|---|---|---|---|
| 1 | Embed chỉ `[fp]+[sig]+[doc]+[deps.calls]`, không body | `embeddingText` `ast-chunker.ts:157-160`; FTS content `embedding-pipeline.ts:126-129` | Yes | Xem N1 |
| 2 | Skeleton / body / external tách | `chunkFile` `:77-151` | Partial | B3 |
| 3 | Đổi model không reparse (embedding_set mới) | `embedSnapshotChunks` | Partial | B2 |
| 4 | Chunk một lần cho mỗi snapshot, idempotent | `ensureSnapshotChunks` `:49-133` | Partial | B2 |
| 5 | Context budget ~8,000 token | `assembleRetrievedContext` `:170-197` | Yes | |
| 6 | float32 BLOB | `code_embedding.embedding` | Partial | không kiểm chiều (B2) |

**Blocker**
- B1. `code_chunk.sfr_id` đổi NULLable bằng cách sửa DDL V6 tại chỗ (`migration-v6.ts:176`, `migration-v6-pg.ts:197`). DB đã ở V6 vẫn `NOT NULL`, chèn chunk external (`embedding-pipeline.ts:122`, `sfr_id = null`) sẽ lỗi. Cần bước V7 (SQLite phải rebuild bảng; PG `ALTER COLUMN DROP NOT NULL`) cùng B3-416.
- B2. Không atomic và không idempotent khi lỗi giữa chừng:
  - `ensureSnapshotChunks` (`:113-130`) chèn từng dòng, không transaction; guard `COUNT(*) > 0` (`:55-59`) sẽ coi snapshot đã chunk dù mới chèn một phần và không bao giờ sửa. Bọc cả chunk + FTS trong một transaction và/hoặc đánh dấu hoàn tất.
  - `embedSnapshotChunks` (`:155-172`) tạo `embedding_set` trước, sau đó embed; nếu `embedFn` ném lỗi, set mồ côi còn lại và lần chạy lại cùng model vi phạm `UNIQUE (snapshot, model_key, model_version, preprocessing_version)`. Bọc transaction hoặc "get-or-resume" theo UNIQUE key.
  - Không kiểm `vector.byteLength === model.dimensions * 4` (`:166-170`), dữ liệu sai chiều sẽ bị cắt âm thầm khi search (xem 415 B1).
- B3. `chunkFile` làm rơi symbol lồng sâu: chỉ con trực tiếp của container được sinh chunk (`ast-chunker.ts:136-143`); container lồng nhau không có skeleton riêng và con của con (hàm lồng trong method, class lồng trong class) bị bỏ hoàn toàn; hàm top-level có con cũng mất con (`:146-148`). Sinh chunk đệ quy theo cây `childrenOf`.
- B4. `sourceLoader` mặc định trả chuỗi rỗng (`embedding-pipeline.ts:103`), nên thiếu loader thì mọi body rỗng mà vẫn báo thành công và `token_count = 0`. Yêu cầu loader bắt buộc (hoặc throw `SOURCE_LOADER_REQUIRED`). Đồng thời `token_count` ghi `estimateTokens(chunk.body)` (`:123`) cho cả skeleton/external (body rỗng → 0); dùng `max(skeleton_tokens, body_tokens)` hoặc token thực của loại chunk để budget 8k đúng.

**Non-blocking**
- N1. FTS chỉ chứa text embed (không body), nên BM25 lexical (415) không tìm được từ nằm trong body. Xác nhận với Doc §11; nếu cần, thêm cột `body` vào FTS nhưng vẫn giữ body ngoài embedding.
- N2. `content_ref = 'ast:' + chunk.id` (`:123`) với `chunk.id = Parent#name` hoặc `name` (`ast-chunker.ts:108`) không duy nhất (overload, trùng tên giữa file) và không có resolver; dùng `sfr:<id>:<start>-<end>` hoặc id symbol.
- N3. `embedFn: (text) => Buffer` đồng bộ (`:141`), không phù hợp model thật (async, batch); đổi thành `Promise<Buffer[]>` theo lô. Insert từng dòng không batching: gom vào transaction + prepared statement.
- N4. Văn bản embed bị đóng băng trong FTS lúc chunk (`:146-153`): đổi `preprocessing_version` không áp dụng được nếu không reparse; lưu thành phần (fp/sig/doc/calls) hoặc dựng lại từ DB.
- N5. `nameById.get(r.to_symbol_id) ?? r.to_symbol_id` (`:96`) có thể đẩy `null` vào `deps.calls`; bỏ qua quan hệ có `to_symbol_id` NULL. `EXTERNAL_KINDS` (`ast-chunker.ts:61`) không dùng, và `isExternal` luôn suy ra từ việc thiếu `relative_path` (`:83`).

### Deviations from design
| # | Design | Code does | Severity | Justified? |
|---|---|---|---|---|
| 1 | Migration có version | Sửa V6 tại chỗ | High | No |
| 2 | Re-embed không reparse, an toàn khi lỗi | Không transaction, UNIQUE chặn retry | High | No |
| 3 | Skeleton/body cho toàn bộ cây symbol | Chỉ 2 cấp | Medium | No |
| 4 | Embed không body | Đúng | None | Yes |

**Verdict SA4E-419: CHANGES REQUESTED** (B1-B4).

---

## Thứ tự sửa đề xuất

1. V7 migration (agent_event, `code_chunk.sfr_id` nullable, trigger ownership bổ sung): gộp 413-B1, 416-B3, 419-B1.
2. Bảo mật/toàn vẹn: 417-B1/B2/B3, 416-B1/B2, 414-B1/B2.
3. Đúng đắn thuật toán: 415-B1/B2, 418-B1, 419-B2/B3/B4.
4. Sau khi sửa, TA re-review (tối đa 2 vòng theo Phase 5 Step 5c).
