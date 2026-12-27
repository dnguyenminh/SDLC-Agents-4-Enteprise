# Release Notes (RLN)

## SDLC Agents 4 Enterprise — extension `sdlc-agents-4-enterprise` — SA4E-445: Port + integrate `microsoft/TokenEconomizer` — Vòng 2.5 (5 mục theo đánh giá sau UAT r2)

---

## Release Information

| Field | Value |
|-------|-------|
| Release Version | **1.56.0** (RLN **v1.4** — prior `1.55.21` / v1.0–v1.3 history preserved intact below) |
| Release Date | **2026-12-27** |
| Jira Ticket | **SA4E-445** |
| Branch / HEAD | `SA4E-445` (`HEAD = 2513f839`) |
| Extension Version | `extension/package.json` = `"1.56.0"` (**unchanged** — no bump, no merge to main, no push, no tag) |
| Related DPG | [DPG.md](DPG.md) (`v1.56.0`) |
| Related TDD | [TDD.md](TDD.md) (`v1.56.1`) |
| Security Report | [SECURITY-REPORT.md](SECURITY-REPORT.md) (Delta Review `DELTA-01`..`DELTA-10` + `SA4E-481/SEC-11`) |
| Author | DevOps Agent |
| Status | Ready for Pre-Release Review (see `DPG.md` §7.5 Security Blockers) |

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-04 | DevOps Agent | Phát hành Vòng 2: KK3 hotfix (ledger dedupe) · Scope Split + Single-File Scope Exhaustion · KK6 report-only · I2 3 lớp + coordinator guard · Bug 2 (results envelope) · Lane F refactor size gate |
| 1.1 | 2026-12-05 | DevOps Agent | Phát hành **Vòng 2.5** (5 mục): G2 measurement harness claim-aware · Coverage Scope Batch · pxVal false-rejection fix · coordinator/QA polish (dòng ngôn ngữ + claim citation + qa lens) · mem_search compaction 2 tầng · sửa regression ngân sách prompt leaf 16K |
| 1.2 | 2026-12-05 | SM (vòng vá 4 do SM tự triển khai) | Phát hành **vá 4 + gói chốt cuối**: mem_search compaction 2 tầng (quyết định động theo ngân sách) · dòng ngôn ngữ chốt ở **cuối cùng** báo cáo + cấm đưa scope sạch vào GAPS · format scope batch gọn · finding-citations example-intro · 3 bug hạ tầng (citation false-negative · VERIFIED dán nhãm · role affinity giao nhầm production code cho qa-agent) |
| 1.3 | 2026-12-06 | SM | **Pre-UAT Gate — vòng 2 (3 false-PASS mới, sửa đúng gốc + mutation proof + auto-gate)**: xem §11 |
| 1.4 | 2026-12-27 | DevOps Agent | **Release `1.56.0` Post-Merge Delta (`HEAD 2513f839`)**: durable background jobs & Chat Jobs UI (`b7e0dffd`, `78288a53` per-tab banner `ownerTabId`, `b88081fe` banner failed file list, `4b1469dd` `raceWithAbort` instant Pause/Cancel), **`Clear Saved Tool Approvals`** command + Quick Actions button (`38df7cf6`, `01088258`), **5/5 real live screenshots** in `UG.md` (`e0f5918e`, `2513f839`), `McpBridge` Accept + SSE (`53c235e9`/`c3907372`), inline KB ingest & SHA-256 skip, Admin Migrations Console (15 routes, `postgresql-client` `4061270e`, retention `8ddf70d2`, `v467-vector-drain` `fcac64db`, `NOT_FOUND → 404` `b4f9c1f6`), V10 PG FK indexes (`40fdd5bc`), `mcp_servers` global decoupling (`c78a31c3`), `SA4E-481/SEC-11` mask-on-promote (`b4f9c1f6`), canonical `m010` checksum restored (`336d898d`), `test:gates` wired into CI/publish (`4b8811c7`). |

---

## 1. Tóm tắt phát hành

Vòng 2 chỉ sửa **4 mục gốc + 1 bug bổ sung** và **không đụng** các mục đã đạt penalty `0` (G1/G2/G4/G5/I1/I3), không regression chéo Vòng 1. Mục tiêu: bỏ nguồn "GAP oan", bảo đảm finding đã verify luôn tới báo cáo cuối, và không mất toàn bộ kết quả khi một worker lỗi.

| # | Nhóm thay đổi | Mô tả | Ảnh hưởng người dùng |
|---|---------------|-------|-----------------------|
| 1 | **Mục 1 — KK3 hotfix** (chống false "GAP") | Ledger citation dedupe bằng `Set` (case-normalized) **trước** khi so khớp → 1 file đọc 2 range không còn bị tính 2 lần | Giảm "host pin FALSE GAP"; scope không còn bị loại oan vì đếm trùng citation |
| 2 | **Mục 2 — Scope Split + Single-File Scope Exhaustion** | Bỏ qua `generated/` và `*.d.ts` khi chia scope; thư mục có file `.ts` ở **ROOT** không còn bị bỏ rơi nhóm file ROOT; scope 1 file đã đọc xong (`FINDINGS: 0`) **không retry Round 2** nữa | Chia scope đúng thực tế, không bỏ sót file ở root thư mục, không lãng phí lượt chạy lại |
| 3 | **Mục 3 — KK6** (1 lượt report-only duy nhất) | Worker đã bị cắt thinking/headroom đi thẳng **1 lượt report-only** (`lockAllTools` + thinking `off`) thay vì chạy thêm lượt synthesis trung gian bị cắt oan | Worker kết thúc nhanh hơn, ít lượt bị cắt oan, báo cáo vẫn được sinh ra |
| 4 | **Mục 4 — I2 + coordinator (3 lớp)** | (a) prompt có block `[VERIFIED FINDINGS — MANDATORY IN FINAL REPORT]`; (b) **host guard deterministic** tự nối phụ lục `[HOST-APPENDED VERIFIED FINDINGS]` khi coordinator bỏ sót finding đã verify; (c) bộ đo `checkHallucinations` 3 lớp (citation `file:line` trong ≤2 dòng + `(dòng ~N)`, KB-ID mismatch, dropped verified) + `CONVERGED` yêu cầu `H ≤ 10` và `hardViolations = 0` | Finding đã verify luôn xuất hiện trong báo cáo cuối; citation bịa bị phát hiện tự động |
| 5 | **Bug 2** — không mất toàn bộ results khi 1 worker rejected | `joinStrategy` (`allSettled` là mặc định) + đọc **cả 2 shape envelope** (`details.results` và `details.error.details.results`) | 1 worker bị rejected không làm mất kết quả của các worker còn lại |
| 6 | **Lane F** — refactor size gate (behavior-preserving) | `adapter-session-turns.ts` **595 → 187 dòng** (tách 9 module mới, composition, không đổi API class) + `thinking-budget-cap.ts` `coordinatorLines` **21 → 4 dòng** | Hành vi không đổi; đạt chuẩn kích thước file ≤200 dòng / hàm ≤20 dòng |

**Ngoài phạm vi lần phát hành này:** `KK5..KK10` không được đụng tới; Bug 3 **không vá code** (xem Mục 2).

---

## 1.1 Tóm tắt phát hành Vòng 2.5

Vòng 2.5 sinh ra từ **số đo UAT thật** `scorecard-r2.json` (`H = 38.34`, `ΔH = +5`, `recommendation = ROLLBACK`, `hardViolations = 0`). Phân rã `ΔH = +5`:

```
ΔH = +5  =  (+25 G2 — lỗi BỘ ĐO: citesGolden chỉ nhận 1 format report ⇒ false-positive)
          +  (−20 I2 — penalty của Vòng 1 đã HẾT ở Vòng 2)
```

⇒ **KHÔNG rollback** code Vòng 2 (P_hard 20 → 0 là tiến bộ thật); Vòng 2.5 chỉ sửa **5 mục** được chỉ định, **không** đổi công thức `H`, **không** đụng `BENCH.scopes` (đóng băng), **không** gỡ `mem_search`, **không** hard-cap tĩnh mù quáng.

| # | Nhóm thay đổi | Mô tả | Ảnh hưởng người dùng |
|---|---------------|-------|-----------------------|
| 1 | **Mục 1 — G2 measurement harness** (claim-aware) | `citesGolden` nhận **mọi** format report thật (`FINDING:` · `CONCLUSIONS: FINDING:` · `FINAL REPORT CONCLUSIONS: FINDING:` · `--- FINDING:` · `FINDINGS: 1` + `1. **file:line**` / plain / `- file:line`); loại `FINDINGS: 0` + inventory `Checked:`, `FINDINGS: 0 … REFUTED`, dòng `DECISION: … by design` | Bộ đo **không còn** chấm `G2 = 0` cho worker đã trích dẫn đúng ⇒ `H` phản ánh đúng chất lượng thật |
| 2 | **Mục 2 — Coverage Scope Batch** | Scope dạng `<dir>#files=<path1>,<path2>,…>` (cap **≤5 file** VÀ **≤ ~13.900 byte**, gom theo thứ tự **giảm dần** kích thước, **mọi file nằm trong đúng một batch**) | File ở **root thư mục** và thư mục con đều được giao tới worker ⇒ **không còn bỏ sót** file chứa bug thật |
| 3 | **Mục 3 — pxVal false-rejection** | Token minh họa (`pxVal`) trong câu giải thích **không còn** bị coi là symbol citation | Finding thật (vd `analyzer-declare.ts:62`) **không còn** bị chặn vì một token ví dụ |
| 4 | **Mục 4 — Coordinator / QA polish** | (a) dòng `[REPORT LANGUAGE] VIETNAMESE …` chèn sau directive ở **cả 2** đường summary (blocking + async) ⇒ coordinator trả báo cáo **đúng ngôn ngữ yêu cầu**; (b) `firstCitation` bỏ dòng `[SYSTEM-CHECK…]`, ưu tiên dòng claim, loại citation phụ ⇒ coordinator **không còn** trích dẫn file sai; (c) hợp đồng QA runtime-check (guard path + bar 3 phần + `report FINDINGS: 0`) nằm trong **ROLE LENS** của `qa-agent` | Báo cáo cuối đúng ngôn ngữ; citation đúng file; QA không còn báo finding không chứng minh được |
| 5 | **Mục 5 — mem_search compaction (2 tầng)** | Tầng 1: kết quả `mem_search` > 4.000 char được **nén ngay** (giữ `ID:`/tiêu đề/`Source:` path; raw lưu vào **temp-KB LOCAL**, **không** mirror backend KB) · Tầng 2: `chat + mem ≤ safeThreshold` (≤5.500 ở tier 16K) | Worker 16K **ít bị tràn context** hơn; guard đếm đúng kích thước **sau** nén |

**Sửa regression phát hiện trong lúc verify (root cause, không hạ test):** một khối hợp đồng QA 449 char làm prompt `qa-agent` **8.773 > 8.400** char — vượt ngân sách **PINNED** của blueprint (`sa4e-445-12factors-16k.test.ts`, **không** nới/hạ) ⇒ cách sửa đúng gốc: **gộp** hợp đồng vào ROLE LENS + **bỏ clause trùng lặp** trong footer ⇒ đo lại: brief **2.981** char, tổng **8.383 ≤ 8.400** char.

**Sửa root cause LẦN 2 của bộ đo G2 (SM tự phát hiện khi review độc lập sau canonical gate):** `citesGolden` **thực thi bản naive** (`indexOf(base)` + so `start`), còn state-machine claim-aware đã viết nhưng là **dead code** (chưa được nối) ⇒ bản naive chỉ "đúng" với **đúng 1 text** của r2 (inventory ghi `WaitForText.ts:13-32`); nếu inventory ghi **đúng dòng 21** thì `FINDINGS: 0` bị tính là claim ⇒ **false positive tái phát đúng lỗi đo của r2**. Đã tách state-machine vào `scripts/scorecard/claim.mjs` và **nối thật** vào `citesGolden` (`session.mjs` re-export ⇒ **public path không đổi**, `metrics.mjs` không sửa); `declaredFindings` fallback đếm cả marker `FINDING:` **giữa dòng**. Bằng chứng: `g2-measurement-check` **38/38** · `g2-regression-proof` **4/4** (3 mutation đều FAIL) · `g2-e2e-probe` **9/9** (CLI thật trên session tổng hợp tái hiện r2) · AC-check **54/54**. **Thay đổi này KHÔNG nằm trong VSIX** (`scripts/`) ⇒ **không rebuild/reinstall**, SHA-256 VSIX + bundle **giữ nguyên**.

---

## 2. Giới hạn đã biết — Bug 3: tràn context window trên model 16K

> Theo `TARGET-AND-HEURISTIC-PLAN.md` → Pivot 3.2 mục 3. Đây là **residual đã biết**, **không phải sự cố mới**, và **không được hiểu là đã được vá**.

| Khía cạnh | Nội dung |
|-----------|----------|
| **Hiện tượng** | Khi model có cửa sổ ngữ cảnh **16.384 token**, một số lượt worker rất lớn có thể vượt cửa sổ ⇒ provider trả `400 exceed_context_size_error` |
| **Root cause** | **Giới hạn cứng của model**, không phải lỗi logic của extension |
| **Đã có 3 lớp phòng thủ trong extension** | (1) worker context preflight (trim ~85% `n_ctx`) · (2) headroom brake (70%) · (3) session-gateway learned-window — giảm tần suất, **không loại bỏ triệt để** |
| **Quyết định** | **DỪNG vá code** cho hạng mục này; ghi nhận giới hạn tại đây (Pivot 3.2 mục 3) ⇒ đây là **residual đã biết**, không phải sự cố mới |

**Khuyến nghị cho người dùng:**

1. Dùng model có cửa sổ ngữ cảnh lớn hơn cho scope rất lớn.
2. Hoặc thu hẹp scope/task để mỗi lượt vừa cửa sổ.
3. Nếu gặp `exceed_context_size_error`, chạy lại với scope nhỏ hơn.

---

## 3. Giới hạn / điểm còn biết khác

| # | Điểm còn biết | Ảnh hưởng | Ghi chú |
|---|----------------|-----------|---------|
| 1 | Câu tự nhắc model `"recall them with worker_findings_recall"` còn ở 3 file model-facing: `peer/verified-findings-table.ts`, `peer/envelope.ts`, `peer/peer-reply-compaction.ts` | **Không ảnh hưởng người dùng** — chỉ là hướng dẫn cho model | Ngoài phạm vi Vòng 2 |
| 2 | Số đo `scorecard-r2.json` là mốc của vòng UAT trước (`H = 38.34`, `ΔH = +5`, `recommendation = ROLLBACK`) | Chưa phản ánh lần phát hành này | Lần phát hành này **cần đo lại** (`scorecard-r3.json`) sau khi người dùng reload + chạy lại 4-Scope Golden Benchmark |
| 3 | Thư mục session của phiên r2 đã bị xoá khỏi đĩa ⇒ **không recompute được** `scorecard-r2.json` bằng harness mới | Chỉ có file `scorecard-r2.json` làm mốc so sánh | `scorecard-r0/r1/r2` giữ **byte-exact**, không regenerate/sửa |

---

## 4. Hướng dẫn nâng cấp

> VSIX **đã được cài tự động** (`kiro --install-extension … --force`). Các bước dưới là phần **bắt buộc** để phiên mới dùng đúng bundle v1.55.21.

| # | Bước | Vì sao bắt buộc |
|---|------|----------------|
| 1 | **`Developer: Reload Window`** | Extension host giữ bundle cũ trong RAM tới khi reload — không reload thì vẫn chạy code cũ |
| 2 | **`SDLC Agents: Clear All Chat History`** | Xoá lịch sử chat / engine / persisted state / transcript cũ để không lẫn kết quả của phiên trước |
| 3 | **Chạy lại tác vụ / benchmark** | Xác nhận hành vi mới trên phiên sạch (khung 4-Scope Golden Benchmark) |

Sau khi reload + clear history, chạy lại **4-Scope Golden Benchmark** rồi sinh `scorecard-r3.json` (không ghi đè `scorecard-r2.json`):

```
node scripts/uat-scorecard.mjs <coordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3
```

Prompt **4-Scope Golden Benchmark** (cố định):

```
/sm-agent phối hợp team review đúng 4 scope sau và tìm bug thật: e2e/src/screenplay/interactions, backend/src/modules/pega/expression, backend/src/modules/pega/semantic, e2e/src/screenplay/tasks
```

**Nếu cần quay lui (rollback):** cài lại file `.vsix` bản trước bằng `kiro --install-extension` (kèm `--force`), rồi thực hiện lại `Developer: Reload Window` và `SDLC Agents: Clear All Chat History`.

---

## 5. Bằng chứng verify

### 5.1 Số đo xác minh (đo thật, Vòng 2.5)

