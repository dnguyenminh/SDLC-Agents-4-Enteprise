# SA4E-445 — Tier-1 Harness (verify Tầng 1)

Bộ công cụ đo **Tầng 1** của SA4E-445. Trước đây nằm trong thư mục tạm của máy
(ephemeral ⇒ mất khi dọn temp ⇒ cổng Tầng 1 không tái lập được cho team).
Bây giờ **toàn bộ nằm trong repo** ⇒ mọi máy / mọi cwd đều chạy được.

> Không tool nào ở đây được phép phụ thuộc đường dẫn tuyệt đối hay thư mục tạm
> của máy. Mọi path resolve từ **vị trí script** (`$PSScriptRoot` / `__dirname`).

## Cấu trúc

| File | Vai trò |
|---|---|
| `verify-tier1.ps1` | **Entry point**: chạy 11 bước đo, tổng hợp exit code. |
| `verify-tier1-steps.ps1` | Cài đặt từng bước đo (tsc, vitest, size gate, marker, dead export). |
| `verify-tier1-gates.ps1` | Ghi bằng chứng I1 (`gates-latest.json` / `gates-latest.partial.json`). |
| `verify-tier1-files.ps1` | Tập file Vòng-1/Vòng-2 đã đụng + hàm dựng danh sách file cho size gate. |
| `deploy-verify.ps1` | So SHA-256 bundle trong repo vs bundle đã cài trong Kiro. |
| `ac-check.cjs` | 38 assertion AC của Vòng-1 (đọc source thật, không đọc test của agent). |
| `ac-check-vong2.cjs` (evidence) | 42 assertion AC của **Vòng 2** (4 mục gốc + Bug 2) — đọc source thật. Bản sao trong workspace: `documents/SA4E-445/evidence/tier1/ac-check-vong2.cjs`. |
| `ac-check-vong25.cjs` (evidence) | **54** assertion AC của **Vòng 2.5** (5 mục) — đọc source thật. Bản sao trong workspace: `documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs` (+ `ac-check-vong25-lens-mem.cjs` — M4/M5 tách riêng để giữ ≤200 dòng). |
| `g2-measurement-check.cjs` | **G2 measurement harness** của Vòng 2.5 (**38** assertion): `citesGolden` phải nhận MỌI format report thật + loại `FINDINGS: 0` / dòng `DECISION:` / dòng `[SYSTEM-CHECK…]` + **8 adversarial** (inventory đúng dòng 21 · range bao phủ · vùng ghi chú · `FILES READ` · `REFUTED` · dòng nói "no defect") + **4** kiểm `declaredFindings`. |
| `g2-measurement-fixtures.cjs` | **Ground truth** dùng chung: report thật của worker (r2) + 8 format claim + 4 format no-claim + 8 ca adversarial. |
| `g2-regression-proof.cjs` | **Revert-proof** của `g2-measurement-check.cjs` (**4** assertion): bỏ gate `declared>0` ⇒ FAIL; thay `citesGolden` bằng bản **naive** ⇒ FAIL; coi **mọi** report đều khai báo có finding ⇒ FAIL; khôi phục bản gốc ⇒ PASS. |
| `g2-e2e-probe.cjs` (evidence) | **End-to-end probe** của CLI thật `uat-scorecard.mjs` trên session **tổng hợp** tái hiện r2 (9 assertion): kịch bản A (chỉ `FINDINGS: 0`) ⇒ `claimedScopes=0`/`m=0`; kịch bản B (claim thật) ⇒ `claimedScopes=1`/`survived=1`/`m=100`. Bản sao: `documents/SA4E-445/evidence/tier1/g2-e2e-probe.cjs`. |
| `size-scan.cjs` | Size gate (≤ 200 dòng/file, ≤ 20 dòng/hàm) — TS/JS bằng AST, `.ps1` bằng brace-scanner. |
| `marker-check.cjs` / `fix-marker-check.cjs` | Marker PHAND-18 trong bundle đã build (repo + installed). |
| `mutation-residue-check.cjs` | Quét mutation/disabled-branch còn sót trong production code. |
| `dead-export-scan.cjs` | Export không có usage production (danh sách file đã đụng là tham số). |
| `fix-real-check.cjs` | 53 item PHẦN-18: test import symbol production ⇒ symbol có thật sự được dùng. |
| `golden-compare.cjs` | **Ma trận 13 scenario** của `scripts/uat-scorecard.mjs` + so golden. |
| `i2-citation-check.cjs` | **I2 multi-line**: citation `file:line` / `(dòng ~N)` trong cửa sổ dòng `[CONFIRMED]` + 2 dòng kế tiếp (11 assertion). |
| `i2-kb-replay-check.cjs` | **I2 replay 3 lớp** (c1 multi-line / c2 KB-ID mismatch / c3 droppedVerified) trên bằng chứng thật phiên `6b8fcb54` (4 assertion). |
| `decision-summary-check.cjs` | **Quyết định + summary**: `CONVERGED` chỉ khi `H<=10` VÀ `hardViolations=0`; `printSummary` lộ `metScopes`/`userMetScopes`; JSON giữ `metrics.G3.detail.userMetScopes` (8 assertion). |
| `fixtures/scorecard-golden-before.json` | Golden **LỊCH SỬ** (bản chụp lần đo trên session r0 sống — session đã bị xoá khỏi đĩa ⇒ **KHÔNG tái lập được**, chỉ để đối chiếu lịch sử). |
| `fixtures/scorecard-golden-fixture.json` | Golden **TÁI LẬP ĐƯỢC** — sinh từ fixture session trong workspace (`fixtures/session/**`), dùng cho so khớp byte-equivalent. |
| `fixtures/session/**` | **Fixture session** (workspace) — nguồn dữ liệu DUY NHẤT của ma trận scenario. |
| `fixtures/session-nocoord/**` | Fixture session **không có transcript coordinator** (dùng cho scenario fail-loud S11). |
| `fixtures/expected/S*.json` | Kỳ vọng của từng scenario (workspace ⇒ tái lập được). |
| `fixtures/i2-kb-replay.json` | Fixture **replay I2 3 lớp** — rows + 3 biến thể báo cáo, trích từ phiên thật `6b8fcb54` (KHÔNG phụ thuộc `.pi/sessions` sống). |
| `fixtures/touched-part18-live.txt` | Danh sách file PHẦN-18 đã đụng (mặc định cho `dead-export-scan`). |

