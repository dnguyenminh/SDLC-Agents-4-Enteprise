# SA4E-445 — Fixture của harness Tầng-1

Toàn bộ dữ liệu đo của ma trận scenario nằm ở đây ⇒ harness **KHÔNG phụ thuộc
session sống** của repo (`.pi/sessions/` thật).

## Vì sao có fixture?

Session baseline r0 (`da53d44b-b6dc-4439-81f7-a72237c88751`) **đã bị xoá khỏi đĩa**
⇒ ma trận scenario cũ FAIL 7/10 ⇒ cổng Tầng-1 không tái lập được ⇒ vi phạm yêu
cầu "mọi bằng chứng đo/scorecard/A-B phải materialize trong workspace".

## Cây fixture

| Đường dẫn | Vai trò |
|---|---|
| `session/` | Fixture session **có** coordinator (dùng cho S1..S10, S12, S13). |
| `session/.pi/sessions/ddd44444-…/` | Session dir của coordinator: `worker-findings-index.json` + `findings/*.md` + `tasks/*.md`. |
| `session/.pi/sessions/*.jsonl` | 1 transcript coordinator (format MỚI: user message đầu chứa `[AUTO-DELEGATION]`) + 3 transcript worker (format MỚI: user message đầu `--- [DELEGATED TASK from your coordinator…` + `from coordinator tab: ddd44444-…`). |
| `session/gates-latest.json` | Gates **synthetic** của fixture (I1). Mọi scenario truyền `--gates gates-latest.json` (đường dẫn tương đối ⇒ resolve theo `--repo-root` = bản copy tạm). |
| `session-nocoord/` | Fixture session **KHÔNG có** transcript coordinator (dùng cho S11 — fail-loud). |
| `expected/S*.json` | Kỳ vọng của 13 scenario (regenerate bằng `--write-fixtures`). |
| `scorecard-golden-before.json` | Golden **lịch sử** (đo trên session r0 sống). **KHÔNG xoá / KHÔNG sửa** — chỉ để đối chiếu. |
| `scorecard-golden-fixture.json` | Golden **tái lập được** (đo trên fixture này) — dùng cho so khớp byte-equivalent ở S1. |

> **Golden mới được chuẩn hoá đúng 1 field**: `invariants.I1.source` (đường dẫn
> tuyệt đối của file gates trên máy) được ghi lại thành **path RELATIVE** tới repo
> root (`gates-latest.json`) ⇒ file golden **không chứa đường dẫn tuyệt đối của
> máy** ⇒ tái lập được trên mọi OS/máy. Việc thay chuỗi này được làm bằng
> **thay chuỗi trên TEXT thô** (KHÔNG re-serialize) ⇒ mọi byte còn lại giống tuyệt
> đối output của `scripts/uat-scorecard.mjs`. Field này vốn đã bị `stripVolatile()`
> bỏ khi so ⇒ không ảnh hưởng phép so byte-equivalent.
>
> **Bằng chứng chạy được**: `node scripts/uat/tier1/golden-byte-check.cjs` chạy S1
> trên fixture rồi so **byte** với golden (ngoài 2 field volatile: `generatedAt` và
> `invariants.I1.source`) ⇒ PASS.

## UUID giả

`ddd44444-…` (coordinator), `aaa11111/…/bbb22222/…/ccc33333-…` (worker),
`eee55555-…` (fixture fail-loud) là **UUID giả** — KHÔNG phải tab id thật của các
phiên UAT đã chạy, tránh nhầm lẫn khi đọc transcript trên đĩa.

## Fixture cố ý "không sạch" (để bộ đo KHÔNG rơi vào giá trị mặc định)

| Kết quả | Vì sao | Nơi kích hoạt |
|---|---|---|
| **I1 = VIOLATED** | gates fixture có `tscErrors: 2`, `testFailed: 1` | `session/gates-latest.json` |
| **I2 = VIOLATED** | báo cáo coordinator có 1 dòng `[CONFIRMED] …ExprOperators.ts:71` trỏ tới file **không tồn tại** trong fixture root ⇒ bộ đo bắt được trích dẫn ảo | transcript coordinator (dòng `[CONFIRMED]`) |
| **I3 = VIOLATED** | coordinator kết thúc `stopReason: "aborted"` (chết im lặng) và **không** có artifact `delivered-report.json` | transcript coordinator (assistant cuối) |
| **G2 = 50** | scope `interactions` được claim **và** verified; scope `semantic` được claim nhưng **không** verified (`verified:false` + `error`) ⇒ `falseRejections = 1` | `worker-findings-index.json` |
| **G3 = 50** | scope `interactions` + scope `clean` `tasks` (`FINDINGS: 0`) đạt; `expression` không có worker nào cover; `semantic` mất ở host check | `findings/*.md` + `worker-findings-index.json` |
| **G4 = 67** | worker `ccc33333` có transcript kết thúc `stopReason: "length"` ⇒ không "clean" | transcript worker `ccc33333` |
| **G5 = 17.3 s** | cả 3 worker có 1 lượt forced-turn (`Tools are DISABLED`) với thời lượng 10 s / 12 s / 30 s | transcript worker |

> Kịch bản chết im lặng của fixture **giống hệt** lỗi D1 đã gặp trên UAT live:
> coordinator `stopReason=aborted`, transcript **có** text nhưng **không** được
> coi là đã deliver (deliver = text cuối **và** stopReason không chết im lặng).

## Artifact `delivered-report.json` (contract dùng chung với Lane B)

```json
{
  "deliveredAt": "2026-12-04T10:06:00.000Z",
  "source": "fallback-coordinator-report",
  "report": "<toàn bộ text đã deliver cho user>"
}
```

* File nằm ở `<repoRoot>/.pi/sessions/<coordTabId>/delivered-report.json`.
* **Freshness**: chỉ dùng khi `deliveredAt >= timestamp` của assistant message CUỐI
  của transcript coordinator ⇒ artifact cũ hơn lượt model cuối bị **bỏ qua**
  (coi như lượt cuối đã chết im lặng).
* S12 dùng `deliveredAt = 2026-12-04T10:06:00.000Z` (**mới** ⇒ G1 = 100, I3 = OK).
* S13 dùng `deliveredAt = 2026-12-04T10:04:00.000Z` (**cũ** ⇒ artifact stale ⇒
  I3 vẫn = VIOLATED).
* Fixture **không** chứa file artifact ⇒ S1..S10, S11 đo theo nhánh "không có
  artifact" (artifact là optional ⇒ parse hỏng/không có KHÔNG được in WARN).
