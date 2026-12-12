# SA4E-445 — Scorecard (Vòng 0)

Tool: `scripts/uat-scorecard.mjs` — tính tự động G1..G5, I1..I3, d1..d5, H(s), ΔH, khuyến nghị
theo `documents/SA4E-445/TARGET-AND-HEURISTIC-PLAN.md`.

Đầu vào: `.pi/sessions/<coordTabId>/` (worker-findings-index.json, findings/, tasks/) + `.pi/sessions/*.jsonl` (transcript thật của coordinator & worker).

## Baseline (s_0 = phiên `da53d44b-b6dc-4439-81f7-a72237c88751`)

| Thành phần | m đo | d_i | w_i*d_i |
|---|---:|---:|---:|
| G1 Delivery | 0% | 100.0 | 25.00 |
| G2 Precision | 33% | 61.2 | 15.30 |
| G3 Golden Recall | 25% | 66.7 | 13.34 |
| G4 Worker Reliability | 23% | 74.4 | 11.16 |
| G5 Forced-Turn Latency | 177.6s | 100.0 | 15.00 |
| **Tổng** | | | **79.80** |
| P_hard (I3 +25, I1 +15) | | | **+40.00** |
| **H(s_0)** | | | **100.0** (raw 119.8) |

`documents/SA4E-445/scorecards/scorecard-r0-baseline.json` là số đo baseline đã chốt — KHÔNG được regenerate/sửa (SHA-256 `C0C656038B734F4FCD55D42608DB08C6A6E98C75EEB81BE353E67F3CEA66B60F`).

## Các số đo đã chốt (KHÔNG regenerate/sửa)

| Tag | H | ΔH | recommendation | Ghi chú |
|---|---:|---:|---|---|
| `r0-baseline` | 100.0 | — | PROGRESS | baseline đã chốt — SHA-256 `C0C656038B734F4FCD55D42608DB08C6A6E98C75EEB81BE353E67F3CEA66B60F` |
| `r1` | 33.34 | −66.66 | PROGRESS | I2 = VIOLATED (+20) · G3 d=66.7 · `scorecard-r1.INVALID.md` ghi chú số đo r1 **đã bị** thay bằng bản mới — giữ nguyên lịch sử |
| `r2` | 38.34 | **+5** | **ROLLBACK** | `hardViolations=0` · **G2=0 do LỖI BỘ ĐO** (`citesGolden` chỉ nhận 1 format report ⇒ false-positive) · I1/I2/I3 = OK (P_hard 20→0) ⇒ ΔH=+5 phân rã thành **(+25 G2 artifact) + (−20 I2 hết penalty)** |

⚠️ **Vòng 2.5** sửa đúng 5 mục (G2 harness claim-aware · coverage scope batch · pxVal false-rejection · coordinator/QA polish · mem_search compaction) — **KHÔNG** đổi công thức H/BENCH, **KHÔNG** đụng `BENCH.scopes` (đóng băng). Số đo tiếp theo = **`r3`**.

### ⚠️ Bộ đo G2 đã sửa root cause LẦN 2 (Vòng 2.5, sau canonical gate)

`scorecard-r2.json` được đo bằng bộ đo **CŨ**: `citesGolden` thực thi bản **naive**,
còn state-machine claim-aware đã viết nhưng là **dead code** (chưa được nối) ⇒ bản
naive chỉ "đúng" với **đúng 1 text** của r2 (inventory ghi `WaitForText.ts:13-32`);
nếu inventory ghi **đúng dòng 21** thì `FINDINGS: 0` bị tính là claim ⇒ **false
positive tái phát đúng lỗi đo của r2**.

Đã sửa: state-machine tách vào `scripts/scorecard/claim.mjs` và **nối thật** vào
`citesGolden` (`session.mjs` re-export ⇒ **public path không đổi**, `metrics.mjs`
không sửa). Bằng chứng: `g2-measurement-check` **38/38** · `g2-regression-proof`
**4/4** (3 mutation đều FAIL) · `g2-e2e-probe` **9/9** (CLI thật trên session tổng
hợp tái hiện r2) · AC-check **54/54**.

⇒ `scorecard-r0/r1/r2` **giữ byte-exact** (lịch sử). `r2` **KHÔNG** recompute được
(thư mục session đã bị xoá khỏi đĩa) — dùng làm mốc so sánh cho `r3`. Số đo `r3`
sẽ dùng bộ đo **đã sửa**.

## Cách dùng

```bash
# Vòng 1 (sau khi user Reload Window + chạy 4-Scope Golden Benchmark):
node scripts/uat-scorecard.mjs <coordTabId> \
  --prev documents/SA4E-445/scorecards/scorecard-r0-baseline.json --tag r1

# Vòng 2.5 (lần đo tiếp theo — KHÔNG đè scorecard-r2.json):
node scripts/uat-scorecard.mjs <coordTabId> \
  --prev documents/SA4E-445/scorecards/scorecard-r2.json --tag r3

# Tự sinh tag khi không truyền --tag:
node scripts/uat-scorecard.mjs <coordTabId> --prev documents/SA4E-445/scorecards/scorecard-r0-baseline.json
```

Prompt **4-Scope Golden Benchmark** (cố định — `TARGET-AND-HEURISTIC-PLAN.md` Mục 4):

```
/sm-agent phối hợp team review đúng 4 scope sau và tìm bug thật: e2e/src/screenplay/interactions, backend/src/modules/pega/expression, backend/src/modules/pega/semantic, e2e/src/screenplay/tasks
```

Tùy chọn: `--out <file>`, `--gates <gates.json>`, `--repo-root <dir>`, `--quiet`.

## I1 (Build & Test Hygiene)

Tool đọc `documents/SA4E-445/scorecards/gates-latest.json` (hoặc `--gates`, hoặc env `SA4E445_GATES`):

```json
{
  "generatedAt": "2026-12-05T00:00:00Z",
  "round": "Vong-2.5 (G2 measurement harness claim-aware + Coverage Scope Batch + pxVal false-rejection fix + coordinator/QA polish + mem_search 2-tang compaction + 16K leaf budget fix)",
  "tscErrors": 0,
  "tscBackendErrors": 0,
  "testFailed": 0,
  "testPassed": 5667,
  "testFilesFailed": 0,
  "testFilesTotal": 727,
  "sizeViolations": 0
}
```

⚠️ `sizeViolations` là **BẰNG CHỨNG, KHÔNG đổi công thức chấm điểm** — `I1` vẫn tính đúng theo `tscErrors`/`testFailed`. Field này có mặt vì một vòng **size gate FAIL** vẫn ghi gates "xanh" ⇒ bằng chứng bị rửa trắng.

⚠️ File gates phải được sinh từ 1 lần verification thật (tsc + vitest) — KHÔNG được tự tay soạn: nếu đặt `tscErrors=0`/`testFailed=0` khi chưa chạy gì thì I1 sẽ báo OK và điểm H bị thổi phồng.

Nếu không có file gates ⇒ I1 = UNKNOWN (KHÔNG tính penalty, có cảnh báo trong JSON).
PHẢI regenerate file này sau mỗi Tầng 1 verification.

File gates phải là UTF-8 KHÔNG BOM (BOM ⇒ JSON.parse lỗi ⇒ I1 rơi về UNKNOWN ⇒ mất penalty 15 ⇒ điểm bị thổi phồng). Tool hiện đã strip BOM nên vẫn an toàn, nhưng nên ghi để người khác không sinh file BOM.