## Cách chạy

Tất cả lệnh dưới đây chạy được **từ mọi cwd** (đường dẫn tuyệt đối hoặc tương đối
tới repo root đều OK).

### 1) Verify Tầng 1 (đầy đủ)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/uat/tier1/verify-tier1.ps1 -SkipBuild
```

Chạy: tsc extension → tsc backend → targeted vitest → **full vitest** → size gate →
build+install (nếu không `-SkipBuild`) → so SHA-256 bundle → marker checks →
dead export/fix-real → ghi `gates-latest.json`.

### 2) Verify Tầng 1 (fast path — không full vitest)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/uat/tier1/verify-tier1.ps1 -SkipBuild -SkipFullVitest
```

> **Partial run KHÔNG được ghi đè `gates-latest.json`.** Script ghi
> `documents/SA4E-445/scorecards/gates-latest.partial.json` (kèm `"partial": true`
> và `"skipped": ["fullVitest"]`) và in cảnh báo:
> `WARN: full vitest không chạy ⇒ gates-latest.json KHÔNG được cập nhật (bằng chứng I1 phải là full run)`.

> **Bài học (Vòng 2) — bằng chứng gates KHÔNG được "rửa trắng":** một vòng có
> **size gate FAIL** (2 file vi phạm) vẫn ghi `gates-latest.json` với `tscErrors=0`
> + `testFailed=0` ⇒ file bằng chứng **trông xanh** trong khi cổng chất lượng đã đỏ.
> Nay `gates-latest.json` có thêm field **`sizeViolations`** (số vi phạm size gate
> của vòng) ⇒ vi phạm hiện **rõ** trong chính file bằng chứng.
> ⚠️ `sizeViolations` là **BẰNG CHỨNG, KHÔNG đổi công thức chấm điểm**: `I1` vẫn
> tính đúng theo `tscErrors`/`testFailed` (không đụng công thức trong plan).

### 3) Các tool lẻ