| Hạng mục | Kết quả |
|----------|---------|
| Typecheck extension (`tsc`) | **0 lỗi** |
| Typecheck backend (`tsc`) | **0 lỗi** |
| Targeted vitest | **60 file / 379 test PASS** |
| Full vitest | **727 file / 5.667 pass / 2 skip / 0 fail** (586,80 s) |
| Size gate (≤200 dòng/file, ≤20 dòng/hàm) | **0 vi phạm** / 111 file đã đụng |
| Marker check (bundle `out/extension.js`) | **17/17** (repo + installed) |
| Fix-marker check | **12/12** (repo + installed) |
| Mutation residue | **0** |
| Dead export | **0** |
| Fix-real wiring | **53/53** |
| AC-check Vòng 2.5 — source (SM tự viết) | **54/54** (sau lần sửa root cause #2: M1.1/M1.2 chuyển sang contract runtime + thêm M1.12/M1.13 chống dead code) |
| AC-check Vòng 2.5 — runtime (vitest, SM tự viết) | **31/31** |
| G2 measurement check / revert-proof / end-to-end probe | **38/38** · **4/4** · **9/9** |
| `gates-latest.json` | UTF-8 **không BOM**, `sizeViolations = 0` |

### 5.2 Artifact đã phát hành (Vòng 2.5)

| Artifact | Kích thước | SHA-256 |
|----------|-----------|---------|
| `extension/sdlc-agents-4-enterprise-1.55.21.vsix` | 9.861.081 byte (698 file) | `E3E0E8F605200EA57D45F7FB794ADDAEEC2C7B56C2F99768DB693547028FACCE` |
| `out/extension.js` (bundle) | 22.104.992 byte | `3B6A0B5A1B59C3D2677643302C1FF90B873E834319ADE1DBBE9CF27C43377242` |

> Bundle `out/extension.js`: **repo = bản đã cài trong Kiro, byte-exact** (cùng SHA-256).

### 5.3 Đường dẫn bằng chứng trong workspace

| Nội dung | Đường dẫn |
|----------|-----------|
| I1 evidence — gates | `documents/SA4E-445/scorecards/gates-latest.json` |
| Log Tầng 1 full run | `documents/SA4E-445/evidence/tier1/full-vitest.log` · `targeted-vitest.log` · `touched.txt` |
| AC-check Vòng 2.5 (52/52 assertion đọc source thật) | `documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs` |
| G2 measurement check + revert-proof | `documents/SA4E-445/evidence/tier1/g2-measurement-check.cjs` · `g2-regression-proof.cjs` |
| Size-gate listfile Vòng 2.5 | `documents/SA4E-445/evidence/tier1/touched-vong25-lane1.txt` · `touched-vong25-lane4-5.txt` |
| AC-check Vòng 2 (42/42 assertion đọc source thật) | `documents/SA4E-445/evidence/tier1/ac-check-vong2.cjs` |
| Lane F equivalence check (24/24) | `documents/SA4E-445/evidence/tier1/laneF-equivalence-check.cjs` |
| Recheck I2 phiên r1 | `documents/SA4E-445/evidence/tier1/sm-verify-r1-i2-recheck-postgates.json` |
| RUN-LOG #127 (Vòng 2) · #128 (Vòng 2.5) | `documents/SA4E-445/RUN-LOG.md` |
| Trạng thái ticket | `documents/SA4E-445/STATUS.json` |

---

## 6. Addendum — Vòng 2.5: vá 4 + gói chốt cuối (2026-12-05)

Bản vá này đi sau **UAT live thật** (session coordinator `979fa5f4`) và sau **vòng sửa #2 của bộ đo G2**. Nó **giữ nguyên** toàn bộ phần đã đạt của Vòng 2.5 (G2 harness · Scope Batch lõi · verified-findings-block + QA role lens) và chỉ vá **4 điểm** + **3 bug hạ tầng**.

### 6.1 Thay đổi (theo góc nhìn người dùng)

| # | Nhóm | Thay đổi | Ảnh hưởng người dùng |
|---|------|----------|-----------------------|
| 1 | **mem_search compaction 2 tầng (động)** | Kết quả `mem_search` **chỉ** bị nén khi `chat + mem` **vượt** ngân sách an toàn của tier (≤ 5.500 token ở model 16K); **≤** ngưỡng thì giữ **100%** nội dung. Khi vượt: raw được lưu vào **temp-KB local** (không mirror backend KB), bản nén giữ tối thiểu **ID + tiêu đề + source**. Thứ tự áp dụng: **(1)** nén mem → **(2)** nếu vẫn vượt thì mới evict chat cũ (payload mem được **miễn trừ**) → **(3)** chỉ khi chat đã tối thiểu mới nén chặt/drop tombstone mem (không bao giờ trả rỗng) | Worker 16K **ít bị cắt nội dung** oan; khi đã nén thì **vẫn tra cứu lại được** entry đã nén qua `ID`/`source` |
| 2 | **Ngôn ngữ chốt ở CUỐI CÙNG báo cáo** | Dòng yêu cầu viết báo cáo **bằng tiếng Việt** được đặt ở **dòng cuối cùng** của summary (cả đường blocking và async), kèm ràng buộc: scope `STATUS: NO FINDINGS` là **đã review sạch** ⇒ **tuyệt đối không** đưa vào mục `GAPS` (chỉ `GAP / UNVERIFIED / DEAD` mới vào `GAPS`) | Báo cáo cuối **luôn đúng ngôn ngữ yêu cầu**; mục `GAPS` không còn chứa scope đã review sạch |
| 3 | **Format scope gọn** | Scope dạng batch (`<dir>#files=…`) được **parse** trước khi đưa vào task ⇒ không còn chuỗi thô kiểu `dir#files=dir/A.ts,…/` và không còn dấu `/` thừa sau `.ts` (kể cả scope 1 file) | Task của worker **đọc được**, không nhiễu chuỗi kỹ thuật |
| 4 | **finding-citations** | Phân tích ví dụ (`Handles user input.` …) **không còn** nuốt nhầm dòng claim kế tiếp; ranh giới câu không còn bị cắt ở dấu chất viết tắt (`e.g.` / `i.e.` / `etc.` / `vs.` / `cf.`) | Finding thật **không còn** bị hạ vì một câu ví dụ vô hại |
| 5 | **Bug 1 — citation false-negative** | Tên file có **hậu tố hợp lệ** (`shape.pyFlowActionName`) không còn bị cắt thành `*.py`; symbol dạng `Owner.member` được chấp nhận khi file trích dẫn thực sự khai báo cả hai phần; file trùng tên (`types.ts`) được **resolve theo thư mục cha** của file đã đọc trong cùng finding | Finding hợp lệ **không còn** bị hạ với lý do "not found" giả |
| 6 | **Bug 2 — VERIFIED dán nhãm** | Verifier bị host đánh `UNVERIFIED` / `verified:false` **không còn** được công bố là VERIFIED; verifier **bác bỏ** finding (REFUTED) nhưng vẫn ghi `FINDINGS: 1` **không còn** bị coi là VERIFIED; phần "chi tiết findings" **ưu tiên** entry có finding/verdict, entry `FINDINGS: 0` được rút gọn ≤ 300 char và **bỏ qua** (không cắt cả khối) khi không còn chỗ | Báo cáo chỉ gọi **VERIFIED** khi thật sự được verifier xác nhận; scope có finding **không bị bịt** bởi các scope sạch |
| 7 | **Bug 3 — role affinity** | `dev-agent` nhận **production source paths** (`src`, `backend`, `extension`, `modules`, `services`, `engine`, `expression`, `semantic`, `parser`, `evaluator`, `analyzer`, `operators`) và **tránh** test/e2e; `qa-agent` nhận test/e2e/spec/features/screenplay; scope **batch** được bóc hậu tố `#files=` trước khi chấm điểm; token chung (`src`, `backend`, …) tính **1 điểm**, khi hoà điểm thì role có **domain hit** thắng (`backend/src/auth` → security-agent, `extension/src/chat-panel` → dev-agent) | **Code production không còn bị giao cho QA** và **auth không còn bị cướp** bởi dev-agent |

### 6.2 Ba hồi quy đã sửa (root cause, không hạ/skip test)

| Hồi quy | Root cause | Cách sửa |
|---------|-----------|----------|
| Evict chat không còn chạy đúng lúc | Bản vá 4 đầu chuyển trigger evict chat từ **75%** `historyBudgetTokens` sang **100%** `safe` **và** đổi estimator `chars/3` → `chars/4` ⇒ transcript 615–700 token **không** vượt ngưỡng ⇒ **2 test ghim FAIL** | Bước mem dùng ngưỡng `safe`; bước chat **giữ** trigger 75% (quyết định bên trong `evictToolResultsByScore`) và ngân sách đo **tổng** transcript; bước tombstone theo `safe`. Đường P0 dùng `chars/4` ở **cả** Tầng 1 + Tầng 2; phần eviction bên trong vẫn `chars/3` (thận trọng) |
| QA role lens mất 2 câu ghim | Câu nén wording của vá 4 làm mất `the exact trigger` + `the observable wrong behaviour` (test `replay-coordinator-polish` MỤC 4-8 FAIL) | **Khôi phục đủ 2 câu** và **bù chi phí ký tự** bằng cách nén `Find`/`Read first` của role lens ⇒ ngân sách prompt leaf 16K đo lại: **tổng 8.386 ≤ 8.400 char** |
| 2 vi phạm size gate | File test cũ (`auto-delegate.test.ts`, 322 dòng) đã vi phạm từ trước nhưng nay được đưa vào danh sách "đã đụng" ⇒ bắt buộc tuân thủ ≤200 dòng/file, ≤20 dòng/hàm | `delegation-verifier-spec.ts`: tách task text ra helper `verifierTask()`; `auto-delegate.test.ts`: **tách 3 file** (`auto-delegate.test.ts` / `-scopes.test.ts` / `-report.test.ts`) — **không** hạ/skip test |

### 6.3 Giới hạn đã biết — không đổi

Bug 3 (**tràn context window trên model 16K**) vẫn là **residual**: giới hạn cứng của model, **không** vá code (Pivot 3.2 mục 3). Xem Mục 2.

### 6.4 Bằng chứng verify (đo thật, canonical gate `verify-tier1.ps1 -Version 1.55.21`)

| Hạng mục | Kết quả |
|----------|---------|
| Typecheck extension / backend | **0 lỗi / 0 lỗi** |
| Targeted vitest | **60 file / 379 test PASS** |
| Full vitest | **734 file / 5.702 pass / 2 skip / 0 fail** |
| Size gate (≤200 dòng/file, ≤20 dòng/hàm) | **0 vi phạm** / 36 file đã đụng |
| Marker / fix-marker / mutation residue | **17/17** · **12/12** · **0** |
| Dead export / fix-real wiring | **0** · **53/53** |
| AC-check source (SM tự viết) | **65/65 PASS** (thêm 10 assertion hợp đồng 2 tầng + thứ tự 3 bước) |
| G2 measurement check / revert-proof | **38/38** · **4/4** |
| Replay mới (bug 1/2/3) + mutation proof | **13/13 PASS** · hành vi pre-fix ⇒ **3/3 suite FAIL** ⇒ chứng minh test phân biệt được hành vi |
| `gates-latest.json` | UTF-8 **không BOM**, `sizeViolations = 0`, `testFailed = 0` |

### 6.5 Artifact đã phát hành (vá 4 + gói chốt cuối)

| Artifact | Kích thước | SHA-256 |
|----------|-----------|---------|
| `extension/sdlc-agents-4-enterprise-1.55.21.vsix` | 9.862.928 byte | `82272EFD394F832A73D6CA44665C3EA386DC59DF1D0B1C4C7E854680DAA8BF1C` (đã **build lại** sau follow-up §7 — hash VSIX đổi vì zip chứa timestamp; **bundle `out/extension.js` không đổi**) |
| `out/extension.js` (bundle) | 22.110.972 byte | `1774695D6F5DFC1D0B13A7933A1F555EB23D17D03263D570C57E619C6225355F` |

> Bundle `out/extension.js`: **repo = bản đã cài trong Kiro, byte-exact** (cùng SHA-256).

### 6.6 Sau khi nâng cấp — cách đo lại

1. `Developer: Reload Window`
2. Lệnh **"SDLC Agents: Clear All Chat History"**
3. Chạy lại **4-Scope Golden Benchmark** (8–10 phút)
4. `node scripts/uat-scorecard.mjs <newCoordTabId> --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3`

Kết quả ghi vào `documents/SA4E-445/scorecards/scorecard-r3.json` — **KHÔNG** đè `scorecard-r0/r1/r2` (đã chốt, giữ byte-exact). Kỳ vọng: `G2` **không còn 0 giả** · `G3 d = 0` · `I1/I2/I3` giữ **OK** ⇒ **ΔH ≤ 0**.

---

## 7. Addendum — Follow-up vá 4: rò rác test fixture vào repo (2026-12-05)

Sau khi phát hành vá 4, **3 file rác** đã xoá (theo yêu cầu P2 #3) **tái xuất hiện** trong `extension/src/__tests__/` ngay sau lần chạy full vitest của canonical gate ⇒ test đang **rò fixture vào repo** (và vào VSIX đã đóng gói).

### 7.1 Root cause (3 tầng)

| # | Nguyên nhân | Hệ quả |
|---|-------------|--------|
| 1 | Fixture `TMP_DIR` nằm **TRONG source tree** (`__dirname/.tmp-local-tools`) | Mỗi lần chạy test lại ghi fixture vào `src/` |
| 2 | `backend-local-tools.symlink.test.ts` **return sớm** khi OS không cho tạo symlink/junction ⇒ bỏ qua cleanup | File "outside" (`secret.md`) nằm **ngay trong repo** |
| 3 | `provider.test.ts` + `envelopes.test.ts` **không có** `afterAll` cleanup | `parity.txt` / `int2*` / `sec01*` / `it09*` lọt |

### 7.2 Cách sửa (đúng gốc — **không** hạ/skip test)

| Hạng mục | Thay đổi |
|----------|----------|
| Vị trí temp root | `backend-local-tools.fixtures.ts`: `TMP_DIR` **chuyển ra khỏi `src/`** → `extension/.tmp-local-tools-<pid>` (per-pid, không đụng nhau khi vitest chạy song song) + 2 helper `ensureTmpDir()` / `cleanTmpDir()` |
| Ràng buộc workspace | Lần 1 thử `os.tmpdir()` ⇒ **3 test FAIL** vì `PathResolver` chỉ resolve path **TRONG workspace** ⇒ phải giữ temp root **trong workspace nhưng ngoài `src/`** |
| Suite symlink | Thư mục "outside" → `os.tmpdir()` (mkdtemp) + dọn trong `finally` + **dọn cả khi tạo link thất bại** (graceful-skip path không để lại gì) + tách helper `expectSymlinkBehaviour()` |
| Suite provider | Thêm `afterAll` cleanup |
| Suite envelopes | Cleanup ở **cấp FILE** (file có **2 describe**, suite thứ 2 tạo lại temp root ⇒ cleanup cấp `describe` chạy quá sớm ⇒ rò) |
| Tách test (size gate) | `it` T-SEC01 (28 dòng) → file mới `backend-local-tools.containment.test.ts` — **assertion giữ nguyên**, chỉ đổi chỗ |
| `.gitignore` | Thêm `extension/.tmp-local-tools-*/` |

### 7.3 Bằng chứng verify (đo lại trên trạng thái cuối)

| Hạng mục | Kết quả |
|----------|---------|
| 6 suite liên quan | **44/44 PASS** · residue **rỗng** (cả `extension/` lẫn `extension/src/__tests__/`) |
| Typecheck extension / backend | **0 lỗi / 0 lỗi** |
| Full vitest | **735 file / 5702 pass / 0 fail** |
| Size gate | **0 vi phạm** / 41 file đã đụng (≤200 dòng/file, ≤20 dòng/hàm) |
| Canonical gate | `verify-tier1.ps1 -Version 1.55.21` (KHÔNG `-SkipBuild`, KHÔNG `-SkipFullVitest`) ⇒ **GATE_FAIL=0** |
| `gates-latest.json` | `generatedAt=2026-12-05T12:31:09Z` · `testFailed=0` · UTF-8 **không BOM** |

> **Lưu ý:** bản vá này **không** đụng công thức H/BENCH, **không** đụng `BENCH.scopes`, **không** gỡ `mem_search`, **không** hạ/skip test. Số đo đã chốt (`scorecard-r0/r1/r2`) **không đổi**; lần đo tiếp theo vẫn ghi `scorecard-r3.json`.

## 8. Addendum — Vòng 2.5: vá **4 bug ẩn** do user review phát hiện (2026-12-05)

Bản vá này **chỉ** sửa **đúng 4 mục** user liệt kê (scope lock) — **KHÔNG** mở rộng tính năng, **KHÔNG** đụng công thức H/BENCH, `BENCH.scopes`, `mem_search`, hay bất kỳ test nào.

### 8.1 Bốn bug và nguyên nhân gốc

| # | Mức | Hiện tượng | Nguyên nhân gốc |
|---|-----|-----------|-----------------|
| 1 | P1 | `mem_search` lần 2 trong **cùng 1 turn** làm context vượt headroom (8.500 tok trên tier 5.500 tok) ⇒ `TOKEN_HEADROOM_REACHED` **trước khi** transcript compaction kịp chạy | Ngưỡng compaction đo **CHAT** (cố ý bỏ qua mem payload) ⇒ payload #1 **đã nằm trong transcript** là **vô hình** với payload #2 ⇒ **cả hai** giữ raw |
| 2 | P1 | Worker vẫn thấy scope dạng kỹ thuật `#files=…` trong prompt | `scopeTaskText` (plan) đã sạch nhưng prompt thật do `buildWorkerTask` / `buildRetryTask` in **scope raw** ⇒ fix trước sửa **một nhánh không đến prompt** (dead-wired) |
| 3 | P1 | Scope `REFUTED` bị đổi thành `VERIFIED`; verifier bác bỏ file bịa mà kết `FINDINGS: 1` không bao giờ `REFUTED` | Regex verdict match **`/i`** ⇒ prose *"I confirmed via read_code_block"* bị đọc là verdict; `CORRECTED` không được tính; `isRefutedReport` **đòi** sentinel `FINDINGS: 0` |
| 4 | P2 | `types.ts:9999` (file thật chỉ **57 dòng**) **PASS** như `VERIFIED` | `checkFiles` resolve bare name qua `resolveSiblingFile`, nhưng `checkLineBounds` / `checkLineContent` chỉ dùng `resolveCitedFile` (trả `null` khi trùng nhiều folder) ⇒ **skip citation** ⇒ không có check nào bắt được |

### 8.2 Cách sửa (đúng gốc)

| Bug | Thay đổi |
|-----|---------|
| 1 | `mem-search-chat-tokens.ts:55` thêm `transcriptTokensOfMessages()` (chat **+** mem payload đang giữ raw) · module mới `session-host/tool-feedback-headroom.ts` (`ContextHeadroom`: `lastContextTokens` + `inTurnAddedTokens` + `resultTokensOf()` đo **post-patch**) · `tool-feedback-extension.ts:16,95,110,118,170,173` ⇒ ngưỡng `lastContextTokens + inTurnAddedTokens + resultTokens ≤ safeThreshold` |
| 2 | `delegation-scopes-plan.ts:55` export `formatScopeLabel()` (base dir + **basename**, không `#files=`, không `/` sau `.ts`) · `delegation-specs.ts:38` (`buildWorkerTask`) + `:119,124` (`retryScopeLabel` / `buildRetryTask`) ⇒ **`spec.scope` giữ nguyên scope gốc** (không gãy ownership / registry key) |
| 3 | `worker-findings-status-states.ts:66-96` — token **CHỈ IN HOA** + `refutedByBody = hasREFUTED && !hasCONFIRMED && !hasCORRECTED` · module mới `peer/finding-verify-verdict.ts` (`isRefutedReport` **không** đòi `FINDINGS: 0`; `declaresNoFindings`) · `finding-verify-run.ts` dùng module chung |
| 4 | Module mới `peer/finding-cite-path.ts` (`resolveCiteAbs(root, rel, siblings)`: direct → sibling fallback) · `finding-line-content.ts:154,172` (`checkLineContent` / `checkLineBounds` nhận `siblings`) · `finding-verify-run.ts:156,165` (`checkBounds` / `checkContent` nhận `existing`) |

### 8.3 Bằng chứng verify (đo lại trên trạng thái cuối)

| Hạng mục | Kết quả |
|----------|---------|
| 4 nhóm replay test mới | **4 file / 11 test PASS** (`…-replay-fix1-headroom` · `…-fix2-scope-wiring` · `…-fix3-verdict-tokens` · `…-fix4-sibling-lines`) |
| Mutation proof (revert từng fix ⇒ test phải FAIL) | **7/7 PROVEN** (script: `evidence/tier1/mutation-proof-vong25-bug-an.mjs`) |
| Targeted vitest | **76 file / 474 test PASS** (canonical gate đã thêm filter `sa4e-445-uat-vong25*` ⇒ 16 suite Vòng 2.5 + 4 suite `fix1..fix4` nằm trong targeted **tường minh**) |
| Typecheck extension / backend | **0 lỗi / 0 lỗi** |
| Full vitest | **739 file / 5713 pass + 2 skip / 0 fail** |
| Size gate | **0 vi phạm** / 143 file đã đụng (≤200 dòng/file, ≤20 dòng/hàm) |
| G2 measurement / regression proof | **38/38 PASS** · **4/4 PASS** |
| AC-check (source, do SM tự viết) | **65/65 PASS** |
| Canonical gate | `verify-tier1.ps1 -Version 1.55.21` (KHÔNG `-SkipBuild`, KHÔNG `-SkipFullVitest`, chạy **3 lần** ⇒ build deterministic) ⇒ **GATE_FAIL=0** |
| `gates-latest.json` | `generatedAt=2026-12-05T15:25:25Z` · `testFailed=0` · UTF-8 **không BOM** |
| VSIX | `sdlc-agents-4-enterprise-1.55.21.vsix` · 9.863.388 byte · SHA-256 `16C433B2FB195B5C72BA84E64557E49F3657DAE232A333682D6551C4CF132357` · 698 entry, **không** file rác (hash **ZIP** đổi mỗi lần đóng gói vì timestamp ⇒ mã bào chứng **chuẩn** là hash **bundle** bên dưới) |
| Bundle `out/extension.js` | repo = installed = SHA-256 `B816331AFC22793E9B533F9814762D78A5163A7E61B4F2D9DBBFD04F7A08578E` (22.112.172 byte, **byte-exact**) — **khác** hash cũ `1774695D6F5DFC1D…` |

> **Lưu ý:** bản vá này **không** đụng công thức H/BENCH, **không** đụng `BENCH.scopes`, **không** gỡ `mem_search`, **không** hạ/skip test. Số đo đã chốt (`scorecard-r0/r1/r2`) **không đổi**; lần đo tiếp theo vẫn ghi `scorecard-r3.json`. **Bug 3 (tràn context trên model 16K)** là giới hạn của model, **không** vá code — xem §2.

---

## 9. Addendum — Gói 4 lỗi hạ tầng P0/P1 (live `9b9af7b5`) + **Real-LLM E2E Pre-UAT Gate** (2026-12-06)

Gói này gồm **2 phần** và **không** đổi công thức `H`/`BENCH`, **không** đụng `BENCH.scopes`, **không** gỡ `mem_search`, **không** hard-cap tĩnh, **không** hạ/skip test:

- **(A) 4 lỗi hạ tầng** tìm được trong session live `9b9af7b5` (4 scope, 12 lượt recall bị đốt, `G1 = 0`, `I3 = VIOLATED`);
- **(B) bộ Real-LLM E2E Pre-UAT Gate** — preflight **fail-loud** + runner headless + anti-cheat + hard gate + wiring test Tầng 1.5, chạy thật trên LLM local + `code-intel` MCP thật.

### 9.1 (A) 4 lỗi hạ tầng — hiện tượng / nguyên nhân gốc / cách sửa

| # | Mức | Hiện tượng | Nguyên nhân gốc | Cách sửa (đúng gốc) |
|---|-----|-----------|-----------------|----------------------|
| 1 | **P0** | 3 batch cùng scope `expression` sinh **cùng** `source` ⇒ `mem_ingest` **ghi đè** entry cũ ⇒ mất bài + `ROUND CONFLICT` giả | `source` của KB được cắt còn **60 ký tự** ⇒ 2 batch cùng scope không thể phân biệt | `peer/worker-findings-kb-store-entry.ts:48` `scopeSuffix()` + `peer/worker-findings-local-copy.ts` (`scopeNeedsHash` / `scopeHash` / `workerDiscriminator`) ⇒ suffix **ổn định** (hash 8 hex của `rawScope` **đầy đủ** + discriminator của worker) khi scope có `#files=` **hoặc** dài > 60 **hoặc** có `workerTabId`; scope ngắn không `workerTabId` giữ nguyên format cũ |
| 2 | **P0** | `mem_get` throw (`TypeError: fetch failed`) ⇒ **mọi** entry chết ⇒ `NO RELEVANT FINDINGS`, đốt **12/12** lượt recall rồi panic — dù **13 file `.md`** còn nguyên ở `e.localPath` | `loadBody` gọi `mem_get` **không** bọc try/catch ⇒ một lỗi transport làm hỏng **toàn bộ** recall | `peer/worker-findings-recall-body.ts:56` `loadBody` — cache → `mem_get` (try/catch) → **bản local** (`readLocalBody`) + `setCachedBody` ⇒ KB đang rớt **không** bị gọi lại; chỉ khi **cả hai** hỏng mới thành gap (message giữ nguyên: *"system issue, NOT a missing finding"*) |
| 3 | **P0** | Leaf prompt dài 69,4 KB ⇒ `400 exceed_context_size_error (16384)` ngay **turn 0** ⇒ worker B chết vì `isNew = false` (race) | Executor không học được `nCtx` **thật** của provider ⇒ rebuild lại với **cùng** window sai | `peer/session-gateway-executor.ts:88` `retryAfterSelfHeal` — lưu `builtNCtx` + `selfHealed`; khi `learnNCtx` cho `learned` nhỏ hơn (hoặc `isNew`) thì rebuild + retry **1 lần**; lần 2 vẫn tràn ⇒ **rethrow** (không vòng lặp vô hạn) + `recoverFromContextOverflow` gọi `learnNCtx(providerId, modelId, errMessage)` |
| 4 | **P1** | 2 finding thật (`analyzer-declare.ts:23-26`, `verifiedCount: 2`) bị đánh dấu `fabricated` ⇒ `verified: false` + `STATUS: GAP` | (a) `anchorsOf` coi **mọi** inline backtick là anchor ⇒ ví dụ minh hoạ `(e.g. \`#a + #b + #a\`)` không tồn tại trong file ⇒ check fail; (b) `applyVerifyFields` **ghi đè** `verified` bằng verdict của check **dòng** (mềm) | `peer/source-matcher.ts:138` `EXAMPLE_INTRO_NEAR_RE` (lookback **20 ký tự**, chỉ dạng **đóng**) + `:150` `anchorsOf` bỏ qua span ví dụ + `fencedAnchors` giữ **dòng code hợp lệ** trong fenced block (bỏ tiền tố `^\s*\d+:\s*`) · `peer/worker-findings-verify-keep.ts:43` `keepVerified` — giữ `verified: true` khi `verifiedCount > 0` **và** không `unstructured-fallback`/INCOMPLETE SYNTHESIS **và** không gap **và** chỉ check fail có kind `'line'` |

> **Khớp nhất quán KK4:** `withVerifyCheck` dùng **CÙNG** quyết định `keep` ⇒ báo cáo `.md` **không** mang marker `[SYSTEM-CHECK UNVERIFIED]` khi row giữ `verified: true`.

### 9.2 (B) Real-LLM E2E Pre-UAT Gate — 4 thành phần

| # | Thành phần | File | Việc |
|---|-----------|------|------|
| 1 | **Preflight (fail-loud)** | `scripts/uat/live-e2e-preflight.mjs` · `live-e2e-probe.mjs` · `live-e2e-config.mjs` | 4 điều kiện **FAIL LOUD** (exit 1), **không** fallback stub/mock: (1) LLM thật — `GET <baseUrl>/models` HTTP 200 **và** model phải **loaded**; (2) MCP thật — JSON-RPC `initialize` + `tools/list` (≥ 1 tool, có `mem_search`/`mem_ingest`) + probe `mem_get`; (3) bundle hygiene khi `--check-vsix` (SHA-256 `extension/out/extension.js` repo **==** installed); (4) bảng tổng `LLM URL` · `modelId` · `MCP URL` · `toolCount` · `bundleSha` |
| 2 | **Runner headless** | `scripts/uat/tier2-live-llm-e2e.mjs` · `extension/src/pi-workflow/live-e2e/*` · `extension/vitest.live-e2e.config.ts` | Khởi tạo **trực tiếp** production `PiWorkflowAdapter` + `McpBridge` thật (KHÔNG mock LLM/McpBridge/peer/worker/KB/recall) · `--mode smoke` (2 scope) \| `--mode full` (4-scope golden) · cờ `--prev` · `--tag` · `--out` · `--timeout-min` (12 smoke / 30 full; quá giờ ⇒ abort sạch exit 1) · session mới `coordTabId` UUID trong `.pi/sessions/<coordTabId>/` · **progress log live** (worker spawn/finish, `kbId`, `mem_search` compacted, lỗi `400`/`500`/`fetch failed`, thời gian từng phase) |
| 3 | **Gate** | `scripts/uat/live-e2e-gate.mjs` · `live-e2e-gate-checks.mjs` | **Anti-cheat** (`duration ≥ 10s` · tokens > 0 từ `usage.totalTokens` · ≥ 2 transcript worker **của run này** · coordinator tìm thấy) ⇒ nếu không ⇒ `FAIL: NOT A REAL LLM RUN` · **Hard gate 100%** (`G1 === 100` · `I1/I2/I3 === OK` · `hardViolations === 0` · 0 cold-start `400 exceed_context_size_error` turn 0 · 0 `kbId` trùng · 0 recall fail bỏ qua `localPath` tồn tại · 0 env chết) ⇒ env chết ⇒ nhãn `INVALID-ENV` exit 2 · **Regression** (chỉ `full` + `--prev`: `ΔH ≤ +2`; `G4 ≥ 85%` hoặc không tụt > 10 điểm) · exit **0** = READY FOR USER UAT · **1** = CODE FAIL · **2** = ENV INVALID |
| 4 | **Tầng 1.5 wiring test** | `extension/src/pi-workflow/__tests__/sa4e-445-pipeline-wiring.test.ts` + `helpers/sa4e-445-wiring-fixtures.ts` | **0 LLM**, < 5 s, **không** mock nội bộ giữa các module: (a) `buildInitialSpecs` (`#files=…`) ⇒ `spec.task` không chứa `#files=` + 3 batch cùng module ⇒ 3 `source` khác nhau; (b) `ingestWorkerFindings` (verifiedCount = 2 + prose `(e.g. '#a + #b + #a')` + fenced code thật) ⇒ `verified === true`, không GAP; (c) `recallWorkerFindings` khi `mem_get` throw `TypeError('fetch failed')` ⇒ fallback `e.localPath` trả đúng nội dung; (d) 2 `PeerSessionExecutor` song song bị `400 exceed_context_size_error (16384)` ⇒ cả 2 self-heal rebuild + retry thành công 1 lần |

**2 root cause mới tìm được khi chạy thật (đã sửa đúng gốc):**

| # | Root cause | Sửa |
|---|-----------|-----|
| A | Production nạp provider bằng **lazy CJS `require("./openai-provider")`** ⇒ chỉ resolve được trong bundle esbuild CJS, **THROW** dưới ESM (vitest / unbundled) ⇒ E2E không tạo được provider | `extension/src/mcp/providers/index.ts:19-22` — **static ESM import** (logic không đổi; `onnxruntime-node` vẫn lazy dynamic import) |
| B | `session-host/peer-approval.ts` resolve brief LLM bằng `require(...)` **trong try/catch fail-open** ⇒ lỗi module-resolution bị **nuốt** ⇒ brief LLM âm thầm `undefined` ⇒ persona **không nén** ⇒ rủi ro `400` turn 0 | `extension/src/pi-workflow/session-host/peer-approval.ts:21` — **static ESM import** (fail-open vẫn giữ cho provider thật sự không resolve) |

### 9.3 Giới hạn đã biết của gói này

- **Bug 3 (tràn context trên model 16K)** vẫn là **giới hạn của model**, **không** vá code — xem §2. Bản vá của gói này chỉ làm worker **tự học** `nCtx` thật và retry **1 lần**.
- **`G3` (Golden Bug Recall) = 0 trong smoke** là **kết quả thật của model**, **không** phải lỗi harness: smoke chỉ phủ 2 scope (`interactions`, `tasks`) còn 2 scope (`expression`, `semantic`) không có worker ⇒ `metScopes = 0/4`. `G2 = 0` vì worker của model 8B **không claim** đúng golden bug ở scope `interactions` (`golden bug bị mất ở host check`).
- **Anti-cheat không chấp nhận run cũ**: transcript của mọi run trước nằm chung `.pi/sessions/` ⇒ gate **chỉ** tính worker mang needle `from coordinator tab: <coordTabId>` và coordinator mang marker `[AUTO-DELEGATION]`.
- **Model dùng cho E2E**: `prism-ml/Bonsai-8B-gguf:Q1_0` trên llama.cpp server (`http://127.0.0.1:1234/v1`, `nCtx = 8960`). Đây **không** phải LM Studio native REST (`/api/v0/models` → 404).
- **Windows**: script phải spawn **`pwsh`** (PowerShell 7), không phải `powershell` — `powershell.exe` kế thừa `PSModulePath` của pwsh 7 nên `Get-FileHash` không autoload được ⇒ `deploy-verify` fail.

---

## 10. Bằng chứng verify của gói Pre-UAT Gate (đo thật)

### 10.1 Independent audit (read-only) — 3 lỗi P0 gây **false PASS**

Một subagent `dev-agent` audit **read-only** (không sửa file, không chạy test) toàn bộ gate và đọc artifact thật (`.pi/sessions/**`, `documents/SA4E-445/scorecards/**`) đã phát hiện gate **chưa an toàn** để ra verdict Pre-UAT:

| # | Mức | Lỗi | Bằng chứng thật | Hậu quả |
|---|-----|-----|------------------|----------|
| **P0‑1** | P0 | Regex recall của gate (`/RECALL ERROR\|system issue, NOT a missing finding/`) **không khớp** dạng production `#<kbId>: recall failed (<reason>)`; regex lấy id (`/\[#(\d+)/`) cũng không khớp | `.pi/sessions/2026-12-05T13-26-44-631Z_*.jsonl:7` chứa **12 gap** `#653486/#653498/#653514/#653585/#653608/#653616: recall failed (TypeError: fetch failed)`; grep toàn bộ transcript cho `RECALL ERROR\|NOT a missing finding` ⇒ **0 match** | Run mà **mọi** lượt recall đều fail vẫn in **"0 recall failures"** ⇒ READY FOR USER UAT **sai** |
| **P0‑2** | P0 | `loadIndexRows` trả `[]` khi index thiếu/hỏng ⇒ tiêu chí KB + RC tự biến thành **"0"**; hard gate không có tiêu chí "rows > 0" | — | Run **không có finding nào** vẫn có thể xanh |
| **P0‑3** | P0 | `countColdStartOverflows(workers)` — **không** soi transcript coordinator | Transcript `2026-12-05T13-23-19-252Z_*.jsonl` có overflow cold‑start `45104 > 16384` + `500 proxy error` + overflow `45750 > 16384`, **không** assistant thành công nào sau đó | Coordinator tràn context / chết env ở turn 0 vẫn ⇒ CS=0 · ENV=0 ⇒ **false PASS** |

Ngoài ra: **P1‑1** env death chỉ quét assistant ⇒ chết KB/MCP bị phán `CODE FAIL` thay vì `INVALID-ENV`; **P1‑2** preflight "model LOADED" **bỏ qua** khi server không báo load‑state; **P1‑3** runner preflight fail trả **2** (contract: 1) + không kiểm condition 4 (bundle); **P1‑4** `--timeout-min` không validate (`NaN` ⇒ chết ngay). **P2**: 9 mục robustness/minh bạch (mkdir thư mục output, nhóm REGRESSION biến mất khi skip, fallback MCP hardcode, watcher lẫn run cũ, probe `mem_get` id 0, recovery coi `aborted` là đã hồi phục, duplicate kbId báo nhầm, pattern lệch giữa progress và gate, hard gate chưa kiểm G2/G3/G4).

### 10.2 Cách sửa (đúng gốc — **không** hạ/skip test, **không** đổi công thức H/BENCH)

| # | Lỗi | Cách sửa |
|---|-----|---------|
| P0‑1 | Module mới `scripts/uat/live-e2e-error-patterns.mjs` (pattern **dùng chung** cho gate + progress log) + `scripts/uat/live-e2e-recall-check.mjs`: `recallFailureHits` nhận **3** dạng production (`/#(\d+): recall failed/i` · `/\[#(\d+)[^\]]*\]/` · `/kbId=(\d+)/i`); `recallFailuresIgnoringLocal` ⇒ vi phạm khi local copy **tồn tại**; **kbId không resolve ⇒ vi phạm (fail-loud)** |
| P0‑2 | `loadIndexRows` **throw** khi index thiếu/hỏng (gate dừng với lý do cụ thể) + tiêu chí hard gate mới **IDX** — *index đọc được và khác rỗng* |
| P0‑3 | Module mới `scripts/uat/live-e2e-run-scope.mjs`: scope theo **cửa sổ chạy** (`e2e-<tag>.entry.json` → `startedAt`/`finishedAt`) + **needle** worker; thêm **peers** (tab cùng prompt trong cửa sổ) vào tập transcript mà CS/ENV soi ⇒ `countColdStartOverflows([coord, …workers, …peers])` |
| P1‑1 | `envDeathsFromArtifacts(rows, text)` ⇒ env death trong `index.error` + trong recall gap ⇒ verdict **INVALID-ENV (exit 2)** |
| P1‑2 | `assertModelLoaded` — server **không** báo load‑state ⇒ **fail loud** (trừ khi `LIVE_LLM_ASSUME_LOADED=1`) |
| P1‑3 | Runner: `runPreflight({ checkVsix: true })` (có kiểm **bundle đã cài**) + preflight fail ⇒ **exit 1**; dùng `preflight.info.mcpUrl` (resolve 1 lần) |
| P1‑4 | `--timeout-min` phải là **số > 0** ⇒ `parseArgs` throw ngay |
| P2 | `mkdirSync` output · nhóm **REGRESSION** luôn hiện (criterion `SKIPPED` có cờ riêng) · `resolveMcpUrl` **không còn** fallback hardcode ⇒ fail loud "set LIVE_MCP_URL" · watcher scope coordinator theo **prompt của run** (`promptKeyOf`) · `mem_get` probe **entry thật** (`mem_search` ⇒ `mem_get` ⇒ body ≠ rỗng) · `aborted`/turn rỗng **không** tính là hồi phục · duplicate kbId chỉ báo khi **2 finding khác nhau** dùng chung id · pattern lỗi **dùng chung** giữa gate và progress log |

### 10.3 Bằng chứng (đo thật)

| Hạng mục | Kết quả |
|----------|---------|
| Test mới | `sa4e-445-uat-preuat-gate-checks.test.ts` (**16 test**) — recall 3 dạng production · local-copy bị bỏ qua · kbId không resolve · env death trong artifact · duplicate kbId · recovery `aborted` · index phải throw · scope theo cửa sổ · coordinator theo worker |
| Test mới (resolver) | `sa4e-445-uat-preuat-gate-coord.test.ts` (**10 test**) — resolver dùng chung · ghim theo file · fail-loud · tiêu chí COORD · gate ghim transcript · **giờ bắt đầu đọc từ tên file** |
| **Mutation proof** | `evidence/tier1/mutation-proof-preuat-gate-audit-fixes.mjs` ⇒ **5/5 PROVEN** (revert từng fix ⇒ test FAIL) · restore **byte-exact** (SHA-256 trước == sau) |
| **Mutation proof (resolver)** | `evidence/tier1/mutation-proof-coord-resolver.mjs` ⇒ **5/5 PROVEN** (revert từng fix ⇒ test FAIL) · restore **byte-exact** |
| Size gate | **0 vi phạm** / **105 file** đã đụng (≤200 dòng/file, ≤20 dòng/hàm) |
| Typecheck | `tsc -p extension` = 0 · `tsc -p extension/tsconfig.live-e2e.json` = 0 |
| Preflight thật | **PREFLIGHT: OK** exit 0 (LLM `http://localhost:1234/v1` · model `prism-ml/Bonsai-8B-gguf:Q1_0` · nCtx 8960 · MCP `http://127.0.0.1:9183/mcp` · 19 tool · `memGetId=619975` · bundle SHA `F7D4556D…1C96`) |
| Gate trên run #4 | **16/16 PASS** exit 0 — READY FOR USER UAT (thêm IDX + COORD; REGRESSION hiện `SKIP`) — *đếm theo **gate thời đó**: 4 ANTI‑CHEAT + 11 HARD GATE + 1 REGRESSION **SKIP** = **16 tiêu chí**; gate hiện tại (vòng 6) có **19** — xem §15.8* |
| Gate chạy lại trên run #1/#2/#3 | **16/16 PASS** exit 0 mỗi run (mỗi run trỏ đúng coordinator **của chính nó**) — *đếm theo **gate thời đó** (16 tiêu chí, REGRESSION **SKIP**); gate hiện tại có **19** — xem §15.8* |
| Resolver **không ghim** (standalone `uat-scorecard.mjs`) | **5/5 run** trỏ đúng coordinator của chính nó (`debug-coord-selection.mjs`) |
| Case âm `9b9af7b5` | **INVALID-ENV exit 2** — coordinator `13-26-44-631Z` (đúng) + RC FAIL (gap thật) + ENV 8 |
| Scorecard đóng băng | `scorecard-r0/r1/r2` **byte-exact** (`C0C65603…` / `59D96468…` / `77BD1E06…`) — lần đo tiếp vẫn tag **`r3`** |
| Canonical gate | xem §10.6 |

### 10.4 Giới hạn đã biết của gate (theo hợp đồng, **không** đổi)

- Hard gate **theo đúng hợp đồng** đã chốt: `G1 === 100` · `I1/I2/I3 === OK` · `hardViolations === 0` · 0 cold‑start 400 · 0 kbId trùng · 0 recall fail bỏ qua `localPath` · 0 env chết (+ `IDX` fail‑loud + `COORD` fail‑loud). Nó **không** kiểm `G2/G3/G4` ⇒ một run "không tìm được bug gì" vẫn có thể là READY — đây là **quyết định hợp đồng**, đã ghi nhận để user quyết định nếu muốn siết.
- `G3 = 0` ở smoke là **kết quả thật của model 8B**, không phải lỗi harness (xem §9.3).

### 10.5 P0‑4 — "coordinator bị cướp": gate và scorecard đo KHÁC transcript

Phát hiện **tiếp theo**, bằng dữ liệu thật (không phải suy đoán): chạy gate trên session cũ `9b9af7b5` (lúc đó đã có run mới) ⇒ gate in **AC4 = transcript coordinator của run #4** (`2026-12-05T21-59-03-608Z_…`) thay vì coordinator thật của `9b9af7b5` (`2026-12-05T13-26-44-631Z_…`).

| Hạng mục | Trước | Sau |
|----------|-------|-----|
| Coordinator của run `9b9af7b5` | `21-59-03-608Z` (**của run #4**) | `13-26-44-631Z` (**đúng của run này**) |
| Tiêu chí **RC** (recall failure) | **0** (mù — đọc coordinator SAI ⇒ không thấy 12 gap) | **FAIL** với gap thật (`#653486…` `#653498…`) |
| Tiêu chí **ENV** | không phát hiện chết env trong artifact | **8** chết env trong artifact |
| Verdict | đo sai transcript | **INVALID-ENV (exit 2)** |

**Root cause (chung cho cả 2 lớp):** `scripts/scorecard/coordinator.mjs` chọn coordinator bằng *"ứng viên `[AUTO-DELEGATION]` có assistant message cuối mới nhất"* ⇒ khi đo một run **cũ** sau khi đã có run **mới**, nó lấy nhầm. Gate cũng dùng chính quy tắc đó ⇒ **gate và scorecard cùng sai** ⇒ không ai phát hiện.

**Cách sửa (đúng gốc):**

1. **Một resolver duy nhất** dùng chung cho cả scorecard lẫn gate (`scripts/scorecard/coordinator.mjs`), thứ tự ưu tiên theo độ tin cậy: `legacy callerTabId` → **ứng viên trong cửa sổ chạy** → **ứng viên duy nhất** → **ứng viên đã SPAWN worker của tab này** (needle `from coordinator tab: <coordTabId>` — chính xác tuyệt đối) → *"mới nhất"* (chỉ còn khi không có tín hiệu nào khác).
2. **Gate ghim transcript** nó kiểm vào lệnh scorecard (`--coord-file`) ⇒ scorecard **không thể** đo transcript khác.
3. **Tiêu chí `COORD`** mới trong hard gate: scorecard phải đo **đúng** transcript mà gate kiểm, lệch ⇒ **FAIL** (fail-loud).
4. `uat-scorecard.mjs` nhận `--coord-file` (chọn coordinator theo tên file; không tồn tại ⇒ **fail-loud**).

**Mutation proof:** `evidence/tier1/mutation-proof-coord-resolver.mjs` ⇒ **5/5 PROVEN** (bỏ luật "spawned the workers" / bỏ luật cửa sổ / bỏ tiêu chí COORD / bỏ `--coord-file` / đọc giờ bắt đầu từ message thay vì tên file ⇒ test FAIL) · restore **byte-exact**.

#### P0‑4b — "giờ bắt đầu" của transcript lấy sai nguồn (phát hiện khi kiểm chứng lại)

Sau khi sửa P0‑4, kiểm chứng bằng dữ liệu thật cho thấy scorecard **không ghim** vẫn chọn sai coordinator cho run #4 (lấy coordinator của run #3). Điều tra bằng script `evidence/tier1/debug-coord-selection.mjs`:

| Mốc thời gian | Giá trị |
|----------------|--------|
| Coordinator run #4 — **tên file** (`2026-12-05T21-59-03-608Z_…`) | **21:59:03.608** (lúc tab được tạo) |
| Coordinator run #4 — `firstAt` (message đầu **có** timestamp) | 22:00:10.631 ❌ |
| Worker đầu tiên của run #4 | 21:59:26.569 |

**Root cause:** user prompt của coordinator (`[AUTO-DELEGATION] Plan`) **không có** trường `timestamp` ⇒ `firstAt` rơi về message có timestamp đầu tiên, mà với coordinator đó là **câu trả lời cuối** — tức **sau cả worker**. Luật "candidate đứng trước worker đầu tiên" vì thế loại mất coordinator **đúng** của run và chọn coordinator của run trước.

**Cách sửa (đúng gốc):** `startedAt(t)` đọc thời điểm bắt đầu từ **tên file** `<YYYY-MM-DDTHH-MM-SS-sssZ>_<uuid>.jsonl` (= lúc tab được tạo), fallback về `firstAt` khi tên file không mang timestamp. `coordinatorByWorkerTime` + `overlapsWindow` dùng `startedAt`.

**Kiểm chứng:** `debug-coord-selection.mjs` ⇒ **5/5 run** (9b9af7b5 · run#1 · #2 · #3 · #4) trỏ đúng coordinator **của chính nó**, *không cần* ghim; gate (có ghim) cũng đúng 5/5; case âm `9b9af7b5` vẫn **INVALID-ENV exit 2** với RC/ENV thật.

**Xác nhận trên run MỚI (sau khi vá):** E2E thật **run #5** `4aff80cd-3871-4927-89cf-8b3b8d3d78ac` (llama.cpp `prism-ml/Bonsai-8B-gguf:Q1_0` nCtx 8960 + MCP `127.0.0.1:9183/mcp` 19 tool — **không** stub/mock) — **162,60 s** · **4 worker** · **345.858 token** · coordinator `2026-12-05T23-34-41-163Z_…` ⇒ gate **16/16 PASS exit 0 (READY FOR USER UAT)** *(đếm theo **gate thời đó** — 16 tiêu chí, REGRESSION **SKIP**; gate hiện tại có **19** — xem §15.8)* · scorecard **ghim** (`--coord-file`) và scorecard **không ghim** (resolver) trỏ **CÙNG** transcript (`2026-12-05T23-34-41-163Z_…`, `matchedBy=auto-delegation-before-workers`) ⇒ `SAME=true` · G1=100 G4=100 · I1/I2/I3=OK · `hardViolations=0` · H=45.

### 10.6 Canonical gate (full, không `-SkipBuild` / `-SkipFullVitest`)

| Lần | Log | Kết quả |
|------|-----|---------|
| #6 | `evidence/tier1/canonical-gate-run6.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **84 file / 525 test** · full vitest **747 file / 5765 pass + 2 skip / 0 fail** · size **178 file / 0 vi phạm** · package+install OK · bundle SHA `F7D4556D…1C96` repo == installed **byte-exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |
| #7 | `evidence/tier1/canonical-gate-run7.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **85 file / 533 test** · full vitest **748 file / 5775 pass + 2 skip / 0 fail** · size **179 file / 0 vi phạm** · package+install OK · bundle SHA `F7D4556D…1C96` repo == installed **byte-exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |
| #8 | `evidence/tier1/canonical-gate-run8.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **85 file / 536 test** · full vitest **748 file / 5775 pass + 2 skip / 0 fail** · size **179 file / 0 vi phạm** · package+install OK · bundle SHA `F7D4556D…1C96` repo == installed **byte-exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |
| #9 | `evidence/tier1/canonical-gate-run9.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **85 file / 536 test** · full vitest **748 file / 5775 pass + 2 skip / 0 fail** · size **179 file / 0 vi phạm** · package+install OK · bundle SHA `F7D4556D…1C96` repo == installed **byte-exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |
| #10 | `evidence/tier1/canonical-gate-run10.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **85 file / 536 test** · full vitest **748 file / 5775 pass + 2 skip / 0 fail** · size **179 file / 0 vi phạm** · package+install OK · bundle SHA `F7D4556D…1C96` repo == installed **byte-exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |

> **Cặp "trạng thái cuối" (determinism):** #7 chạy **trước** khi vá P0‑4b (`startedAt` đọc tên file) ⇒ targeted 533 test. Từ #8 trở đi targeted = **536 test** (+3 test mới của P0‑4b). #8 chạy **song song** với 2 chỉnh sửa cuối cùng chỉ ở *chuỗi hướng dẫn CLI* (`scripts/scorecard/cli.mjs` usage string + `scripts/uat-scorecard.mjs` comment — **không** đụng logic, **không** đụng bundle extension) ⇒ **cặp chứng minh deterministic trên đúng trạng thái cuối là #9 + #10** — cùng lệnh `pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/uat/tier1/verify-tier1.ps1 -Version 1.55.21` (không `-SkipBuild`, không `-SkipFullVitest`), cùng bundle SHA `F7D4556D…1C96`, cùng số test (536 targeted / 5775 full).

## 11. Addendum — Pre-UAT Gate: vòng 2, 3 false‑PASS mới (2026-12-06)

Ba lỗi dưới đây **không** phải suy đoán: chúng đọc ra từ **artifact thật** của E2E run #5 `4aff80cd-3871-4927-89cf-8b3b8d3d78ac` — chính run mà gate cũ đã gọi là **READY FOR USER UAT**.

### 11.1 Ba lỗi (bằng chứng thật)

| # | Mức | Hiện tượng | Bằng chứng trong artifact |
|---|-----|-----------|--------------------------|
| 1 | **P0** | Coordinator **chết giữa chừng** (`stop=length`) chỉ để lại draft 2 ký tự (`"**"`) ⇒ host vẫn coi là báo cáo, gắn appendix, ghi artifact `source=coordinator-report` ⇒ scorecard đo `G1=100`, `I3=OK` ⇒ gate **READY** dù user **chưa từng** nhận được báo cáo coordinator | `.pi/sessions/4aff80cd-…/delivered-report.json` (`source=coordinator-report`, report bắt đầu bằng `"**\n\n[HOST-APPENDED VERIFIED FINDINGS]…"`) · transcript `2026-12-05T23-34-41-163Z_…` (`stop=length`, 2 ký tự) |
| 2 | **P1** | Luật `declaresNoFindings` khớp **bất kỳ** dòng `FINDINGS: 0` ⇒ report **bắt đầu** bằng `FINDINGS: 0` nhưng **kết thúc** bằng `FINDINGS: 15` bị dán nhãn **no‑findings** ⇒ nhãn **mâu thuẫn** với `declaredCount=15` | `findings/qa-agent-…-r1-9c73ab0c.md` (dòng 1 = `FINDINGS: 0`, 23 dòng FINDING, dòng cuối = `FINDINGS: 15`) · row index (`declaredCount: 15` + `systemCheck: [SYSTEM-CHECK NO-FINDINGS …]`) |
| 3 | **P0** | Hard gate **không** kiểm `G4` (độ tin cậy worker) ⇒ run mà worker liên tục chết vẫn READY; **và** runner E2E **không** chạy gate ⇒ exit code của lệnh E2E **không** phản ánh verdict | `scripts/uat/live-e2e-gate-criteria.mjs` (hard gate chỉ có `G1/I1/I2/I3/HV/IDX/CS/KB/RC/ENV`) · `scripts/uat/tier2-live-llm-e2e.mjs` (`finishRun` dừng ở scorecard) |

### 11.2 Cách sửa (đúng gốc — **không** hạ/skip test, **không** đổi công thức H/BENCH)

1. **P0 — host coi draft cụt là rỗng** (`extension/src/pi-workflow/session-host/draft-truncation.ts` — module mới): `isTruncatedOrEmptyDraft(raw, stopReason)` — (a) rỗng ⇒ cụt; (b) `alnum = raw.replace(/[^\p{L}\p{N}]/gu,'')` ≥ **40** ⇒ **báo cáo thật**; (c) `< 40` **và** `stopReason ∈ {length, aborted, error}` ⇒ **mảnh cắt** (lượt model đã chết); (d) `< 40` **và** lượt kết thúc bình thường ⇒ cụt **chỉ khi** draft **không có từ nào** (stub markdown `**` / `---` / `#` / `...`). `visibleTextOf()` ⇒ `buildFallbackCoordinatorReport()` ⇒ artifact `source=fallback-coordinator-report`.
   > **Vì sao không dùng “< 40 ký tự alnum ⇒ cụt” một mình:** luật đó **nuốt** một câu trả lời **ngắn nhưng hoàn chỉnh** (`"Báo cáo cuối."`) ⇒ phá hợp đồng production của `AC8` (`…-replay-verified-appendix.test.ts`: host **phải** giao đúng câu đó trên đường NORMAL, `source=coordinator-report`). Tín hiệu chính xác của “bị cắt” là `stopReason` (`EventCollector.stopReason`, set ở `pi-event-mapper.ts` khi `message_end`) — nên luật dùng **cả hai**: stub ⇒ cụt (luôn), lượt chết ⇒ cụt (luôn), lượt bình thường + có từ ⇒ **giữ nguyên**.
2. **P0 — gate fail loud**: tiêu chí **`G1B`** trong `deliveryCriteria` — FAIL khi `session.deliveredReport.source === 'coordinator-report'` **và** `session.coordinator.lastStop === 'length'` **và** `session.coordinator.lastTextChars < 50`. Artifact `fallback-coordinator-report` ⇒ **PASS** (user **thật sự** đã nhận báo cáo tất định của session).
3. **P1 — sentinel một nguồn sự thật**: `declaresNoFindings(text) = isRefutedReport(text) ? false : declaredFindingsCount(text) === 0` (`declaredFindingsCount` đọc sentinel **cuối cùng**, y hệt `declaredCount` của index) ⇒ `declaredCount` và `noFindings` **không thể** mâu thuẫn nhau.
4. **`G4` thành hard gate**: `g4Criterion` (`metrics.G4.m >= 85`) nằm trong **hard gate** ⇒ áp cho **cả smoke lẫn full**; nhóm **regression** giữ nguyên (`ΔH ≤ +2`, `G4 ≥ 85%` hoặc giảm ≤ 10).
5. **Auto-gate**: `finishRun()` của `scripts/uat/tier2-live-llm-e2e.mjs` chạy `live-e2e-gate.mjs` **sau** scorecard (gate tự tính lại scorecard với transcript **ghim** `--coord-file` ⇒ **một** artifact chuẩn) và **truyền nguyên exit code**: `0` = READY FOR USER UAT · `1` = CODE FAIL · `2` = ENV INVALID.

### 11.3 Bằng chứng (đo thật)

| Hạng mục | Kết quả |
|----------|---------|
| Test mới | `sa4e-445-uat-preuat-gate-falsepass-round2.test.ts` (13 test) + `…-falsepass-round2-worker.test.ts` (8 test) ⇒ **21/21 PASS**; targeted **87 file / 557 test PASS**; tsc extension **0** |
| Mutation proof | `evidence/tier1/mutation-proof-preuat-falsepass-round2.mjs` ⇒ **6/6 PROVEN** (M1 host · M2 detector · M3 G1B · M4 G4 trong hard gate · M5 sentinel · M6 runner không chạy gate) + restore **byte-exact** (SHA‑256 trước == sau) |
| **Case âm (run cũ `4aff80cd`)** | `node scripts/uat/live-e2e-gate.mjs 4aff80cd-… --mode smoke --tag audit-negative-4aff80cd` ⇒ **CODE FAIL — exit 1**, `FAIL G1B … source=coordinator-report stop=length chars=2` (trước đây: READY, `G1=100`) — log: `evidence/tier1/negative-case-4aff80cd-gate.log` |
| **Live smoke end‑to‑end (auto‑gate)** | run thật `f7a23768-e149-4350-9523-ddd2e0165dc7` (`LIVE_LLM_MODEL=prism-ml/Bonsai-8B-gguf:Q1_0`, **không** stub) ⇒ `tier2-live-llm-e2e.mjs --mode smoke --tag autogate-smoke-bonsai` **tự chạy gate** ⇒ **exit 1 (CODE FAIL)** — xem §11.7 |
| Canonical gate | xem §11.5 |
| Benchmark `qwen-text` 16K | **CHƯA chạy — đang chờ user chuyển model** (xem §11.6) |

### 11.4 Phạm vi bất biến (không đổi)

Công thức **H/BENCH** · `BENCH.scopes` · `mem_search` · **không** hard‑cap tĩnh · **không** hạ/skip test · ≤ 200 dòng/file & ≤ 20 SLOC/hàm · **không** `git add`/`commit`/`stash`/`reset`/`checkout` · `scorecard-r0/r1/r2` **byte‑exact** (lần đo tiếp vẫn tag **`r3`**).

### 11.5 Canonical gate (full, không `-SkipBuild` / `-SkipFullVitest`)

Lệnh: `pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/uat/tier1/verify-tier1.ps1 -Version 1.55.21` (full — **không** `-SkipBuild`, **không** `-SkipFullVitest`).

| Lần | Log | Kết quả |
|------|-----|---------|
| #11 | `evidence/tier1/canonical-gate-run11.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **87 file / 557 test** · full vitest **750 file / 5796 pass + 2 skip / 0 fail** · size **182 file / 0 vi phạm** · package+install OK · **bundle SHA `87B3C0629CA26B0276C1CF778B2E23C005519E27E4764FD2743E69F108141B71` (22.114.228 byte)** repo == installed **byte-exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |
| #12 | `evidence/tier1/canonical-gate-run12.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **87 file / 557 test** · full vitest **750 file / 5796 pass + 2 skip / 0 fail** · size **182 file / 0 vi phạm** · package+install OK · **bundle SHA `87B3C0629CA26B0276C1CF778B2E23C005519E27E4764FD2743E69F108141B71` (22.114.228 byte)** repo == installed **byte-exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |

> **Cặp #11 + #12 = DETERMINISTIC trên cùng trạng thái cuối**: cùng lệnh, cùng số test (557 targeted / 5796 full), cùng size (182 file / 0), **cùng bundle SHA `87B3C062…1B71`** byte-exact repo == installed, cùng marker/residue/dead-export. (Giữa #11 và #12 **không** sửa file source nào.)

> **Bundle SHA đổi** so với vòng trước (`F7D4556D…1C96` → `87B3C062…1B71`): đây là **đúng** — bundle nay chứa vá P0 (draft bị cắt) + G1B + G4 hard gate + auto-gate; `gates-latest.json` ⇒ `tscErrors 0 · testFailed 0 · testPassed 5796 · testFilesTotal 750 · sizeViolations 0`.

### 11.6 Benchmark 4‑scope golden trên `qwen-text` 16K — **ĐÃ CHẠY** (kết quả đầy đủ ở §12.6)

> **Cập nhật 2026‑12‑06 12:30:** mục này lúc đầu ghi *"đang chờ user chuyển model"*. User **đã** chuyển: `qwen-text` (Ornith‑1.5‑9B‑GGUF **Q4_K_M**) được nạp với `nCtx = 16384`; preflight **OK**. Benchmark đã chạy **3 lần** (tag `preuat-qwen16k` → `preuat-qwen16k-fix1` → `preuat-qwen16k-fix2`), mỗi lần **tự chạy gate** ⇒ exit code `0` = READY · `1` = CODE FAIL · `2` = ENV INVALID. Chi tiết số đo + bằng chứng sống: **§12.6**.

**Bối cảnh (giữ lại để truy vết):** lúc đầu preflight **FAIL** vì model đang nạp là `prism-ml/Bonsai-8B-gguf:Q1_0` (**nCtx 8960**, 1‑bit 8B) còn `qwen-text` **unloaded** ⇒ **KHÔNG** chạy `--mode full` (sẽ là **giới hạn model**, không phải verdict sản phẩm).

| Mục | Trạng thái (lúc đầu) | Trạng thái (sau khi user chuyển) |
|-----|----------------------|----------------------------------|
| Model đang nạp | `prism-ml/Bonsai-8B-gguf:Q1_0` — **nCtx 8960** | **`qwen-text`** — **nCtx 16384** (`loadedModels=qwen-text`) |
| Model cần đo | `qwen-text` — **nCtx 16384** (đang `unloaded`) | **đã nạp** ⇒ preflight `PREFLIGHT: OK` exit 0 |
| Id model cấu hình | `sdlcAgents.llm.model = qwen-vl` trong `C:\Users\ASUS\AppData\Roaming\Kiro\User\settings.json` | **giữ nguyên**; mọi lệnh đo chạy với `$env:LIVE_LLM_MODEL="qwen-text"` (env **đè** được config) |
| Kết quả | (chưa chạy) | **3 lần đo** — xem §12.6 |

### 11.7 Live smoke end‑to‑end — **auto‑gate chạy thật trên run thật** (2026‑12‑06 08:45)

Lệnh (model **đang nạp** — KHÔNG phải benchmark qwen, chỉ để kiểm chứng **auto‑gate**):

```
$env:LIVE_LLM_MODEL="prism-ml/Bonsai-8B-gguf:Q1_0"
node scripts/uat/tier2-live-llm-e2e.mjs --mode smoke --tag autogate-smoke-bonsai
⇒ SMOKE_EXIT=1        (log: evidence/tier1/live-e2e-smoke-autogate.log)
```

Run: `coordTabId=f7a23768-e149-4350-9523-ddd2e0165dc7` · coordinator `2026-12-06T01-47-26-154Z_01a24908-…jsonl` · 33 s · 217.935 token · 4 worker transcript · `H(s)=67.51` · `G1=100` · `G4=75`.

**Hai bằng chứng quan trọng nhất của vòng 2 (đo trên run thật, không phải unit test):**

| # | Bằng chứng | Chi tiết |
|---|-----------|----------|
| 1 | **P0 host fix hoạt động trên production path** | Coordinator của run này **cũng bị cắt** (`lastStop=length`, `lastTextChars=3`) ⇒ artifact `delivered-report.json` ghi **`source=fallback-coordinator-report`** (báo cáo tất định 4044 ký tự: *"Coordinator Report (auto-generated — model turn was interrupted)"* + bảng findings thật) — **KHÔNG** phải `coordinator-report` ⇒ `G1B` **PASS** (đúng luật: fallback là báo cáo hợp lệ). Dưới code cũ, run này sẽ ghi `coordinator-report` với draft `"**"` ⇒ `G1B` **FAIL** (đúng) hoặc, với gate cũ, **READY giả**. |
| 2 | **`G4` hard gate bắt được lỗi thật** | `G4=75%` (3/4 worker sạch) ⇒ **FAIL** ⇒ `exit 1 (CODE FAIL)`. Dưới gate cũ (không có `G4` trong hard gate), run này sẽ **READY** ⇒ đây là false‑PASS thứ 3 đã bị chặn. |

**Ba tiêu chí FAIL của run smoke (báo cáo trung thực, KHÔNG giấu):**

| Tiêu chí | Kết quả | Nguyên nhân gốc — **không phải hồi quy của vá 2** |
|-----------|---------|-----------------------------------|
| `G4` | **FAIL — 75%** | Worker `38635da8` (scope `tasks`, r1) dừng sớm: `[INCOMPLETE SYNTHESIS …]` + `[SYSTEM-CHECK UNVERIFIED — unstructured thinking fallback]` + `error="GAP — synthesis truncated after reading 5 files"` ⇒ `metrics.mjs:107` (systemCheck chứa `UNVERIFIED` **và** `declared===0`) ⇒ nhãn ngược. Nhãn `UNVERIFIED` sinh từ `finding-verify-run.ts:178` — **nhánh khác** `declaresNoFindings` ⇒ **không** do P1. Đây là lỗi chất lượng output thật của model 1‑bit 8B. |
| `I2` | **FAIL — VIOLATED (2 mẫu)** | Báo cáo cuối (bản fallback, 4044 ký tự) chứa 2 dòng `[CONFIRMED] e2e/src/screenplay/interactions/WaitUntilWorkbenchReady.ts — …` và `[CONFIRMED] …/withWorkbench.ts — …` **thiếu trích dẫn `file:line`** ⇒ `invariants-citations.mjs:27`. Ở đây P0 **lộ ra** lỗi thật thay vì giấu: code cũ giao cho user draft `"**"` ⇒ I2 không thấy dòng nào ⇒ **PASS giả**. |
| `HV` | **FAIL — 1** | `hardViolations = I1(0) + I2(1) + I3(0)` ⇒ **cùng một gốc** với `I2` (không phải lỗi riêng). |

> **Kết luận:** 3 FAIL trên là **lỗi chất lượng thật của worker trên model 1‑bit 8B** (Bonsai), **KHÔNG** phải hồi quy của P0/P1/P2 — đã đối chiếu từng nhánh mã nguồn (nhãn `UNVERIFIED` và nhãn `NO-FINDINGS` là **hai nhánh khác nhau**). Run này **không** phải verdict cho benchmark; verdict chính thức vẫn là lần đo `qwen-text` 16K ở §11.6.

## 12. Addendum — Pre-UAT Gate: vòng 3, lỗi **giao báo cáo** trên model reasoning‑only (2026‑12‑06)

Benchmark §11.6 (`preuat-qwen16k`) **đã chạy** trên `qwen-text` 16K ⇒ **exit 1 (CODE FAIL)**. Lần này lộ ra một lỗi sản phẩm **khác** với 3 lỗi §11: **coordinator không bao giờ giao được báo cáo** cho user (không phải “giao sai nội dung”, mà là **không giao gì**).

### 12.1 Hai khiếm khuyết ở host (đọc ra từ artifact THẬT, không suy đoán)

| # | Mức | Hiện tượng | Bằng chứng trong artifact |
|---|-----|-----------|--------------------------|
| **D1** | **P0** | `visibleTextOf()` lấy `collector.text` **hoặc** `collector.thinking` ⇒ khi model chỉ **suy nghĩ** (reasoning) mà **không** xuất text, **đơn thoại nội bộ** của model bị coi là **báo cáo coordinator** và được ghi artifact `source=coordinator-report` | transcript coordinator `2026-12-06T02-16-03-161Z_…jsonl`: mọi assistant message đều `textChars=0`, `reasoningChars` = 4001 / 4004 / 133 / 159 / **8811**, `stop=length` cuối · artifact `.pi/sessions/019ddc0f-…/delivered-report.json` (`source=coordinator-report`, 4049 ký tự, bắt đầu bằng *"Let me understand the situation. I'm a Scrum Master coordinator…"* — **monologue**, không phải báo cáo) |
| **D2** | **P0** | Lỗi `PI_OUTPUT_TRUNCATED_EMPTY` (`extractSessionPromptError`) được ném **bên trong** pump ⇒ nó **chặn trước** đường giao fallback ⇒ **báo cáo tất định (P0‑A) không bao giờ được giao** ⇒ user nhận **0** báo cáo | scorecard `e2e-preuat-qwen16k.json`: `session.deliveredReport.used = false`, `coordinator.lastTextChars = 0`, `G1 = 0`, `I3 = VIOLATED`, `hardViolations = 1`; artifact được ghi lúc **02:40:26** bởi một lượt **đã abort**, còn assistant message cuối là **02:42:39** ⇒ artifact **STALE** |

### 12.2 Cách sửa (đúng gốc — 2 lớp: **host** + **gate**)

1. **D1 — báo cáo là kênh TEXT, không bao giờ là kênh reasoning** (`extension/src/pi-workflow/session-host/coordinator-report-channel.ts` — module mới): `reportChannelText(collector)` — `collector.text` có nội dung ⇒ dùng nó; **không có text nào** ⇒ **trả rỗng** — **MỌI** stop reason (kể cả lượt kết thúc **bình thường**): reasoning là **đơn thoại nội bộ** của model, **không bao giờ** là câu trả lời cho user (nó vốn đã được stream ra bubble “thinking” trong lúc lượt chạy ⇒ lặp lại nó ở ô trả lời chỉ là **đoán sai** và làm bộ đo đọc một đơn thoại là báo cáo). `visibleTextOf()` ⇒ khi rỗng ⇒ `deliverFallbackCoordinatorReport()` ⇒ artifact `source=fallback-coordinator-report`; **không** có gì để giao ⇒ trả **rỗng** (im lặng có kiểm soát) chứ **không** giao monologue.
   > **Vì sao siết từ “lượt chết” sang “mọi stop reason”:** bản vá đầu tiên của vòng 3 chỉ chặn lượt **chết** (`length`/`aborted`/`error`). Đó mới là lỗi **đã quan sát** trong run `preuat-qwen16k`. Nhưng một lượt kết thúc **bình thường** mà chỉ có reasoning vẫn đi qua đường “NORMAL” ⇒ monologue được ghi artifact `source=coordinator-report` ⇒ `G1=100` ⇒ **cùng loại false‑PASS**, chỉ khác stop reason. Vòng 3 siết luật: **báo cáo = kênh TEXT, không điều kiện**.
2. **D2 — lỗi cắt‑output không được chặn đường giao** (`extension/src/pi-workflow/session-host/turn-truncated-empty-recovery.ts` — module mới): `recoverTruncatedEmptyTurn(err, state, opts)` — lỗi `PI_OUTPUT_TRUNCATED_EMPTY` + lượt **coordinator** + **có** worker findings ⇒ giao báo cáo tất định (và persist artifact); **không** có gì để giao ⇒ lỗi **vẫn nổ** (fail‑loud); lượt **peer** (worker) ⇒ **không** bao giờ đi đường này (worker fail loud). Module `coordinator-fallback-delivery.ts` gom **một** chỗ duy nhất: build → appendix → persist (không lặp logic ở 2 call site).
3. **Gate — `G1B` fail‑loud thêm cho lượt 0 ký tự text** (`scripts/uat/live-e2e-gate-criteria.mjs`): `isTruncatedCoordinatorReport(sc)` — `source === 'coordinator-report'` **và** `lastTextChars === 0` ⇒ **FAIL** (**bất kể** stop reason) — vì một báo cáo sinh ra từ lượt **không có text nào** không bao giờ là báo cáo; giữ luật cũ (`stop=length` **và** `chars < 50`) và luật `fallback-coordinator-report` ⇒ **PASS**.

### 12.3 Bằng chứng (đo thật)

| Hạng mục | Kết quả |
|----------|---------|
| Test mới | `sa4e-445-uat-preuat-gate-falsepass-round3.test.ts` (**8 test**) + `…-round3-gate.test.ts` (**7 test**) + fixtures `…/helpers/sa4e-445-uat-fp3-fixtures.ts` ⇒ **15/15 PASS**; targeted **89 file / 572 test PASS**; tsc extension **0** |
| Mutation proof | `evidence/tier1/mutation-proof-preuat-falsepass-round3.mjs` ⇒ **4/4 PROVEN** (M7 kênh báo cáo lấy monologue · M8 lỗi cắt‑output chặn đường giao · M9 G1B 0‑ký tự · M10 visible text lùi về monologue) + restore **byte‑exact** — log: `evidence/tier1/mutation-proof-preuat-falsepass-round3.log` |
| **Case âm (run cũ `4aff80cd`)** | `node scripts/uat/live-e2e-gate.mjs 4aff80cd-… --mode smoke --tag negative-4aff80cd-fp3` ⇒ **CODE FAIL — exit 1**, `FAIL G1B … source=coordinator-report stop=length chars=2` — log: `evidence/tier1/negative-case-4aff80cd-gate-fp3.log` |
| Canonical gate | xem §12.5 |
| Benchmark `qwen-text` 16K (lần 2, sau vá) | xem §12.6 |

### 12.4 Phạm vi bất biến

Không đổi công thức **H/BENCH** · `BENCH.scopes` · `mem_search` · **không** hard‑cap tĩnh · **không** hạ/skip test · ≤ 200 dòng/file & ≤ 20 SLOC/hàm (refactor `createSessionPromptTurn` 26 → 14 SLOC bằng module mới `turn-executor-chain.ts`) · **không** `git add`/`commit`/`stash`/`reset`/`checkout` · `scorecard-r0/r1/r2` **byte‑exact**.

### 12.5 Canonical gate vòng 3 (full, không `-SkipBuild` / `-SkipFullVitest`)

Lệnh: `pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/uat/tier1/verify-tier1.ps1 -Version 1.55.21`.

| Lần | Log | Kết quả |
|------|-----|---------|
| #15 | `evidence/tier1/canonical-gate-run15.log` | `GATE_FAIL=0` · tsc ext/back 0 · targeted **89 file / 572 test** · full vitest **752 file / 5811 pass + 2 skip / 0 fail** · size **189 file / 0 vi phạm** · package+install OK · **bundle SHA `1EF6A529EDE8E9AD21134D7F5919537C5A04EC535263A065F8904F6249B8E9F3` (22.115.079 byte)** repo == installed **byte‑exact** · markers 17/17 + 12/12 · mutation residue 0 · dead export 0 |
| #16 | `evidence/tier1/canonical-gate-run16.log` | **y hệt #15** (`GATE_FAIL=0`, 572 targeted / 5811 full, 189 file / 0 vi phạm, **cùng bundle SHA `1EF6A529…E9F3`**) |

> **Cặp #15 + #16 = DETERMINISTIC trên cùng trạng thái cuối** (giữa hai lần **không** sửa file source nào). Bundle SHA đổi so với vòng 2 (`87B3C062…1B71` → `93833204…1968` → `1EF6A529…E9F3`) — **đúng**, vì bundle nay chứa vá D1 (báo cáo = TEXT, **mọi** stop reason) + D2 + `G1B` mở rộng. `gates-latest.json` ⇒ `tscErrors 0 · testFailed 0 · testPassed 5811 · testFilesTotal 752 · sizeViolations 0`.

> **Ghi chú quy trình (fail‑loud đúng lúc đáng lẽ):** lần chạy đầu của #15 **FAIL size gate** vì file test vòng 3 dài **209 dòng** (> 200) ⇒ **không** bỏ qua, **không** hạ test ⇒ tách thành **2 file** + 1 file fixtures ⇒ chạy lại #15/#16 trên trạng thái cuối ⇒ 0 vi phạm.

### 12.6 Benchmark 4‑scope golden trên `qwen-text` 16K (Ornith‑1.5‑9B‑Q4_K_M)

Lệnh (model **đang nạp**: `qwen-text`, `nCtx = 16384`; `LIVE_LLM_MODEL` bắt buộc vì `settings.json` trỏ `qwen-vl`):

```
$env:LIVE_LLM_MODEL="qwen-text"
node scripts/uat/tier2-live-llm-e2e.mjs --mode full \
  --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag <tag>
```

#### Lần 1 — `preuat-qwen16k` (bundle `87B3C062…1B71`, **trước** khi vá D1/D2) ⇒ **CODE FAIL (exit 1)**

| Số đo | Giá trị |
|--------|---------|
| coordTabId | `019ddc0f-cc7d-444d-8d4f-c01fed7e082a` |
| coordinator transcript | `2026-12-06T02-16-03-161Z_01a24923-0b57-7368-ab31-c6fa50797f31.jsonl` |
| thời gian / token / worker | 1673 s · 534.814 token · 14 worker · 4 scope · 13 row index |
| `H(s)` / `ΔH` | **95.84** / **+57.5** (r2 = 38.34) |
| G1 / G2 / G3 / G4 / G5 | **0** / 0 / 0 / 85 / 28.5 |
| I1 / I2 / I3 / HV | OK / OK / **VIOLATED** / 1 |
| Tiêu chí FAIL | `G1` · `G1B` (`source=coordinator-report stop=length chars=0`) · `I3` · `HV` · `DH` |

> **Kết luận lần 1:** `H` **cao** (95.84) nhưng **không** phải tiến bộ — `G1=0` ⇒ user **không** nhận được báo cáo nào; `ΔH=+57.5` là **hệ quả** của việc bộ đo tính điểm cho một lượt coordinator **không** giao được gì. Đây đúng là false‑PASS/false‑metric theo nghĩa đen: điểm tăng vọt **vì** đo sai.

#### Lần 2 — `preuat-qwen16k-fix1` (bundle `93833204…1968`, **sau** khi vá D1/D2) ⇒ **READY FOR USER UAT (exit 0)**

| Số đo | Giá trị |
|--------|---------|
| coordTabId | `6faba567-faae-4698-941d-c3df8ed371e7` |
| coordinator transcript | `2026-12-06T04-03-49-326Z_01a24985-b5cd-74ac-9713-bdcbd19dac88.jsonl` |
| thời gian / token / worker | 231 s · 440.817 token · 10 worker |
| `H(s)` / `ΔH` | **38.34** / **0** (r2 = 38.34 ⇒ `ΔH ≤ +2` **PASS**) |
| G1 / G2 / G3 / G4 / G5 | **100** / 0 / 25 / **90** / 27.5 |
| I1 / I2 / I3 / HV | **OK / OK / OK** / 0 |
| `G1B` | **PASS** — `source=fallback-coordinator-report stop=length chars=0` ⇒ **báo cáo tất định đã được giao thật** (user **có** nhận báo cáo) |

> **Đây là bằng chứng sống của vá:** cùng một model, cùng một benchmark ⇒ `G1` **0 → 100**, `I3` **VIOLATED → OK**, `HV` **1 → 0**, `ΔH` **+57.5 → 0**, và artifact cuối là `fallback-coordinator-report` (báo cáo tất định 4044+ ký tự dựng từ findings thật) **thay vì** monologue 4049 ký tự.

#### Lần 3 — `preuat-qwen16k-fix2` (bundle `1EF6A529…E9F3`, **sau** khi siết luật D1 “báo cáo = TEXT, mọi stop reason”) ⇒ **CODE FAIL (exit 1)** — chỉ vì `G4`

| Số đo | Giá trị |
|--------|---------|
| coordTabId | `c42e8158-5d3f-4a85-b469-524602143c6e` |
| coordinator transcript | `2026-12-06T05-23-35-702Z_01a249ce-be95-70a5-b169-cbc9f9446438.jsonl` |
| thời gian / token / worker | 391 s · 637.027 token · 12 worker transcript · 11 row index |
| `H(s)` / `ΔH` | **39.68** / **+1.34** (r2 = 38.34 ⇒ `ΔH ≤ +2` **PASS**) |
| G1 / G2 / G3 / G4 / G5 | **100** / 0 / 25 / **82** / 29 |
| I1 / I2 / I3 / HV | **OK / OK / OK** / 0 |
| Tiêu chí FAIL | **chỉ `G4`** (`G4=82% < 85%`) — 13/14 tiêu chí PASS |
| Bộ đo | 0 cold‑start 400 · 0 duplicate kbId · 0 recall fail · 0 env death |

**Hai bằng chứng quan trọng nhất của lần 3 (đọc từ artifact THẬT):**

1. **Monologue KHÔNG còn bao giờ là báo cáo.** Transcript coordinator: mọi assistant message đều có `txt > 0` hoặc `stop=length` với `txt=0`; message cuối `stop=stop · txt=3260 · thk=231` ⇒ **một bản tổng hợp tiếng Việt THẬT** của coordinator (3.260 ký tự), không phải monologue. Artifact `delivered-report.json` vẫn là `fallback-coordinator-report` (05:44:20) vì lượt đó **bị cắt** ⇒ scorecard đánh dấu `used=false · stale=true` ⇒ **bộ đo đo đúng bản cuối** (luật freshness `deliveredAt ≥ lastAssistantTimestamp` ⇒ fail‑loud đúng).
2. **`G4=82%` là lỗi của MODEL, không phải của code.** 2/11 worker bị trừ với lý do `nhãn ngược: FINDINGS: 0 bị gắn UNVERIFIED`: báo cáo worker tự mâu thuẫn — viết `DECISION: PegaExpressionEvaluator.ts:28 — …` (một lỗi thật) nhưng kết thúc bằng `FINDINGS: 0`, đồng thời trích dẫn không khớp file (`SYSTEM-CHECK UNVERIFIED — quoted code ')' always call' does not exist anywhere in this file`). Host **đã** từ chối verified ⇒ nhãn là **đúng**; lỗi nằm ở chỗ worker tự khai 0 finding sau khi mô tả 1 defect.

#### Lần 4 — `preuat-qwen16k-r2` (bundle `A02E8D97…3ECE`, **sau** khi vá P0‑E `disableThinking` + 2 lỗi P2 của runner) ⇒ **CODE FAIL (exit 1)** — chỉ vì `G4`

| Số đo | Giá trị |
|--------|---------|
| coordTabId | `ee20d4f6-c714-4215-ad66-058e75796dd4` |
| coordinator transcript | `2026-12-06T06-57-57-745Z_01a24a25-23f0-734b-8435-7b1e7f64ff24.jsonl` |
| thời gian / token / worker | 495 s · 708.994 token · 11 worker transcript · 11 row index · 4 scope |
| `H(s)` / `ΔH` | **39.68** / **+1.34** (r2 = 38.34 ⇒ `ΔH ≤ +2` **PASS**) |
| G1 / G2 / G3 / G4 / G5 | **100** / 0 / 25 / **82** / 19.5 |
| I1 / I2 / I3 / HV | **OK / OK / OK** / 0 |
| `G1B` | **PASS** — `source=fallback-coordinator-report stop=length chars=0` ⇒ báo cáo tất định **10.780 ký tự đã được giao thật** (`used=true · stale=false`) |
| Tiêu chí FAIL | **chỉ `G4`** (`G4=82% < 85%`) — **13/14 tiêu chí PASS** |
| Bộ đo | 0 cold‑start 400 · 0 duplicate kbId · 0 recall fail · 0 env death |

**Ba bằng chứng đọc từ transcript THẬT của lần 4:**

1. **P0‑E đã chạy thật trên production path:** từ lúc coordinator vượt thinking‑cap (07:22:14) trở đi, **mọi** assistant message đều `thk=0` (trước khi vá: lượt cuối đốt **8.811** ký tự reasoning); message cuối ghi rõ **`"thinkingLevel": "off"`** trong chính transcript ⇒ cờ `disableThinking` **thực sự** đi tới provider (không chỉ là cờ trên object).
2. **Lý do “0 ký tự text” ở lượt cuối KHÔNG còn là reasoning — mà là CONTEXT CẠN KIỆT:** message cuối có `usage.input = 16.289` token với `nCtx = 16.384` ⇒ **99,6%** cửa sổ ngữ cảnh đã bị input chiếm ⇒ model chỉ còn **1 token** output (`usage.output = 1`) ⇒ `stopReason=length` với `content: []`. Lượt ngay trước (07:24:32) đã viết được **3.834 ký tự** text thật nhưng cũng bị cắt ở cap. ⇒ Đây là **giới hạn context của model 16K**, **KHÔNG** phải hồi quy của `disableThinking` (và **KHÔNG** được “vá” bằng hard‑cap tĩnh — scope lock).
3. **`G4=82%` vẫn là lỗi MODEL:** 2/11 worker bị trừ với lý do `nhãn ngược: FINDINGS: 0 bị gắn UNVERIFIED` (cả hai scope `interactions`) ⇒ worker tự mâu thuẫn như lần 3 ⇒ host gắn nhãn **đúng**; user vẫn **nhận được báo cáo thật** (bản tất định 10.780 ký tự, `G1=100`, `G1B=PASS`, `I3=OK`).

#### Điểm yếu còn lại của **model** (không phải của code)

`G2 = 0` ở **cả** lần 2 và lần 1 ⇒ **không** worker nào trích dẫn đúng dòng vàng của scope `expression` (`ExprOperators.ts:71`) — worker chỉ trích dẫn dòng lân cận (`43-46`, `58`, `65-67`); scope `semantic` trích `analyzer-declare.ts:71` (vàng = `62`); scope `interactions` **loại** `WaitForText.ts` (vàng = `21`). `G3` scope “tasks” fail với nhãn ngược `FINDINGS: 0 bị gắn UNVERIFIED`.

Đây là **giới hạn năng lực model** của `qwen-text` (Ornith‑1.5‑9B‑GGUF **Q4_K_M**, 9.2 B tham số), **không** sửa được bằng code mà không **làm yếu** benchmark (vi phạm scope lock). Vì vậy `ΔH` được đo so với `r2` (cùng model, cùng benchmark) ⇒ `ΔH = +1.34` ở lần 4 (vẫn `≤ +2` ⇒ nhánh regression **PASS**); nếu đo so với `r1` (`H = 33.34`, G4 = 94, G3 = 25, G5 = 27) thì `r2` đã là baseline hợp lệ hơn — và với model này, `r3` **không thể** đạt bar golden (`G2=0` vì không trích đúng dòng vàng, `G4=82%` vì worker tự mâu thuẫn) ⇒ cần **model mạnh hơn** (và context rộng hơn) cho UAT `r3`.

#### Lần 5 — `preuat-qwen16k-r3` (bundle `85276DA4…C627ED`, **sau** khi vá 2 lỗi code thật của §14) ⇒ **CODE FAIL (exit 1)** — `G4` (mẫu A) / `G4` + `G1B` + `DH` (mẫu B)

> **Vì sao 2 mẫu:** `G4` là số đo trên **9–11 worker** ⇒ **1 worker bẩn = 11 điểm** ⇒ một mẫu đơn không phân biệt được “nhiễu model” với “hồi quy code”. Vì vậy đã đo **2 mẫu** (cùng build, cùng `--prev scorecard-r2.json`, cùng tag `r3`); **cả hai đều FAIL** ⇒ kết luận dưới đây **không** phải kết quả của một mẫu may mắn.

| Số đo | Mẫu A (11:30) | Mẫu B (12:52) |
|--------|----------------|----------------|
| coordTabId | `85ed1266-4f91-4b23-b261-86d5ab993c68` | `0a8fb22d-d569-4dbc-b166-579bb95be4e9` |
| coordinator transcript | `2026-12-06T11-30-47-793Z_01a24b1e-ed6f-73b3-8498-c2569924f039.jsonl` | `2026-12-06T12-52-43-793Z_01a24b69-f090-70ae-bd90-28f0a64a2cc5.jsonl` |
| thời gian / token / worker | 266 s · 288.877 token · 10 worker transcript · **9** row index | 161 s · 374.184 token · 11 worker transcript · 11 row index |
| `H(s)` / `ΔH` | **40.34** / **+2.00** (`≤ +2` **PASS**) | **41.17** / **+2.83** (**FAIL** `> +2`) |
| G1 / G2 / G3 / G4 / G5 | **100** / 0 / 25 / **78** / 16.4 | **100** / 0 / 25 / **73** / 16.6 |
| I1 / I2 / I3 / HV | **OK / OK / OK** / 0 | **OK / OK / OK** / 0 |
| `G1B` | **PASS** — `source=coordinator-report stop=stop chars=2968` ⇒ **báo cáo THẬT** của coordinator (lần đầu không bị mất) | **FAIL** — `source=coordinator-report stop=length chars=0` ⇒ báo cáo bị mất |
| Tiêu chí FAIL | `G4` (`78% < 85%`) + regression `G4` (drop 13 > 10) | `G1B` + `G4` (`73% < 85%`) + `DH` (+2.83) + regression `G4` (drop 18) |
| Bộ đo | 0 cold‑start 400 · 0 duplicate kbId · 0 recall fail · 0 env death | 0 cold‑start 400 · 0 duplicate kbId · 0 recall fail · 0 env death |
| **“Synthesize the following parts…”** | **0** | **0** |
| **max `usage.input`** | **3.128 / 16.384** (lần 4: 16.289) | **1.996 / 16.384** |

> **Artifact của 2 mẫu:** runner ghi đè file theo tag ⇒ **mẫu B** là file "đang" (`scorecards/e2e-preuat-qwen16k-r3.{json,gate.json}` + `evidence/tier1/live-e2e-full-preuat-qwen16k-r3.log`), **mẫu A** được **giữ bản sao** trước khi chạy mẫu B (`scorecards/e2e-preuat-qwen16k-r3.sampleA.{json,gate.json}` + `evidence/tier1/live-e2e-full-preuat-qwen16k-r3.sampleA.log`) ⇒ **không** mất bằng chứng của mẫu nào. Baseline `scorecard-r0/r1/r2` **không** bị đụng (byte‑exact).

**Bằng chứng đọc từ transcript THẬT của lần 5 (đây là bằng chứng của 2 lỗi đã vá):**

1. **Lỗi A đã hết — bằng chứng trực tiếp trên transcript:** transcript coordinator của **cả hai** mẫu có **0** prompt `"Synthesize the following parts into a coherent final answer:"` (lần 4 có **2**) ⇒ `shouldAutoChunk` (marker `[SYSTEM NOTE]` / `[ORIGINAL USER REQUEST` / `--- [PEER INBOUND` + cờ `disableThinking`/`synthesisMode`) + lớp an toàn `runChunkedTurn` (≤1 chunk hoặc ≤1 phần có nội dung ⇒ **không** gọi synthesis) **đã chạy thật trên production path**.
2. **`usage.input` không còn chạm sát cửa sổ context:** max `usage.input` = **3.128** (mẫu A) / **1.996** (mẫu B) token ⇒ **không** còn hiện tượng 16.289/16.384 của lần 4 ⇒ không còn “lượt cuối chỉ còn 1 token output”.
3. **Báo cáo coordinator của mẫu A là bản THẬT (2.968 ký tự), không phải fallback:** `source=coordinator-report stop=stop` ⇒ `G1B=PASS`; nội dung là bản tổng hợp tiếng Việt thật (9 worker, 4 scope, 2 GAP nêu đúng tab) ⇒ **vòng 4 đã mất báo cáo** ở chính lỗi A (lượt synthesis gửi lại chính báo cáo đã viết ⇒ `stop=length` ⇒ 0 text).
4. **`G4` vẫn là lỗi MODEL (không phải hồi quy của 2 lỗi đã vá):** mẫu A: 7/9 worker sạch, 2 bẩn (`682589f6`, `81b91496`); mẫu B: 8/11 worker sạch, 3 bẩn (`4f6cb231`, `5c1357b3`, `0fc8eadb`). **Tất cả** worker bẩn đều có `error = "GAP — synthesis truncated after reading N files"` + `systemCheck = "[SYSTEM-CHECK UNVERIFIED — unstructured thinking fallback]"` ⇒ worker **bị cắt trước khi kết luận** (cap reasoning / tool call `submit_finding` bị abort) ⇒ nhãn UNVERIFIED của host là **đúng**, không có worker nào bị host gắn nhãn sai ⇒ đúng bằng chứng lần 3/lần 4 (nguyên nhân nằm ở model, không nằm ở host).
5. **`G2=0`/`G3=25` là giới hạn trích dẫn của model:** `claimedTabs` **rỗng** ở cả 3 scope bug ⇒ **không worker nào** trích dẫn dòng vàng ⇒ golden bug **không** bị host từ chối (khác lần 4, nơi scope `interactions` bị hạ vì `TypeError` — lỗi B đã vá).

**3 phát hiện MỚI (chưa vá — đề nghị vòng 6, nằm ngoài scope 2 lỗi của vòng 5):**

| # | Hiện tượng | Bằng chứng | Nhận định |
|---|-----------|-----------|----------|
| N1 | `G1B` là **xổ số**: lượt coordinator **sau** thinking‑cap đầu tiên vẫn **giữ reasoning ON** (seam `disableThinking` của vòng 4 chỉ phủ lượt **cuối** — `signal.abortOnCap === false`) ⇒ lượt sau tool‑call có thể đốt hết output‑budget và chết `stop=length` với 0 text | mẫu B: `#6 aborted think(4003)` → `#7 user(4310)` → `#8 toolUse think(653) + worker_findings_recall` → `#11 stop=length think(3484) text=0`; transcript **không** có `thinking_level_change` nào trong lúc chạy ⇒ seam **không** kích hoạt | seam phải **bám theo cả chuỗi continuation** của coordinator, không chỉ lượt cuối — nhưng cần cân nhắc: tắt reasoning sớm có thể khiến coordinator **không** gọi `worker_findings_recall` nữa ⇒ cần thiết kế lại (chưa vá ở vòng 5) |
| N2 | 1 worker chết vì **EPERM** khi rename `evidence-ledger.json.tmp` (Windows file lock) ⇒ 10 transcript nhưng chỉ **9** row index (mẫu A) | `EPERM: operation not permitted, rename '…\.pi\sessions\b573e8c1-…\evidence-ledger.json.tmp' -> …` | ghi ledger **không** an toàn khi nhiều tiến trình chạm file ⇒ cần rename atomic có retry / lock |
| N3 | `G4` có **độ phân giải 11 điểm/worker** trên mẫu 9–11 worker ⇒ bar `≥85%` ⇔ cho phép **≤1** worker bị cắt ⇒ với model 9B, điều kiện này gần như **xổ số** | mẫu A 78% (2/9 bẩn) · mẫu B 73% (3/11 bẩn) · lần 3 82% (2/11) · lần 4 82% (2/11) | cần **model mạnh hơn** (hoặc ngân sách lượt worker lớn hơn) cho UAT; **không** sửa được bằng code mà không làm yếu benchmark (scope lock) |

---

## 13. Vòng 4 — P0‑E `disableThinking` (coordinator không còn đốt budget vào `<think>`) + 2 lỗi P2 của runner

### 13.1 Kiểm tra lại đề xuất vá (user review) — mục nào **còn**, mục nào **đã hết**

| # | Đề xuất | Trạng thái **đo được** trên code hiện tại | Bằng chứng |
|---|---------|--------------------------------------------|------------|
| P0‑1.1 | `visibleTextOf` lấy `collector.thinking` làm báo cáo ⇒ rò độc thoại + bỏ qua fallback | **ĐÃ HẾT** (và **chặt hơn** đề xuất): `reportChannelText()` trả **chỉ** `collector.text` cho **MỌI** stop reason ⇒ không có text ⇒ **không** có báo cáo ⇒ `deliverFallbackCoordinatorReport()` ⇒ artifact `source=fallback-coordinator-report`. Đề xuất giữ fallback `thinking` khi `!hasWorkers` **không** được áp dụng (nó **mở lại** đúng lớp false‑PASS đã vá). | `extension/src/pi-workflow/session-host/coordinator-report-channel.ts` · `turn-visible-prompt.ts:82‑96` · live run `preuat-qwen16k-fix2`: message cuối `txt=3260` (tiếng Việt thật), **không** có monologue nào trong artifact |
| P0‑1.2 | `disableThinking` cho lượt tiếp nối cuối của coordinator | **CÒN** ⇒ đã vá ở vòng này (§13.2) | `SessionTurnOptions` **không** có `disableThinking`; `turn-executor-run.ts` chỉ bật tắt reasoning khi `lockAllTools` |
| P2‑1 | `finishRun` = 22 dòng (> 20 SLOC) + `scripts/uat/*.mjs` không được quét bởi size gate | **CÒN** ⇒ đã vá (§13.3) | `size-scan.cjs` ⇒ `FAIL scripts/uat/tier2-live-llm-e2e.mjs: 199 lines | long fns: finishRun@147 (22 lines)`; `Get-TouchedFileList` chỉ quét `extension/src/**/*.ts` |
| P2‑2 | `defaultPrev()` bị rơi ở lệnh gọi gate | **CÒN (tiềm ẩn)** ⇒ đã vá (§13.4) | `finishRun` gọi `runGate({ ...args, … })` — `args.prev` là `null` khi không truyền `--prev` ⇒ `gateArgs` **không** có `--prev` ⇒ `regressionGate` trả `applicable:false` + `REG … SKIPPED — not applicable` + **pass** ⇒ nhóm regression bị **bỏ qua âm thầm** |

### 13.2 [P0‑E] Lượt cuối của coordinator chạy **KHÔNG** suy nghĩ (`disableThinking`)

- **Seam:** `extension/src/pi-workflow/pi-workflow-adapter/stream-loop-continuation.ts` — `applyLoop()` (lượt tiếp nối LOOP) ⇒ `loopContinuationOpts(ctx, signal)`: khi `ctx.isCoordinator === true && signal.abortOnCap === false` (đúng lượt cuối mà `stream-loop-should-continue.ts` cấp) ⇒ `{ disableThinking: true }`.
- **Host:** `extension/src/pi-workflow/session-host/types-turn.ts` ⇒ `SessionTurnOptions.disableThinking?: boolean`; `turn-executor-run.ts` ⇒ `const forced = opts?.lockAllTools === true || opts?.disableThinking === true;` ⇒ `setThinkingLevel('off')` **trước** lượt và **khôi phục** trong `finally` (kể cả khi lượt ném lỗi).
- **KHÔNG khóa tool** ⇒ coordinator vẫn gọi được `worker_findings_recall`.
- **Tách module (chuẩn ≤200 dòng/file):** seam thinking‑level chuyển sang `session-host/turn-thinking-level.ts` ⇒ `turn-executor-run.ts` 204 dòng/22 SLOC ⇒ **158 dòng / 0**; `runOwnTurn` không còn vượt 20 SLOC.

### 13.3 [P2‑1] Size gate phải quét **đường gate** (`scripts/uat/*.mjs`)

- `scripts/uat/tier2-live-llm-e2e.mjs` **tách** module: `gateArgs` + `runGate` + `gateVerdict` ⇒ `scripts/uat/tier2-live-e2e-gate-run.mjs` (51 dòng) ⇒ runner còn **175 dòng**, `finishRun` **≤20 SLOC**.
- `scripts/uat/tier1/verify-tier1-files.ps1` ⇒ `Get-TouchedFileList` **quét thêm** `scripts/uat/live-e2e-*.mjs` + `scripts/uat/tier2-*.mjs` (đường Pre‑UAT gate) ⇒ **209 file / 0 vi phạm**.
  > **Ghi chú fail‑loud:** lần chạy đầu của #17 quét **toàn bộ** `scripts/uat/*.mjs` ⇒ bắt được **2 vi phạm có sẵn** ở script legacy (`llm-stub.mjs` 37+27 SLOC; `uat-drive.mjs` 426 dòng) ⇒ `GATE_FAIL=1`. Các script đó **không** nằm trong đường gate ⇒ **không** ép chuẩn mới lên chúng ở vòng này (ngoài scope lock) ⇒ thu hẹp đúng theo spec (`live-e2e-*` + `tier2-*`) ⇒ #18/#19 **0 vi phạm**. Không skip, không hạ test.

### 13.4 [P2‑2] Baseline đã resolve **phải** tới được gate

`gateVerdict(args, paths, coordTabId, prev)` ⇒ `runGate({ ...args, prev, coordTabId, tag })` ⇒ `gateArgs` **luôn** có `--prev <baseline>` ⇒ nhóm regression (`ΔH ≤ +2` + `G4` drop) **không** còn bị bỏ qua âm thầm khi người chạy không truyền `--prev` (baseline lấy từ `defaultPrev()`).

### 13.5 Bằng chứng

| Hạng mục | Kết quả |
|----------|---------|
| Test mới | `…-falsepass-round4.test.ts` (**6 test**: seam `disableThinking`, **không** khóa tool, worker không bị ảnh hưởng, host tắt/khôi phục reasoning, fail‑safe khi lượt ném lỗi) + `…-falsepass-round2-worker.test.ts` (+**1 test**: baseline resolve tới gate) ⇒ **44/44 PASS** (5 file) · targeted **90 file / 579 test** · tsc extension **0** |
| Mutation proof | `evidence/tier1/mutation-proof-preuat-falsepass-round4.mjs` ⇒ **3/3 PROVEN** (M11a seam reasoning ON · M11b host bỏ qua cờ · M12 runner rơi baseline) + restore **byte‑exact** — log: `evidence/tier1/mutation-proof-preuat-falsepass-round4.log` |
| Size gate | 9 file đã đụng ⇒ **0 vi phạm**; `scripts/uat/tier1/verify-tier1-files.ps1` ⇒ **209 file / 0** |
| Canonical gate | #17 **FAIL** (bắt 2 vi phạm legacy — fail‑loud) · #18 + #19 PASS (bundle `A02E8D97…3ECE`) · **#20 + #21 = CẶP DETERMINISTIC TRÊN TRẠNG THÁI CUỐI** (sau khi thêm test tích hợp "cờ đi tới provider"): `GATE_FAIL=0` cả hai · targeted **90 file / 580 test** · full vitest **753 file / 5819 pass + 2 skip / 0 fail** · size **209 file / 0** · package+install OK · **bundle SHA `A02E8D97CEB545C379E7FB9260A3339FC355B56377F0A7141749D596690D3ECE` (22.115.231 byte)** repo == installed **byte‑exact** · markers 17/17 + 12/12 · residue 0 · dead export 0 — logs: `evidence/tier1/canonical-gate-run20.log` + `…run21.log` |
| Preflight | `PREFLIGHT: OK exit 0` — `modelId=qwen-text` · `nCtx=16384` · `loadedModels=qwen-text` · MCP `127.0.0.1:9183/mcp` 19 tool · `memGetId=619975` · `bundleSha A02E8D97…3ECE` (khớp canonical #18/#19) |
| **Case âm (trên code vòng 4)** | `node scripts/uat/live-e2e-gate.mjs 4aff80cd-3871-4927-89cf-8b3b8d3d78ac --mode smoke --tag negative-4aff80cd-fp4` ⇒ **CODE FAIL exit 1** — `FAIL G1B … source=coordinator-report stop=length chars=2`; **14 tiêu chí khác vẫn PASS** (AC1–AC4, COORD, G1, I1/I2/I3, HV, G4=100%, IDX, CS, KB, RC, ENV) ⇒ gate vẫn **bắt đúng** run giả‑PASS cũ sau khi vá vòng 3+4 — log: `evidence/tier1/negative-case-4aff80cd-gate-fp4.log` |
| **Bằng chứng live P0‑E** | transcript coordinator lần 4: từ 07:22:14 (sau thinking‑cap) **mọi** message `thk=0`; message cuối ghi **`"thinkingLevel": "off"`** ⇒ cờ đi **tới provider**; `usage.input=16.289/16.384` ⇒ lượt cuối hết chỗ ⇒ `output=1`, `stopReason=length` ⇒ nguyên nhân còn lại là **context 16K cạn kiệt**, **không** phải reasoning |
| Scorecard đóng băng | `scorecard-r0-baseline.json` `C0C65603…B60F` · `scorecard-r1.json` `59D96468…4B14` · `scorecard-r2.json` `77BD1E06…81AF` — **byte‑exact, không đổi** ⇒ lần đo tiếp vẫn tag **`r3`** |
| Git | HEAD `ebfda683` · **0 staged** · toàn bộ **UNCOMMITTED** (1.534 file đổi) · KHÔNG `git add`/`commit`/`stash`/`reset`/`checkout` |
| Benchmark | tag `preuat-qwen16k-r2` ⇒ **CODE FAIL exit 1**, **chỉ** `G4=82% < 85%` (13/14 PASS): `H(s)=39.68` · `ΔH=+1.34` · G1=100 G2=0 G3=25 **G4=82** G5=19.5 · I1/I2/I3=OK · HV=0 · `G1B=PASS` (`source=fallback-coordinator-report stop=length chars=0`, báo cáo 10.780 ký tự **đã giao thật**) · 495 s · 708.994 token · 11 worker transcript · 11 row index — xem §12.6 "Lần 4" |

---

## 14. Vòng 5 — 2 lỗi code thật: auto‑chunk của lượt **control** + built‑in runtime bị coi là symbol workspace

### 14.1 Lỗi A [P0] — lượt **control** của host bị **auto‑chunk** rồi gọi synthesis thừa

- **Hiện tượng (artifact THẬT của lần 4, tab `ee20d4f6`):** transcript coordinator cho thấy **2** prompt `"Synthesize the following parts into a coherent final answer:"`.
  - lượt chunk #1: các câu trả lời chunk = `[3122, ""]` ⇒ `synthesizeChunks` **loại bỏ** phần rỗng ⇒ chỉ còn **1** phần có nội dung ⇒ lượt synthesis **100% thừa** ⇒ nó gửi lại **chính báo cáo 3.122 ký tự đã viết xong** làm prompt ⇒ coordinator đốt **4.659** ký tự reasoning và chết `stop=length` với **0 text** ⇒ **báo cáo bị mất**;
  - lượt chunk #2: prompt synthesis dài **6.815** ký tự ⇒ `usage.input` nhảy từ 2.960 lên **16.289/16.384** ⇒ lượt sau chỉ còn **1 token** output.
- **Nguyên nhân gốc:** `shouldAutoChunk()` **không** biết lượt **control** của host (lượt tiếp nối thinking‑cap / lượt synthesis / lượt peer‑inbound) là **lệnh**, không phải **tài liệu** để chia ⇒ nó bị chia ⇒ và đường chunked **luôn** gọi thêm 1 lượt model để “tổng hợp” dù **không có gì để tổng hợp**.
- **Cách sửa (2 lớp, đúng gốc):**
  1. `session-host/turn-chunk-decision.ts` (tách riêng để test được): `CONTROL_TURN_MARKERS = ['[SYSTEM NOTE', '[ORIGINAL USER REQUEST', '--- [PEER INBOUND']` + `optionsForbidChunking()` (`disableThinking`/`synthesisMode`) ⇒ `shouldAutoChunk(effectiveText, shouldChunk, turnOriginTag, opts?)` trả `false` cho **mọi** lượt control; `turn-executor-run.ts` **truyền tiếp** `opts`.
  2. `session-host/turn-chunked.ts`: `hasNothingToSynthesize(chunks, parts)` ⇒ `chunks.length <= 1 || parts.filter(p => p.trim().length > 0).length <= 1` ⇒ **trả thẳng kết quả**, **không** gọi synthesis (lớp an toàn độc lập với quyết định chunk).

### 14.2 Lỗi B [P0] — `TypeError` (built‑in runtime) bị coi là **symbol workspace** ⇒ finding thật bị hạ

- **Hiện tượng (artifact THẬT của lần 4, worker `cf1140d9`, kb `#654276`):** report trích `e2e/src/screenplay/interactions/withWorkbench.ts:37` và mô tả “uncaught `TypeError` at `getWorkbench()`”; **mọi** file/dòng/symbol đều **thật**, nhưng `TypeError` khớp quy tắc PascalCase của `looksLikeCodeSymbol` và **không** tồn tại trong repo ⇒ host ghi `[SYSTEM-CHECK UNVERIFIED — not found: TypeError]` ⇒ **mất 1 finding thật** (dòng G4 của scope `interactions`).
- **Nguyên nhân gốc:** built‑in của runtime (JS/TS/Node/Web) là một phần của **ngôn ngữ**, không phải của **workspace** ⇒ nó **không thể** “not found” trong repo.
- **Cách sửa (đúng gốc, không nới check):** module mới `peer/finding-citations-builtins.ts` (`BUILTIN_RUNTIME_TOKENS` — 11 error class + 30 global, **chữ thường**, khớp qua `name.toLowerCase()`) ⇒ `peer/finding-citations.ts` (`looksLikeCodeSymbol`) loại chúng **trước** khi áp luật camelCase/PascalCase ⇒ symbol **bịa** (`FakeCustomError`, `nonexistentHelper`) **vẫn** bị trích và **vẫn** fail.

### 14.3 Test bắt buộc (replay artifact THẬT) + mutation proof

| Hạng mục | Kết quả |
|----------|---------|
| Test mới | `…-round5-chunk-continuation.test.ts` (**10 test**: 3.500 ký tự continuation có `[ORIGINAL USER REQUEST`+`[SYSTEM NOTE]` ⇒ `false`; peer‑inbound / `disableThinking` / `synthesisMode` ⇒ `false`; 1 chunk / 1 phần ⇒ `runOnce` **đúng 1 lần**; 2 phần thật ⇒ synthesis **vẫn** chạy) + `…-round5-builtin-symbols.test.ts` (**3 test**: replay report thật `cf1140d9` ⇒ `symbols` **không** có `TypeError` + `verifyFinding` ⇒ `verified:true`; `FakeCustomError` ⇒ `verified:false` + `not found: FakeCustomError`) ⇒ **13/13 PASS** |
| Test cũ — **fixture trung thực** (không hạ assertion) | 2 test cũ dùng fixture **không tạo ra nhiều chunk** (`join('\n')` ⇒ `chunkPrompt` trả **1** chunk) nên chỉ “đúng” **nhờ** lượt synthesis thừa (chính là bug) ⇒ fixture đổi sang **đoạn văn thật** (`join('\n\n')`) ⇒ assertion **giữ nguyên** và bây giờ **thật sự** kiểm tra “mọi chunk”. Vì file đã đụng ⇒ phải theo chuẩn **≤200 dòng/file, ≤20 SLOC/function**: `sa4e-445-blueprint-part-a.test.ts` **tách** thành `…-a.test.ts` (A1–A4, 168 dòng) + `…-a2.test.ts` (A5–A9, 195 dòng); `pi-agent-session-host.auto-chunk.test.ts` (mock factory 30 SLOC) ⇒ tách `…auto-chunk.mock.ts` (66 dòng) ⇒ **4 file / 0 vi phạm** |
| Mutation proof | `evidence/tier1/mutation-proof-preuat-falsepass-round5.mjs` ⇒ **4/4 PROVEN** (M13a control turn bị chunk lại · M13b cờ `disableThinking`/`synthesisMode` bị bỏ · M13c lượt synthesis thừa quay lại · M14 built‑in runtime lại thành symbol) + restore **byte‑exact** — log: `evidence/tier1/mutation-proof-preuat-falsepass-round5.log` |
| Size gate | 7 file đã đụng của vòng 5 ⇒ **0 vi phạm**; gate đầy đủ ⇒ **214 file / 0** |
| Canonical gate | #22 **FAIL** (fail‑loud: 2 test cũ fail vì fixture cũ **không trung thực** ⇒ sửa fixture + tách file, **không** hạ/skip test) · #23 + #24 = **CẶP DETERMINISTIC TRÊN TRẠNG THÁI CUỐI**: `GATE_FAIL=0` cả hai · targeted **95 file / 629 test** · full vitest **756 file / 5832 pass + 2 skip / 0 fail** · size **214 file / 0** · package+install OK · **bundle SHA `85276DA45F64478DA051E7D473E8CDADF735EAEE2EEB6303AD2E3F7831C627ED` (22.116.384 byte)** repo == installed **byte‑exact** · markers 17/17 + 12/12 · residue 0 · dead export 0 — logs: `evidence/tier1/canonical-gate-run23.log` + `…run24.log` |
| Preflight | `PREFLIGHT: OK exit 0` — `modelId=qwen-text` · `nCtx=16384` · `loadedModels=qwen-text` · MCP `127.0.0.1:9183/mcp` 19 tool · `memGetId=619975` · `bundleSha 85276DA4…C627ED` (khớp canonical #23/#24) |
| VSIX | `extension/sdlc-agents-4-enterprise-1.55.21.vsix` SHA‑256 `FF0A673F9B14F0E567B6C0B4C7E7AC9328E1E35FFAFC61B49B87C289E33BAE37` |
| Bằng chứng live | transcript coordinator lần 5 (cả 2 mẫu): **0** × `"Synthesize the following parts…"`; max `usage.input` **3.128** (mẫu A) / **1.996** (mẫu B) ⇒ lỗi A **đã hết** trên production path — xem §12.6 "Lần 5" |
| Scorecard đóng băng | `scorecard-r0-baseline.json` `C0C65603…B60F` · `scorecard-r1.json` `59D96468…4B14` · `scorecard-r2.json` `77BD1E06…81AF` — **byte‑exact, không đổi** ⇒ lần đo lần 5 vẫn tag **`r3`** |
| Git | HEAD `ebfda683` · **0 staged** · toàn bộ **UNCOMMITTED** · KHÔNG `git add`/`commit`/`stash`/`reset`/`checkout` |
| Benchmark | tag `preuat-qwen16k-r3` ⇒ **2 mẫu, cả hai CODE FAIL exit 1** — mẫu A: `G4=78%` (+ regression G4); mẫu B: `G1B` + `G4=73%` + `DH=+2.83` (+ regression G4) — **không** đạt `READY FOR USER UAT`; nguyên nhân đã khoanh vùng ở §12.6 "Lần 5" (3 phát hiện N1–N3) |

---

## 15. Vòng 6 — 5 trụ cột 16K: gỡ 5 nút thắt kiến trúc bóp cổ model nhỏ 16K

### 15.1 Mục tiêu vòng 6

Vòng 6 mở đầu bằng việc **soi thẳng 21 transcript worker + 2 transcript coordinator** của run `preuat-qwen16k-r3` (mẫu A `85ed1266…` · mẫu B `0a8fb22d…`) và xác định **5 nút thắt kiến trúc tự bóp cổ 16K** — theo chỉ thị chốt (NotebookLM source‑03): `0/21` worker kết thúc tự nhiên dù `maxIn` chỉ **7.371/16.384**, còn coordinator ngốn **~8.700 token static overhead trước Turn 1** (static sections **26.778 ký tự**). Mục tiêu vòng 6 là **gỡ đúng 5 nút thắt đó** để hệ thống đạt **READY FOR USER UAT** ngay trên **model nhỏ 16K** (`qwen-text` 9.2B, `nCtx = 16.384`) mà **KHÔNG nới lỏng bất kỳ tiêu chí gate nào** (không đụng `G1B`, `G4 ≥ 85%`, `[INCOMPLETE SYNTHESIS]`, `benchmark.mjs`, `scorecard-r0/r1/r2.json`). Nguồn sự thật: `evidence/notebooklm/source-03-vong6-directive.md`.

### 15.2 Trụ cột 1 — tách ngân sách eviction **CHAT** khỏi ngưỡng `mem_search` 5.500

- **Hiện tượng / root-cause:** `session-eviction-budget.ts:129` truyền **nhầm** `safe = memSafeThresholdTokens(opts)` (bị kẹp **5.500** cho `mem_search`) vào `performEviction(messages, opts, safe)` cho **cả** bước CHAT ⇒ worker 16K bị evict mất file ngay lượt 1 ở `75% × 5.500 = 4.125` token (~12,3K ký tự, tức là ngay sau Turn 1) ⇒ `dupRead = 1..5` ở **7/21** worker và `maxIn` không bao giờ quá **45%** cửa sổ 16K (chỉ thị §TRỤ CỘT 1).
- **Cách sửa đúng gốc:** `extension/src/pi-workflow/session-host/session-eviction-budget.ts` — tách **2 ngân sách**:
  - **Bước 1 & Bước 3** (compaction payload `mem_search`): **giữ nguyên** `safe = memSafeThresholdTokens(opts)` (≤ 5.500 trên 16K) ⇒ bảo toàn **100% contract vòng 2.5** (1 kết quả `mem_search` không bao giờ nuốt lịch sử chat);
  - **Bước 2** (CHAT / eviction `read_code_block`): `chatEvictionBudgetTokens(opts)` = `max(MIN_CHAT_BUDGET_TOKENS, min(opts.historyBudgetTokens, WORKER_16K_CHAT_BUDGET_CAP))` với `WORKER_16K_CHAT_BUDGET_CAP = 8.500` ở tier `nCtx ≤ 16.384` ⇒ luôn dưới ngưỡng headroom 70% (9.117) và chừa **> 7.000 token** cho thinking + output; khi `opts.historyBudgetTokens ≤ 5.500` (Coordinator, test vòng 2.5) thì `chatBudget` giữ nguyên `opts.historyBudgetTokens` ⇒ **0 hồi quy** test cũ.
- **Test bắt buộc + mutation:** `sa4e-445-uat-round6-pillar1-chat-budget.test.ts` (**6 test**) — worker 16K với `historyBudgetTokens = 9.500` **giữ nguyên 2 lượt** `read_code_block` (~5.000 token) không bị evict sớm, trong khi `mem_search` **vẫn** bị nén theo ngưỡng 5.500. Mutation `M1a` (STEP 2 dùng lại `safe`) + `M1b` (cap 16K bị hạ về 5.500) ⇒ **2/2 PROVEN**.

### 15.3 Trụ cột 2 — **không** hard-abort ở lần covered/subset read đầu tiên

- **Hiện tượng / root-cause:** worker `11-42-00-137` (`tools=4, dupRead=0, in=5544`) và `13-00-14-730` (`tools=6, dupRead=0, in=6618`) chết ngay Turn 2, trước khi kịp phân tích `analyzer-declare.ts`. Ở `repetitive-guard-reads.ts:175-190`, đọc trùng **y hệt** được chịu lỗi tới `MAX_IDENTICAL_READS = 3`, nhưng nhánh **covered/subset** (`isFullyCovered(ranges, effective)` — ví dụ Turn 1 đọc 1–100 trên file 88 dòng, Turn 2 hỏi tiếp 88–160 bị clamp về 88–88) lại gọi `tripCoverage()` ⇒ **hard-abort CẢ SESSION ở lần đầu tiên** (`count = 1`) ⇒ giết oan worker.
- **Cách sửa đúng gốc:** `MAX_COVERED_READS = 3` (đồng bộ `MAX_IDENTICAL_READS = 3`) + bộ đếm **per-session** trong module **MỚI** `extension/src/pi-workflow/session-host/repetitive-guard-covered-tracker.ts` (`Map` theo `sessionId` → `pathKey` → count, **giống** `evicted-reads-tracker.ts`; `MAX_TRACKED_FILES = 200` chặn RAM). **Vì sao per-session chứ không per-turn:** guard được tạo **LẠI mỗi lượt** (`createRepetitiveToolCallGuard` → `createGuardState` — "circuit breaker của một turn") ⇒ bộ đếm per-turn là **pass-through** (worker đọc lại 1 lần/lượt ⇒ không bao giờ bị bắt). Hook dọn RAM: `clearCoveredReads(sessionId)` trong `session-evidence-purge.ts`. Bảo vệ `READ_THRASH` (đọc past EOF lặp ≥ 3 lần) + `MAX_IDENTICAL_READS = 3` **giữ nguyên**.
- **Test bắt buộc + mutation:** `…-pillar2-covered-read.test.ts` (**7**) + `…-pillar2-covered-read-a2.test.ts` (**6**) ⇒ **13 test** (replay 1–88 rồi 88–160 **không** bị giết ở lần 1; lặp 3 lần vẫn bị chặn). Mutation `M2a` (`MAX_COVERED_READS` 3 → 1) + `M2b` (bộ đếm session-scoped luôn trả 1) ⇒ **2/2 PROVEN**.

### 15.4 Trụ cột 3 — coordinator 16K có **prompt slim** (preamble + 5 invariant + cap `project_context`)

- **Hiện tượng / root-cause:** coordinator `0a8fb22d`: `staticTotalChars = 26.778` (~6.695 token) — `preamble 126` + `tools 410` + `rules 2.236` + `docs 1.311` + **`addendum 20.388`** (toàn bộ manual Jira Transition, DOCX/Draw.io Attachment lặp 2 lần, 7 checklist BRD/FSD/TDD/STP/TEST-REPORT/UG/DPG, Code Intelligence Indexing manual) + `project_context 2.253` + `cwd 54` ⇒ coordinator mất **53% cửa sổ 16K (~8.700 token) trước Turn 1**.
- **Cách sửa đúng gốc (3 lớp):**
  1. module **MỚI** `extension/src/pi-workflow/peer/small-tier-coordinator-prompt.ts` (120 dòng): `COORDINATOR_16K_PREAMBLE` (**318 ký tự**, đo thật) **thay thế** preamble mặc định của Pi SDK trên tier small ⇒ SDK **không** phát `tools`/`rules`/`docs` nữa (~4.083 ký tự giải phóng); `buildSmallTierCoordinatorPrompt(workspaceRoot, role)` = **1.241 ký tự** (đo thật, ≤ 1.800 theo chỉ thị) giữ đúng **5 nhóm invariant**: **ROLE / GROUNDING / CITATIONS / LANGUAGE / KB ON‑DEMAND**. Nối tại `create-host-context.ts` (prompt) + `host-resources.ts` (preamble).
  2. **bản vá bổ sung #1** — module **MỚI** `extension/src/pi-workflow/session-host/small-tier-coordinator-context.ts`: bản đầu **CHỈ** cắt preamble + addendum mà **bỏ sót `AGENTS.md`** (mục `project_context`) ⇒ đo thật trên workspace thật: **26.778 → 7.585 ký tự**, vẫn **> 3.000** ⇒ vá bằng **ngân sách KÝ TỰ còn lại** (`COORDINATOR_16K_STATIC_CHAR_BUDGET = 3.000` − preamble − prompt − cwd − `COORDINATOR_16K_SECTION_RESERVE = 300` − path chars) ⇒ `capCoordinatorProjectContext()` **tái dùng `capBaseAgentsFiles`** (cùng reducer của base cap ⇒ không sinh thuật toán cắt thứ hai; các dòng bảo mật `NON_STRIPPABLE_RE` của SA4E‑411 BR‑05 được giữ).
  3. **bản vá bổ sung #2 — cờ TƯỜNG MINH `phaseScoped` (phát hiện của SM — trụ cột 3 là NO‑OP trên live path):** guard cũ key theo `!opts.phase` ⇒ **luôn false** trong production, vì `chatStateFor()` (`pi-workflow-state-store.ts:68`) **luôn** set `currentPhase: 'requirements'` (mặc định) ⇒ slim prompt + cap `project_context` **KHÔNG BAO GIỜ** chạy trên chat path. FIX đúng gốc = **cờ TƯỜNG MINH additive `phaseScoped`**: `PipelineState.phaseScoped?` (`types/pi-workflow-state.ts:14`) được set **ONLY** ở `invoke(ticketKey, phase)` khi `phase` khác rỗng (`pi-workflow-adapter/adapter-session-turns.ts:58`) ⇒ truyền qua `turnHostOptions` (`adapter-session-turn-host.ts:51`) ⇒ `SessionHostOptions.phaseScoped?` (`session-host/types.ts:33`) ⇒ guard `isSmallTierCoordinator` dùng `ctx.phaseScoped === true` (`peer/small-tier-coordinator-prompt.ts:100`).
     - **BẤT BIẾN của bản vá #2:** ticket path (phase **tường minh**) giữ **FULL prompt + FULL `project_context`** (manual SDLC vẫn cần) · chat path 16K mới slim · peer worker & tier > 16K **không** đổi.
  > **Lesson 1 — phải đo trên workspace CÓ `AGENTS.md`, không đo workspace hermetic.** Lần đầu đo trên workspace hermetic **không** có `AGENTS.md` ⇒ báo "đã đạt ≤ 3.000" ⇒ **false‑PASS của chính bản vá**; chỉ khi đo trên workspace **thật** (có `AGENTS.md`) mới thấy 7.585 ký tự ⇒ fixture test bắt buộc phải có `AGENTS.md` ≥ 6.000 ký tự (test `-a3`).
  > **Lesson 2 — guard dựa trên *giá trị mặc định* là NO‑OP; phải có cờ TƯỜNG MINH.** `phase` có mặc định ⇒ `!phase` **luôn** false ⇒ fix "đúng ý" mà **không chạy** trên live path. Bài học chung: mọi guard phải phân biệt *"phase được set TƯỜNG MINH"* với *"phase = giá trị mặc định"* — ở đây là cờ `phaseScoped`.
- **Test bắt buộc + mutation:** `…-pillar3-coordinator-prompt.test.ts` (**8**) + `-a2` (**5**) + `-a3` (**6**, bản vá #1 — cap `project_context`) + `-a4` (**7**, bản vá #2 — cờ `phaseScoped`) + `-a5` (**3**, phép đo ở **loader thật** `DefaultResourceLoader`) ⇒ **5 file / 29 test PASS**. Mutation `M3a` (mất slim prompt ở `create-host-context.ts`) + `M3b` (mất custom preamble ở `host-resources.ts`) + `M3c` (prompt phình > 1.800 chars) + **`M3d`** (mất cap `project_context`) + **`M3e`** (guard key lại theo `phase` ⇒ tái lập bug no‑op live path) ⇒ **5/5 PROVEN**.

### 15.5 Trụ cột 4 — chống `<tool_call>` rác ở forced turn + **1‑shot Format Repair**

- **Hiện tượng / root-cause:** **5/5** worker bị `[INCOMPLETE SYNTHESIS]` ở mẫu A & B (`682589f6`, `81b91496`, `4f6cb231`, `5c1357b3`, `0fc8eadb`) đều kết thúc `stop=stop, thk=0` ở forced turn nhưng gõ **raw `<tool_call><function=…>`** dạng text ⇒ không có trích dẫn ⇒ report không hợp lệ ⇒ rơi về fallback.
- **Cách sửa đúng gốc (bổ sung — KHÔNG nới lỏng guard):**
  1. `peer/worker-thinking-cap.ts` (`WORKER_SYNTHESIS_DIRECT_PROMPT`): `"submit_finding IDs"` → `"finding IDs"` (forced turn **khoá** mọi tool ⇒ nói "submit_finding" là sai ngữ nghĩa) + thêm câu `"NEVER emit <tool_call> or XML tags — output plain markdown text ONLY."`; **giữ nguyên** mọi cụm test đang assert (`Tools are DISABLED`, `NO accepted finding`, `FINDINGS: 0`, `Never invent a citation`, `FINDINGS: <n>`).
  2. `peer/worker-forced-turn.ts`: `runFormatRepair()` chạy **TỐI ĐA 1 lượt** sau forced turn, **chỉ** khi `hasRawToolCallXml(forced.text)` **và** text sau `stripRawToolCallXml` **vẫn** `needsVerifiedReport` ⇒ `lockAllTools: true` + `disableThinking: true` + prompt **3 dòng** (`formatRepairPrompt`) + nguồn duy nhất = **các file worker đã đọc**; chỉ nhận report **hợp lệ** (`adoptRepairText` chặn report rỗng) ⇒ nếu hỏng thì **vẫn** `[INCOMPLETE SYNTHESIS]`. Lượt forced turn **đầu tiên không đổi** (vẫn chạy, vẫn khoá tool, vẫn tính cap) ⇒ **không** có repair loop.
- **Test bắt buộc + mutation:** `…-pillar4-format-repair.test.ts` (**11 test**) — kích hoạt repair, khoá tool, tắt reasoning, **chỉ 1 lượt**, report rỗng bị từ chối, hỏng ⇒ giữ `[INCOMPLETE SYNTHESIS]`. Mutation `M4a` (xoá câu "NEVER emit `<tool_call>`") + `M4b` (bỏ lời gọi `runFormatRepair`) ⇒ **2/2 PROVEN**.

### 15.6 Trụ cột 5 — vá **3 lỗi P0** (report channel · reasoning coordinator · ledger rename) + bản vá banner 2 kênh

- **Hiện tượng / root-cause (3 lỗi P0 đã chứng minh ở vòng 5):**
  - **P0‑1** — `session-host/coordinator-report-channel.ts`: replay thật `0a8fb22d`: pre‑tool **113 ký tự** + `toolCalls [recall, recall]` + `finalStepText ""` + `stopReason "length"` ⇒ `reportChannelText` trả **113 ký tự pre‑tool** (scratchpad của model) ⇒ `isTruncatedOrEmptyDraft` trả **false** ⇒ báo cáo rác bị coi là báo cáo thật.
  - **P0‑2** — `pi-workflow-adapter/stream-loop-continuation.ts`: coordinator giữ **reasoning ON** ở chuỗi continuation sau thinking‑cap #1 (`signal.abortOnCap === false`) ⇒ đốt output‑budget (phát hiện **N1** ở §12.6 "Lần 5").
  - **P0‑3** — `peer/evidence-ledger.ts`: tên file tạm **`{target}.tmp` dùng chung** cho mọi writer ⇒ `EPERM` khi rename trên Windows ⇒ 10 transcript nhưng chỉ **9** row index (phát hiện **N2** ở §12.6 "Lần 5").
- **Cách sửa đúng gốc:**
  - **P0‑1**: `reportChannelText(collector, finalStepText?, toolCalls?)` — khi `(toolCalls?.length ?? 0) > 0` ⇒ trả **CHỈ** `finalStepText ?? collector.finalStepText ?? ''` ⇒ **KHÔNG** fallback về `collector.text` trước tool‑call; text rỗng ⇒ báo cáo rỗng ⇒ `deliverFallbackCoordinatorReport()` chạy (báo cáo tất định thay vì scratchpad).
  - **Bản vá banner 2 kênh (WP5)**: `session-host/turn-pump-session.ts` + `session-host/turn-pump.ts` — banner `⚠️` do **HOST** sinh ghi vào **CẢ** `collector.text` **VÀ** `collector.finalStepText`; nếu không, lượt có tool‑call (mà P0‑1 chỉ đọc `finalStepText`) **mất banner** ⇒ 2 test đỏ `turn-guards` / `turn-pump-post-trip`. **Lesson: notice do HOST sinh phải sống ở cả hai kênh.**
  - **P0‑2**: `loopContinuationOpts(ctx, signal)` bật `{ disableThinking: true }` cho coordinator **ngay từ thinking‑cap #1** (`ctx.isCoordinator === true && (signal.abortOnCap === false || signal.loopReason === 'thinking_budget_exceeded')`) ⇒ **KHÔNG** khoá tool (`worker_findings_recall` giữ nguyên) ⇒ **KHÔNG** ảnh hưởng worker.
  - **P0‑3**: `saveLedger(file)` — tên file tạm **duy nhất** `target.{pid}.{ts}.{rand4}.tmp`; `fs.renameSync` bọc **retry ≤ 5 lần** (backoff ngắn, đồng bộ) cho mã lỗi Windows `EPERM`/`EBUSY`/`EACCES`; lần cuối **fallback** `fs.writeFileSync(target, payload, 'utf8')`; dọn file `.tmp` trong `finally`.
- **Test bắt buộc + mutation:** `…-pillar5-report-ledger.test.ts` (**9**) + `-a` (**5**) + `-a3` (**4**) ⇒ **18 test**; mutation `M5a` (P0‑1 nhánh tool‑call) + `M5b` (P0‑2 reasoning tắt từ cap #1) + `M5c` (P0‑3 rename không retry) + `M5d` (WP5 banner không đồng bộ 2 kênh) ⇒ **4/4 PROVEN**.

### 15.7 Bằng chứng Tầng‑1 (deterministic)

| Hạng mục | Kết quả |
|----------|---------|
| Test mới | **12 suite / 77 test PASS** (`sa4e-445-uat-round6*`): trụ cột 1 = **6** · trụ cột 2 = **13** (7 + 6) · **trụ cột 3 = 29** (8 + 5 + 6 + 7 + 3 · **5 file**) · trụ cột 4 = **11** · trụ cột 5 = **18** (9 + 5 + 4) — tất cả là file `sa4e-445-uat-round6-pillarN-*.test.ts` trong `extension/src/pi-workflow/__tests__/` |
| Mutation proof | `evidence/tier1/mutation-proof-preuat-vong6-pillars.mjs` ⇒ **15/15 PROVEN** (13 cũ + **`M3d`** mất cap `project_context` + **`M3e`** guard key `phase` = no‑op live path) — log: `evidence/tier1/mutation-proof-preuat-vong6-pillars.log` |
| Restore / residue | Mọi file bị mutate được restore **byte‑exact** (SHA‑256 trước == SHA‑256 sau cho **12/12 file**) ⇒ **residue verify CLEAN (0 residue)** (`--- residue verify: CLEAN (0 residue) ---`) |
| **Đo thật — workspace THẬT của repo, đúng options live chat path** (`role: 'sm-agent'`, `nCtxDetected: 16384`, `phase: 'requirements'`, **KHÔNG** `phaseScoped`, `DefaultResourceLoader` **thật**) | `preamble 318 · addendum 1.264 · project_context 1.155 · cwd 54` ⇒ **TOTAL 2.791 chars ≤ 3.000** (trước bản vá: **7.585**) — file đo tạm đã **XOÁ**, residue 0 |
| Đối chiếu baseline r3 | static total **26.778 chars** (preamble 126 · addendum 20.388 · project_context 2.253 · tools 410 · rules 2.236 · docs 1.311 · cwd 54) ⇒ **−89,6 %** so với vòng 6 (**2.791**) |
| Size gate | size‑scan **13 file** vòng 6 ⇒ **0 vi phạm** (≤ 200 dòng/file, ≤ 20 SLOC/hàm) — đo bằng `scripts/uat/tier1/size-scan.cjs` |
| TypeScript | `npx tsc -p extension --noEmit` ⇒ **0 error** |
| Công cụ đo Tầng‑2 | `evidence/tier1/worker-stats-round6.mjs` (**199 dòng**, read‑only) + output r2/r3 (`worker-stats-preuat-qwen16k-r{2,3}.json/.md`) — đo coordinator static chars + `maxIn`/`maxCacheRead` + worker stats (naturalFinish / workingNaturalFinish / dupRead / guardAbort / EPERM / XML repair triggered & rescued). Kỳ vọng r3: static **26.778** ⇒ khớp baseline chỉ thị (**đã verify**) |
| **Canonical gate (full)** | `#25` ⇒ **PASS — `GATE_FAIL=0`** (log `evidence/tier1/canonical-gate-run25.log`): `SUMMARY: TSC_EXT=0 TSC_BACK=0 VITEST_TARGETED=0 VITEST_FULL=0 SIZE=0 PACKAGE=0 INSTALL=0 HASH=0 MARKER=0 FIX_MARKER=0 RESIDUE=0 DEAD=0 FIX_REAL=0` · targeted **107 file / 706 test PASS** · full vitest **768 file / 5909 pass + 2 skip / 0 fail** · size **244 file / 0 vi phạm** · package+install OK · **bundle SHA‑256 `C7576E34…F225` — repo == installed byte‑exact** · markers **17/17 + 12/12** · mutation residue **0** · dead export **0** + fix‑real **53/53** |
| **Số tiêu chí gate (live E2E r4)** | **19/19 tiêu chí gate PASS, 0 FAIL** (`PASS lines: 19` · `FAIL lines: 0`, đếm trực tiếp từ `evidence/tier1/live-e2e-full-preuat-qwen16k-r4.log`): **ANTI‑CHEAT 4/4** (AC1–AC4) · **HARD GATE 13/13** (COORD · G1 · G1B · I1 · I2 · I3 · HV · G4 · IDX · CS · KB · RC · ENV) · **REGRESSION 2/2** (DH · G4) |
| **Đo Tầng‑2 r4** (đọc từ `worker-stats-preuat-qwen16k-r4.md` + scorecard/gate r4) | coordinator static **2.785** (baseline 26.778 ⇒ **−89,6 %**) · `maxIn=3.244` / 16.384 · **dupReadTotal=6** (r3 = 17) · **guardAbort=0** · **EPERM=0** · **XML repair triggered=1 / rescued=0** ⇒ **[INCOMPLETE SYNTHESIS]=1** (worker `6ad5ec42`) · **naturalFinish=9/9** nhưng **workingNaturalFinish=0/9** (nuance trung thực: cả 9 worker kết thúc lượt làm việc bằng `error`/`aborted` rồi mới có forced turn) |

### 15.8 Bằng chứng Tầng‑2 (live E2E 16K) — **ĐÃ ĐO THẬT** (`preuat-qwen16k-r4`)

| Hạng mục | Số đo thật |
|----------|------------|
| Canonical gate (full — không `-SkipBuild`, không `-SkipFullVitest`) | **PASS — `GATE_FAIL=0`**. Log: `evidence/tier1/canonical-gate-run25.log` · `SUMMARY: TSC_EXT=0 TSC_BACK=0 VITEST_TARGETED=0 VITEST_FULL=0 SIZE=0 PACKAGE=0 INSTALL=0 HASH=0 MARKER=0 FIX_MARKER=0 RESIDUE=0 DEAD=0 FIX_REAL=0` · targeted **107 file / 706 test PASS** · full vitest **768 file / 5909 pass + 2 skip / 0 fail** · size **244 file / 0 vi phạm** · package+install OK · **bundle SHA‑256 `C7576E349B13318A4E1D52623D3AAE96E470C71F34A67B31AA3CC26E1441F225` (22.122.077 byte) — repo == installed BYTE‑EXACT** · markers **17/17 + 12/12** · mutation residue **0** · dead export **0** + fix‑real **53/53** · `gates-latest.json`: testFilesTotal 768, sizeViolations 0 |
| Live E2E `--mode full`, tag `preuat-qwen16k-r4` (đúng `qwen-text` 16K) | **PASS — exit 0, verdict "READY FOR USER UAT"** · **19/19 tiêu chí gate PASS, 0 FAIL** (`PASS lines: 19` · `FAIL lines: 0` — đếm trực tiếp từ `evidence/tier1/live-e2e-full-preuat-qwen16k-r4.log`): **ANTI‑CHEAT 4/4** (AC1 duration ≥10s — 227s · AC2 tokens >0 — 423736 · AC3 ≥2 worker transcript của run này — 9 · AC4 coordinator transcript found — `2026-12-07T00-46-00-530Z_01a24df6-f751-72c3-8c6e-4a833cc85b3d.jsonl`) · **HARD GATE 13/13** (COORD · G1 · G1B · I1 · I2 · I3 · HV · G4 · IDX · CS · KB · RC · ENV) · **REGRESSION 2/2** (DH · G4). `coordTabId=45727439-d09e-48ac-8972-a2616f6939a7` · coordinator transcript `2026-12-07T00-46-00-530Z_01a24df6-f751-72c3-8c6e-4a833cc85b3d.jsonl` · duration **988 s** (run wall‑clock; gate AC1 đếm **227 s**) · **423.736 token** · **9 worker transcript** · **9 row index** · 4 scope · `timedOut=false` · `errorCount=0` · log `evidence/tier1/live-e2e-full-preuat-qwen16k-r4.log` · artifact `scorecards/e2e-preuat-qwen16k-r4.json` + `…r4.entry.json` + `…r4.gate.json` |
| Gate table `H(s)` / `ΔH` | **H(s)=38.51** (rawH 38.51, componentSum 38.51) · **ΔH=+0.17** (so với baseline `scorecard-r2.json`) · `P_hard=0` · `penalty=0` · `hardViolations=0` · `recommendation=PROGRESS` (`\|ΔH\| < 5`) · `shipReady=false` trong scorecard (H chưa đạt ngưỡng ship) — **gate hard vẫn PASS vì H không phải tiêu chí hard‑gate** · nhánh REGRESSION `DH` **PASS** (ΔH ≤ +2) |
| Gate table `G1` / `G1B` / `G2` / `G3` / `G4` / `G5` | **G1=100** (delivery; lastStop=`stop`, lastTextChars=5430) · **G1B=PASS** (`source=coordinator-report stop=stop chars=5430` ⇒ báo cáo thật, KHÔNG phải fallback) · **G2=0** (claimedScopes 0/3, falseRejections 0) · **G3=25** (metScopes 1/4; userMetScopes 0/4) · **G4=89** (cleanWorkers **8/9**) · **G5=22.5 s** (forcedTurns 9, totalForcedSeconds 202,4, maxForcedSeconds 36,8) |
| Gate table `I1` / `I2` / `I3` | **I1=OK** (tsc 0/0, 5909 test pass, 768 file, 0 size violation) · **I2=OK** (count 0) · **I3=OK** (lastStopReason=`stop`, finalReportChars 5430, delivered=true) · **HV=0** · **CS/KB/RC/ENV = 0/0/0/0** · **IDX** = 9 row |
| Worker stats (natural finish · dupRead · guardAbort · EPERM · XML repair triggered & rescued) | **naturalFinish=9/9** · **workingNaturalFinish=0/9** (tất cả 9 worker kết thúc lượt làm việc bằng `error`/`aborted` rồi mới có forced turn — nuance trung thực) · **forcedTurn=9** · **guardAbort=0** · **dupReadTotal=6** (r3 = 17 ⇒ **−65 %**) · **EPERM=0** (ledger P0‑3 đã hết) · **XML repair triggered=1 / rescued=0** ⇒ **[INCOMPLETE SYNTHESIS]=1** (worker `6ad5ec42`, lý do G4: "nhãn ngược: FINDINGS: 0 bị gắn UNVERIFIED"). Công cụ: `evidence/tier1/worker-stats-round6.mjs` → output `evidence/tier1/worker-stats-preuat-qwen16k-r4.json` / `.md` |
| Coordinator static sections (total chars · preamble · addendum · `project_context`) + `maxIn` | **staticTotalChars=2.785** (baseline r3 = **26.778** ⇒ **−89,6 %**) · preamble **318** · addendum **1.258** · `project_context` **1.155** · coordinator **maxIn=3.244** / 16.384 (mọi session: maxInAll=8.566) · maxCacheRead coordinator=4.867 / all=8.293 · **0 × `"Synthesize the following parts"`** trong transcript coordinator (6 hit còn lại thuộc session cũ 2026‑12‑06 của vòng 4–5, KHÔNG thuộc r4) · coordinator assistant stopReason = {toolUse 8, aborted 2, stop 1} · **thinking chars = 0 ở toàn bộ 9 lượt continuation** sau thinking‑cap #1 (`thinkingLevel=off` × 9) ⇒ **P0‑2 `disableThinking` chạy thật**; tổng `thinkingCharsTotal` = **6.518** (4.002 ở lượt **trước** cap `stop=aborted`/`medium` + 2.516 ở lượt **cuối** `stop=stop`/`medium`) |
| `delivered-report.json` (trích đoạn) + exit code | File `.pi/sessions/45727439-d09e-48ac-8972-a2616f6939a7/delivered-report.json` · shape `{deliveredAt, source, report}` · `deliveredAt=2026-12-07T01:02:26.185Z` · **`source=coordinator-report`** · `report` dài **5.430 ký tự**. Trích đoạn mở đầu: *"I have exhausted the recall budget and confirmed all 10 worker runs (both rounds) returned **NO FINDINGS**. Per my role boundary and the citation contract, I will **not** run any more tools — I will now synthesize the final report from the recalled results."* → *"# 📋 BÁO CÁO REVIEW — 4 SCOPE (Session 2026-12-07)"* → *"## ⚠️ KẾT LUẬN TRỰC TIẾP — **Không tìm thấy bug nào.** Cả 4 scope đã được 10 worker review hoàn chỉnh, tất cả đều trả về NO FINDINGS…"* → bản đồ scope 4 dòng (interactions / expression / semantic / tasks) → phần khuyến nghị (manual review sâu / chạy test suite thật / narrow worker retry). **Exit code E2E = 0** (`E2E_EXIT=0`), verdict gate = **READY FOR USER UAT** |
| VSIX SHA‑256 (repo == installed, byte‑exact) | **Bundle SHA‑256 `C7576E349B13318A4E1D52623D3AAE96E470C71F34A67B31AA3CC26E1441F225`** (22.122.077 byte) — repo == installed **byte‑exact**. VSIX `extension/sdlc-agents-4-enterprise-1.55.21.vsix` (699 file, 9,41 MB). (Giá trị vòng 5 là `FF0A673F…E33BAE37` — **đã thay bằng giá trị vòng 6**) |

### 15.9 Bất biến & rủi ro còn lại

**Bất biến (không đổi trong vòng 6):**

| # | Bất biến | Trạng thái |
|---|----------|-----------|
| 1 | `benchmark.mjs` **không** sửa | Giữ nguyên — byte‑exact |
| 2 | `scorecard-r0-baseline.json` / `scorecard-r1.json` / `scorecard-r2.json` **không** sửa | Giữ nguyên — byte‑exact ⇒ lần đo vòng 6 **vẫn so với baseline `scorecard-r2.json`** (`--prev scorecard-r2.json`, xem §12.6) và chỉ **đổi tag** `r3` → `r4`; scorecard `r3` của vòng 5 là artifact run, **không** phải baseline |
| 3 | **KHÔNG** nới `G1B` | Giữ nguyên |
| 4 | **KHÔNG** nới `G4 ≥ 85%` | Giữ nguyên |
| 5 | **KHÔNG** nới `[INCOMPLETE SYNTHESIS]` | Giữ nguyên (lượt repair hỏng ⇒ vẫn rơi về `[INCOMPLETE SYNTHESIS]`) |
| 6 | `git add` / `commit` / `reset` / `checkout` / `stash` | **KHÔNG** thực hiện — HEAD `ebfda683`, **0 staged**, toàn bộ **UNCOMMITTED** (1.555 file đổi) |
| 7 | Chuẩn kích thước (≤ 200 dòng/file, ≤ 20 SLOC/hàm) | size‑scan **13 file** vòng 6 ⇒ **0 vi phạm** |

**Kết quả r4 (đã đo) — ngưỡng hard‑gate đã đạt, H vẫn dưới ngưỡng ship:** **19/19 tiêu chí gate PASS, 0 FAIL** (ANTI‑CHEAT 4/4 · HARD GATE 13/13 · REGRESSION 2/2 — xem §15.8) và `G4=89%` **≥ 85 % ⇒ vòng 6 ĐẠT được ngưỡng hard‑gate G4** (vòng 5 / r3 chỉ **78 %** ở mẫu A và **73 %** ở mẫu B ⇒ gate FAIL cả hai mẫu; vòng 6 = **8/9 worker sạch**). Nhưng **G2=0** (không trích đúng dòng vàng) · **G3=25** (metScopes 1/4, userMetScopes 0/4) · **G5=22,5 s** vẫn **dưới target** ⇒ **H(s)=38,51**, `ΔH=+0,17`, `penalty=0`, `recommendation=PROGRESS`, **`shipReady=false`** ⇒ **nguyên nhân vẫn là giới hạn của model 9.2B** (không trích đúng dòng vàng + worker tự kết `FINDINGS: 0`), **KHÔNG** phải hồi quy của vòng 6 ⇒ **cần model mạnh hơn** (và context rộng hơn) cho bước UAT đầy đủ. Ngoài ra **1 worker còn `[INCOMPLETE SYNTHESIS]`** (XML repair triggered=1, rescued=0 — worker `6ad5ec42`) ⇒ **G4=89 % (8/9)**; guard/ledger đã sạch tuyệt đối (`guardAbort=0`, `EPERM=0`, `dupRead` 17 → 6).

**GHI CHÚ SỐ TIÊU CHÍ:** các câu **"16/16"** ở §10 của `RLN.md` là số **ĐÚNG của gate THỜI ĐÓ** (4 ANTI‑CHEAT + 11 HARD GATE + 1 REGRESSION **SKIP** = **16 tiêu chí**; lúc đó chưa có `G1B` / `G4` trong HARD GATE) — **KHÔNG được đổi thành 19/19**; gate hiện tại (vòng 6, tag `preuat-qwen16k-r4`) có **19 tiêu chí** (xem §15.8).

---

## v1.4 — Release 1.56.0 Post-Merge Delta (HEAD b7e0dffd, 2026-12-27)

> **Preservation Note:** All prior release history (`v1.0`–`v1.3`, `§1`–`§15` covering `1.55.21` and Pre-UAT rounds 2–6) is preserved verbatim above. This section records the `v1.56.0` post-merge delta on branch `SA4E-445` through `HEAD = b7e0dffd` (`extension/package.json` remains `"1.56.0"` — no bump, no merge to `main`, no push, no tag).

### What's New (User-Facing Changes)

1. **Durable Background Jobs & Live Chat Jobs UI (`4b8811c7`, `6b078d64`, `c529fab3`, `6e558084`, `b7e0dffd`):**
   - Long-running `kb_batch_index` operations persist atomic per-item checkpoints under `.pi/jobs/<jobId>.json` with cooperative **Pause / Resume / Cancel** (including cancelling paused or orphaned jobs at `6e558084`) and a **Clear finished** action (`654a0c71`).
   - Chat Jobs Banner, sidebar summary, and popup (`b7e0dffd`) now display honest `displayStatus` (`failed` / `completed with errors`), grouped error counts (`errorGroups`), **and** failed file names (`recentErrors`) simultaneously.
2. **Admin Migrations Console & Backup Management (`a523cb0f`, `3acd2db1`, `66b89d5f`, `fcac64db`, `8ddf70d2`):**
   - Database selector dropdown in the migration apply confirmation dialog (`66b89d5f`), keeping the dialog open with inline errors on failure (`3acd2db1`).
   - Production Docker image now bundles `postgresql-client` (`4061270e`) so the **Create backup** button runs live `pg_dump -Fc` with streaming progress.
   - Missing backup files are marked in the UI with stale DB record removal (`BACKUP_DELETE` audit action, `a523cb0f`).
   - Bounded `v467-vector-drain` reports the exact remaining pending `VECTOR_EMBEDDING` task count after both `plan` and `apply` (`fcac64db`).
3. **Branch / Worktree RAG Isolation (`SA4E-481`, `06fd92c2`, `336d898d`):**
   - Code and document RAG indexing isolated by git branch/worktree (`ref_name`) while preserving backward compatibility for legacy `ref_name IS NULL` entries. Cross-reference: [../SA4E-481/DPG.md](../SA4E-481/DPG.md).
4. **Reliable KB Document Ingest & Incremental Indexing (`27855728`, `b8ea631b`, `ddf02141`, `be816514`):**
   - Inline content ingest bypasses server allowlist for disk reads, lifts the `content_base64` parameter cap to `20 MB` (`~15 MB` raw) for full documents, skips unchanged files via SHA-256 (`ddf02141`), and unwraps soft MCP denials instead of faking success (`be816514`).

### Technical Changes

| Area | Commits | Summary |
|------|---------|---------|
| **Durable Jobs & UI** | `4b8811c7`, `6e558084`, `b7e0dffd` | Headless `durable-job-{store,runner,registry}.ts`, `kb-doc-index-job.ts`, `chat-jobs-ui.js` (`displayStatus`, `renderErrorGroups`, always-visible `recentErrors`). |
| **MCP Bridge & Approval** | `53c235e9`, `c3907372`, `0f2681c3`, `3da00b89`, `9ba30037` | `McpBridge.listTools()` sends `Accept: application/json, text/event-stream` (prevents HTTP 406) and parses `text/event-stream` SSE responses; blocks recursive discovery meta-tools inside `execute_dynamic_tool`; fail-closed chained approval hook. |
| **Database & Migrations** | `336d898d`, `40fdd5bc`, `c78a31c3`, `fcac64db` | Canonical `010-add-knowledge-chunk-ddl.ts` checksum restored (`ref_name` moved to `ensureRefIsolationSchema`); 10 idempotent V10 PostgreSQL FK-covering indexes in `migration-v10-fk-indexes-pg.ts`; `mcp_servers.project_id` dropped + `UNIQUE INDEX idx_mcp_servers_name`; bounded `v467-vector-drain`. |
| **Backup & Retention** | `4061270e`, `8ddf70d2`, `a523cb0f` | `postgresql-client` installed in `backend/Dockerfile` (`production` stage); snapshot retention policy (`keepReady=2`, `staleBuildingHours=24`); `DELETE /api/admin/migrations/backup/:backupId` (DB row only, never deletes disk files). |
| **CI / Quality Gates** | `4b8811c7` | `npm run test:gates` (`test:replay` + `test:boundaries`) wired into `.github/workflows/ci.yml` and `.github/workflows/publish.yml`. |

### Known Issues & Pre-Release Security Blockers

| Severity | ID / Area | Description | Status / Mitigation |
|----------|-----------|-------------|---------------------|
| 🟠 High | **`SA4E-481 / SEC-11`** | `promoteEntry` (`WORKSPACE → PROJECT`) lacks secret/PII scan or masking gate | **Pre-release blocker** — see [DPG.md](DPG.md) §7.5 |
| 🟡 Medium | `DELTA-01`..`DELTA-05` | Inline `file_path` spoofing/eviction (`DELTA-01`), `20 MB` base64 amplification + nested bypass (`DELTA-02`), `BACKUP_DELETE` audit-after-delete ordering (`DELTA-03`), global `mcp_servers` `allowedServers: ['*']` blast radius (`DELTA-04`), optional `projectId` on `promoteEntry`/`demoteEntry` (`DELTA-05`) | Tracked in [SECURITY-REPORT.md](SECURITY-REPORT.md) |
| 🔵 Low / ℹ️ Info | `DELTA-06`..`DELTA-10` | Degenerate base64 fallback, direct `checkApproval` fail-open, `mcp_servers` duplicate-name boot risk (`DELTA-08`), unawaited `cancelDurableJob` race, stale docstrings | Tracked in [SECURITY-REPORT.md](SECURITY-REPORT.md) |
| 🔵 Defect | `ConsoleError.ts` | `NOT_FOUND` is missing from `CONSOLE_ERROR_STATUS`, so `DELETE /api/admin/migrations/backup/:backupId` returns HTTP **`403`** instead of `404` for unknown IDs | Follow-up fix (`NOT_FOUND: 404`) |
| ℹ️ Ops | Docker `/dev/shm` | `backend/docker-compose.yml` does not set `shm_size` on `postgres` | **Operational recommendation:** configure `shm_size: 256m` or `512m` in deployment override |

### Migration & Deployment Notes

- **`AUTO_MIGRATE_DDL`** defaults **OFF** (fail-closed opt-in DDL-only boot hook).
- **Mandatory pre-boot check (`DELTA-08`):** verify `mcp_servers` has zero duplicate `name` rows across legacy `project_id` values before startup creates `UNIQUE INDEX idx_mcp_servers_name`.
- **Mandatory backup:** execute `pg_dump -Fc` before migration and keep the dump intact until verification completes.
- **Step-by-step runbook & rollback:** see [DPG.md](DPG.md).
- **Diagram status:** `diagrams/deployment-flow.drawio` and `diagrams/rollback-flow.drawio` created and XML-validated (bare `<mxGraphModel>`, 0 self-closing edges); PNG CLI export pending outside sandbox (`draw.io.exe` exited 1 inside sandbox).
