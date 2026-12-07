# ⚠️ `scorecard-r1.json` — SỐ ĐO KHÔNG HỢP LỆ (KHÔNG DÙNG ĐỂ KẾT LUẬN)

| | |
|---|---|
| File | `documents/SA4E-445/scorecards/scorecard-r1.json` |
| SHA-256 | `DF878B97D93D9086428945BC51A20A3DB1D73E284BFBF975B8775515E26181DD` |
| Sinh lúc | `2026-12-03T21:25:46.400Z` (04:25:46 local 12-04) |
| Tab đo | `d3d9cd16-07d1-497d-9343-f9125231c3c9` |
| Kết luận | **KHÔNG HỢP LỆ — 2 nguyên nhân độc lập, cùng lúc** |

> File này **được giữ nguyên** (bằng chứng phải nằm trong workspace) — **KHÔNG** xoá, **KHÔNG** sửa.
> Baseline `scorecard-r0-baseline.json` (SHA-256 `C0C65603…`) vẫn là số đo hợp lệ đã chốt.

## Nguyên nhân 1 — Kiro CHƯA reload ⇒ phiên đo chạy BẢN CŨ

- Extension **đã** được build + cài vào Kiro: `extension/sdlc-agents-4-Enterprise-1.55.21.vsix`
  → `kiro --install-extension … --force` OK lúc **2026-12-04 01:30:53 local**.
- Bundle **trên đĩa** = bundle **đã cài** (SHA-256 `7F6CF1B74FB9F76BC9C22BAE10D8ECFCB207C9104D2AAAD810B001B2A2D26C8E`)
  ⇒ **không** phải lỗi cài sai / cache sai.
- Nhưng **không tiến trình Kiro nào khởi động SAU thời điểm cài** (tiến trình mới nhất start **2026-12-03 23:12:25 local**)
  ⇒ extension host vẫn giữ bundle cũ trong RAM ⇒ phiên UAT 20:57–21:23 UTC 12-03 (03:57–04:23 local 12-04) chạy **code cũ**.
- Bằng chứng artifact của chính phiên đó (`.pi/sessions/d3d9cd16-…/`):
  - `worker-findings-index.json`: **4/7** dòng còn mang chuỗi của bản cũ
    `[SYSTEM-CHECK UNVERIFIED — findings not validated against workspace]` (KK4 cũ);
  - **6/7** worker có `thinking ≈ 2400` (chưa áp cap tier-conditional **3600** của KK1);
  - `thinking_level_change: "off"` = **0** (KK1 chưa chạy);
  - transcript coordinator kết thúc `stop=aborted` với `textLen=0` ⇒ đúng lỗi KK2 của bản cũ.

## Nguyên nhân 2 — Bộ đo FALSE-PASS: không tìm thấy coordinator ⇒ I3 báo "OK"

- `pickCoordinator()` (`scripts/scorecard/session.mjs:30-35`) dò needle `"callerTabId":"<tab>"` + fallback `peer_spawn_tab`.
- **Format transcript mới** (sau Vòng 1) **không còn** `callerTabId` trong transcript coordinator:
  transcript coordinator có user message đầu chứa `[AUTO-DELEGATION] Plan …`;
  transcript **worker** mới chứa `from coordinator tab: <tabId>`.
  ⇒ `coord = null` ⇒ `session.coordinatorJsonl = null` ⇒ `G1.lastStop = 'none'`.
- Tệ hơn: `evaluateInvariants()` (`scripts/scorecard/cli.mjs:50-60`) chỉ coi `silentDeath` khi `!!ctx.coord?.last`
  ⇒ `coord = null` ⇒ **`I3 = OK` ⇒ mất penalty 25** ⇒ scorecard báo *"không có vi phạm"*
  trong khi coordinator **thật sự** chết im lặng (`stop=aborted`, `textLen=0`, chết lần 2 sau lượt tiếp tục).

⇒ `H = 87.39`, `ΔH = -12.61`, `I1 = OK`, `I3 = OK`, `penalty = 0` trong file này là **số đo của một hệ thống chưa được sửa**,
đo bằng **một bộ đo có lỗi false-pass** ⇒ **không dùng làm căn cứ so sánh với `r0`**.

## Lệnh tạo lại số đo hợp lệ (sau khi đã reload + sửa bộ đo)

```bash
# 1) Kiro: Developer: Reload Window  (hoặc restart Kiro) — BẮT BUỘC trước khi đo
# 2) chạy lại 4-Scope Golden Benchmark, lấy coordTabId mới
node scripts/uat-scorecard.mjs <newCoordTabId> \
  --prev documents/SA4E-445/scorecards/scorecard-r0-baseline.json --tag r1-fixed
```

Dùng tag **khác** (`r1-fixed`) để không đè lên file này.