```bash
node scripts/uat/tier1/ac-check.cjs                 # 38/38 PASS
node scripts/uat/tier1/golden-compare.cjs           # ma trận 13 scenario + golden
node scripts/uat/tier1/golden-byte-check.cjs        # golden BYTE-EXACT vs output thật
node scripts/uat/tier1/i2-citation-check.cjs        # I2 multi-line citation (11 assertion)
node scripts/uat/tier1/i2-kb-replay-check.cjs        # I2 replay 3 lớp (4 assertion)
node scripts/uat/tier1/decision-summary-check.cjs   # decide + summary userMetScopes (8 assertion)
node scripts/uat/tier1/g2-measurement-check.cjs      # G2 harness Vong 2.5 (38 assertion)
node scripts/uat/tier1/g2-regression-proof.cjs        # revert-proof G2 harness (4 assertion)
node documents/SA4E-445/evidence/tier1/g2-e2e-probe.cjs  # end-to-end probe G2 (9 assertion)
node documents/SA4E-445/evidence/tier1/ac-check-vong25.cjs  # AC-check source Vong 2.5 (54 assertion)
node scripts/uat/tier1/marker-check.cjs             # marker PHAND-18
node scripts/uat/tier1/fix-marker-check.cjs         # marker các fix PHAND-18
node scripts/uat/tier1/mutation-residue-check.cjs   # mutation residue
node scripts/uat/tier1/dead-export-scan.cjs         # dead export
node scripts/uat/tier1/fix-real-check.cjs           # wiring 53 item
```

### 3b) Harness TẦNG-1 KHÔNG phụ thuộc session sống (D3)

Ma trận scenario **KHÔNG** chạy trên `.pi/sessions/` thật của repo. Mọi scenario
copy fixture session trong workspace (`fixtures/session/**`) vào thư mục tạm rồi
chạy `scripts/uat-scorecard.mjs --repo-root <bản copy>` ⇒:

* **0 phụ thuộc dữ liệu sống** — session r0 (`da53d44b-…`) đã bị xoá khỏi đĩa mà
  harness vẫn PASS 13/13.
* **0 ghi bẩn** — `.pi/sessions/` thật của repo không bị đụng tới.
* **Tất định** — `--gates` luôn trỏ vào file gates **trong fixture**
  (`fixtures/session/gates-latest.json`), không đọc `gates-latest.json` thật.

| Golden | Nguồn | Tái lập được? |
|---|---|---|
| `fixtures/scorecard-golden-before.json` | lần đo trên session r0 **sống** | ❌ **KHÔNG** (session đã bị xoá) — giữ nguyên làm **lưu trữ lịch sử** |
| `fixtures/scorecard-golden-fixture.json` | fixture session **trong workspace** | ✅ **CÓ** — golden dùng cho so khớp byte-equivalent |

> `fixtures/expected/S1..S13.json` đã **regenerate có chủ đích** trên fixture (lý do
> D3: giá trị cũ đo trên session r0 đã bị xoá ⇒ không tái lập được). Golden MỚI
> **sinh từ fixture cố định trong workspace**, KHÔNG sinh từ dữ liệu sống và
> KHÔNG được "bẻ cong" để khớp số đo cũ.

Sinh lại (chỉ khi code đo **cố ý** đổi hành vi):

```bash
node scripts/uat/tier1/golden-compare.cjs --write-golden --write-fixtures
node scripts/uat/tier1/golden-compare.cjs        # phải PASS 13/13, exit 0
node scripts/uat/tier1/golden-byte-check.cjs     # golden phải BYTE-EXACT vs output thật
```

**Byte-exactness của golden** — `fixtures/scorecard-golden-fixture.json` được ghi
bằng cách **copy NGUYÊN VĂN** output của `scripts/uat-scorecard.mjs`, chỉ thay đúng
**1 chuỗi**: `invariants.I1.source` (đường dẫn tuyệt đối của file gates trên máy
đang chạy) → path **RELATIVE** tới repo root. Nhờ thay bằng chuỗi (không
re-serialize) nên **mọi byte khác giống tuyệt đối** với output thật.

`golden-byte-check.cjs` chứng minh điều đó bằng cách chạy S1 trên fixture rồi so
byte, sau khi chuẩn hoá **2 field volatile** (đã ghi rõ, không giấu):

| Field volatile | Vì sao volatile |
|---|---|
| `generatedAt` | timestamp lúc đo — đổi mỗi lần chạy |
| `invariants.I1.source` | đường dẫn tuyệt đối của file gates trên máy đang chạy |

### 4) Size gate

`size-scan.cjs` đọc **listfile** (mỗi dòng 1 path tương đối tới cwd) để tránh giới hạn
độ dài command-line của Windows. Listfile do `verify-tier1.ps1` sinh ra nằm ở
`documents/SA4E-445/evidence/tier1/touched.txt` và chứa path **tương đối tới `extension/`**:

```bash
cd extension
node ../scripts/uat/tier1/size-scan.cjs ../documents/SA4E-445/evidence/tier1/touched.txt
```

Kết quả cuối: `--- total files: N, violations: 0 ---`.

> Listfile cũng chấp nhận path tuyệt đối ⇒ chạy được từ mọi cwd.

> **Bài học (Vòng 2) — command line dài:** `cmd.exe` giới hạn **8.191 ký tự**. Bước
> targeted vitest trước đây truyền **đường dẫn tuyệt đối** cho từng file ⇒ 76 file là
> vượt trần ⇒ *"The command line is too long"* ⇒ bước đo **không chạy được** (KHÔNG phải
> số đo). `verify-tier1-steps.ps1` nay dùng **đường dẫn tương đối** (relative to
> `extension/`) + **không lặp file** (`Sort-Object -Unique`). Bài học chung: mọi lệnh
> gọi CLI hàng loạt phải **đo được độ dài** hoặc đi qua listfile.

## Bài học Vòng 2.5 (5 mục) — hard-code trong harness/script

1. **G2 phải claim-aware, không phải regex đơn giản.** Report thật của worker có
   **nhiều format**: `FINDING: <file>:<line>`, `CONCLUSIONS: FINDING: …`,
   `FINAL REPORT CONCLUSIONS: FINDING: …`, `--- FINDING: …`, `FINDINGS: 1` +
   `1. **<file>:<line>**`, `FINDINGS: 1` + `<file>:<line>` (plain), `FINDINGS: 1` +
   `- <file>:<line>`. Bản `citesGolden` cũ chỉ nhận 1 format ⇒ **G2=0 giả** dù
   worker **đã** cite golden ⇒ r2 chấm sai. Phải loại: `FINDINGS: 0` (+ inventory
   `Checked:`), `FINDINGS: 0 verified defects…`, `FINDINGS: 0 … REFUTED`, dòng
   `DECISION: <file>:<line> — … by design`.
2. **Tách 2 mức độ.** `computeG2` dùng `citesGolden` (strict — có claim) +
   `declared > 0`; `scopeMetInReport` dùng `mentionsGolden` (lenient) ⇒
   `userMetScopes` chỉ là **số hiển thị** trong summary, **KHÔNG** ảnh hưởng
   `G3.m`.
3. **Ngân sách prompt leaf 16K là PINNED (8.400 chars).** Một block hợp đồng
   riêng 449 char làm prompt `qa-agent` vượt trần ⇒ regression thật ở
   `sa4e-445-12factors-16k.test.ts`. Cách sửa đúng gốc: **gộp** hợp đồng vào
   ROLE LENS của `qa-agent` + **bỏ clause trùng lặp** trong footer (cùng prompt).
   `BENCH.scopes` (đóng băng) **KHÔNG** đụng.
4. **`mem_search` compaction 2 tầng.** Tầng 1: patch ngay tại `tool_result` khi
   kết quả > 4.000 chars (giữ `ID:`/tiêu đề/`Source:` path; raw offload vào
   **temp-KB LOCAL**, **KHÔNG** mirror backend KB). Tầng 2:
   `compactMemResultsToBudget` bảo đảm `chat + mem ≤ safeThreshold` (≤ 5.500 ở
   tier 16K) ⇒ accounting **không bao giờ** đếm thiếu (note offload dùng chung
   `memOffloadNote` là nguồn sự thật duy nhất).
5. **Guard KHÔNG được ghi đông cứng `liveContextTokens`** (đã gây regression S3:
   brake 70% không bao giờ trip) ⇒ `liveContextTokensOf()` tự fallback về
   `usedTokens`; guard đếm `usedTokens` theo kết quả **SAU** compact + đồng bộ
   `liveContextTokens` qua `syncLiveGauge`.

## Bài học Vòng 2.5 lần 2 — state-machine viết ra mà KHÔNG nối = DEAD CODE

SM tự phát hiện khi review độc lập sau canonical gate: `citesGolden` **thực thi
bản naive** (`raw.indexOf(base)` + so `line >= start && line <= start`), còn
state-machine claim-aware (`NARRATIVE_HEADING`, `CLAIM_MARKER`,
`assertsFinding`, `citationLeads`, …) **đã viết nhưng không được gọi**. Bản
naive chỉ "đúng" với **đúng 1 text** của r2 (inventory ghi `WaitForText.ts:13-32`
— range bao phủ dòng 21 bị bỏ sót do chỉ so `start`); nếu inventory ghi **đúng
dòng 21** thì `FINDINGS: 0` bị tính là claim ⇒ **false positive tái phát đúng
lỗi đo của r2**.

Bài học áp dụng cho **mọi bộ đo**, không riêng scorecard:

1. **Check phải assert HÀNH VI, không assert CHỮ trong source.** AC-check cũ
   assert literal `export function citesGolden` ⇒ **PASS** dù implementation sai.
   Nay M1.1/M1.2 assert **contract runtime** (`typeof citesGolden === 'function'`)
   + M1.12/M1.13 assert ca adversarial ⇒ bắt được bản naive.
2. **Mọi bộ đo cần REVERT-PROOF.** `g2-regression-proof.cjs` mutation 3 kiểu
   (bỏ gate `declared>0` · `citesGolden` naive · coi mọi report đều khai báo có
   finding) ⇒ mỗi mutation **phải FAIL** check, khôi phục bản gốc ⇒ PASS.
3. **Cần END-TO-END PROBE trên dữ liệu thật.** `g2-e2e-probe.cjs` chạy **CLI
   thật** `uat-scorecard.mjs` trên session tổng hợp tái hiện r2 ⇒ chứng minh
   pipeline cho `claimedScopes=0` (report `FINDINGS: 0`) và `m=100` (claim thật).
4. **Ground truth tách riêng** (`g2-measurement-fixtures.cjs`) để check file và
   fixtures file không vượt 200 dòng, và để adversarial dùng **text thật**.
5. **Tách module khi file vượt size gate** (`claim.mjs`) nhưng **giữ public
   path** (`session.mjs` re-export) ⇒ không phá consumer (`metrics.mjs`).

## Tham số

| Tool | Tham số | Mặc định |
|---|---|---|
| `verify-tier1.ps1` | `-RepoRoot`, `-Version`, `-SkipBuild`, `-SkipFullVitest`, `-Cutoff` | resolve từ `$PSScriptRoot` |
| `deploy-verify.ps1` | `-RepoRoot`, `-Version` | resolve từ `$PSScriptRoot` |
| `ac-check.cjs` | `argv[2]` = repo root | resolve từ vị trí script |
| `marker-check.cjs` / `fix-marker-check.cjs` | `argv[2]` = repo root, `argv[3]` = version (hoặc env `SA4E445_VERSION`) | resolve từ vị trí script |
| `mutation-residue-check.cjs` | `argv[2]` = repo root | resolve từ vị trí script |
| `dead-export-scan.cjs` | `argv[2]` = listfile, `argv[3]` = repo root | `fixtures/touched-part18-live.txt` |
| `fix-real-check.cjs` | `argv[2]` = repo root | resolve từ vị trí script |
| `size-scan.cjs` | `argv[2]` = listfile | — (bắt buộc) |
| `golden-compare.cjs` | `--fixtures <dir>`, `--golden <file>`, `--write-fixtures` / `--update`, `--write-golden` | `fixtures/`, `fixtures/scorecard-golden-fixture.json` |

## Output paths

| Nội dung | Đường dẫn |
|---|---|
| Log verify Tầng 1 | `documents/SA4E-445/evidence/tier1/` (`targeted-vitest.log`, `full-vitest.log`, `touched.txt`) |
| Bằng chứng I1 (full run) | `documents/SA4E-445/scorecards/gates-latest.json` |
| Bằng chứng I1 (partial run) | `documents/SA4E-445/scorecards/gates-latest.partial.json` |

## Bài học đã được hard-code trong script (KHÔNG được bỏ)

1. **BOM** — `gates-latest.json` phải là UTF-8 **KHÔNG BOM**.
   `Out-File -Encoding utf8` trên PowerShell 7.6 thêm BOM (`EF BB BF`) ⇒ `JSON.parse`
   throw ⇒ scorecard im lặng hạ I1 xuống `UNKNOWN` ⇒ mất penalty 15.
   Script dùng `[System.IO.File]::WriteAllText($path, $json, (New-Object System.Text.UTF8Encoding($false)))`.
2. **Partial run không được ghi đè bằng chứng full run** — xem mục 2 ở trên.
3. **Fail loud, không default 0** — nếu một bước đo không lấy được kết quả
   (tool crash / output không parse được / file MISS) thì bước đó trả exit code ≠ 0
   và in `ERROR:`; **không bao giờ** biến "không đo được" thành `violations = 0`.
4. **Không nuốt lỗi parse im lặng** — file JSON đọc được nhưng hỏng ⇒ in `WARN:`
   đúng 1 lần và xử lý tường minh (không coi như "chưa có").
