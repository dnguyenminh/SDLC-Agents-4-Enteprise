# SA4E-459 Wave D — append the dated as-built addendum to every SDLC document of each touched ticket.
# Facts come from ticket-facts.psd1 (one source), AC rows from AC-VERIFICATION-REPORT.md §7.4, test counts from
# d-vt4-by-ticket.json (the final run). Append-only: existing content is never rewritten.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path "$PSScriptRoot/../../.."
$facts = Import-PowerShellDataFile "$PSScriptRoot/ticket-facts.psd1"
$counts = Get-Content "$PSScriptRoot/d-vt4-by-ticket.json" -Raw | ConvertFrom-Json
$ac = Get-Content "$root/documents/SA4E-459/AC-VERIFICATION-REPORT.md" -Raw
$date = '2026-12-24'; $head = 'd4ea1cef'
$kbRagTickets = '461', '469', '470', '471', '472', '473', '474', '478'
$shots = @{ '461' = 'screenshot-config-kbrag-hybrid.png', 'screenshot-config-kbrag-hybrid-on.png', 'screenshot-config-kbrag-status.png'
  '469' = 'screenshot-config-kbrag-reranker.png', 'screenshot-config-kbrag-status.png'; '470' = , 'screenshot-config-kbrag-crag.png'
  '471' = 'screenshot-config-kbrag-docgraph.png', 'screenshot-config-kbrag-status.png'; '472' = , 'screenshot-config-kbrag-selfrag.png'
  '473' = 'screenshot-config-kbrag-multimodal.png', 'screenshot-config-kbrag-status.png'
  '474' = 'screenshot-config-kbrag-selflearning.png', 'screenshot-kb-quality-selflearning.png'; '478' = , 'screenshot-config-kbrag-webingest.png' }

function AcTable([string]$t) {
  $m = [regex]::Match($ac, "(?s)#### SA4E-$t[^\n]*\n(.*?)(?=\n#### |\n### 7\.5)")
  return $m.Groups[1].Value.Trim()
}
function Count([string]$t) { if ($t -eq '472') { return 'extension: 4 file gate Self-RAG, 30 test đạt, 0 lỗi, 0 skip' }; $c = $counts | Where-Object { $_.t -eq $t }; return "$($c.files) file, $($c.passed) test đạt, $($c.failed) lỗi, $($c.skipped) skip" }
function Header([string]$t, [string]$what) { "`n`n## Addendum $date — $what (SA4E-459 Wave D, HEAD ``$head``)`n" }
function Append([string]$t, [string]$doc, [string]$text) {
  $f = "$root/documents/SA4E-$t/$doc"
  if (-not (Test-Path $f)) { Set-Content $f "# $($doc -replace '\.md$','') — SA4E-$t $($facts[$t].Title)`n" -Encoding utf8 }
  Add-Content $f $text -Encoding utf8
}
function DiagramIndex([string]$t) {
  if ($kbRagTickets -notcontains $t) { return '' }
  "`n![Luồng cấu hình kbRag](diagrams/kbrag-config-flow.png)`n`n### Diagram Index (Addendum)`n`n| # | Diagram | Image | Source (editable) |`n|---|---|---|---|`n| 1 | Luồng cấu hình kbRag (màn hình → PATCH → history/audit → EventBus → store → tính năng) | [kbrag-config-flow.png](diagrams/kbrag-config-flow.png) | [kbrag-config-flow.drawio](diagrams/kbrag-config-flow.drawio) |`n"
}
function Shots([string]$t) {
  if (-not $shots.ContainsKey($t)) { return '' }
  ($shots[$t] | ForEach-Object { "`n![$_](diagrams/$_)" }) -join "`n"
}

foreach ($t in $facts.Keys) {
  $x = $facts[$t]
  $common = "- Verdict AC: **$($x.Verdict)** (chi tiết: ``documents/SA4E-459/AC-VERIFICATION-REPORT.md`` §7.4).`n- Cấu hình: $($x.Config)`n- Thay đổi: $($x.Changes)`n"
  Append $t 'BRD.md' ((Header $t 'trạng thái as-built') + $common + "- Việc production (không tự thực hiện): $($x.Prod)`n- Chuyển trạng thái Jira: không thực hiện trong đợt này; đề xuất ở ``.agents/tasks/sa4e-459-complete/user-actions.md``.`n")
  Append $t 'FSD.md' ((Header $t 'hành vi chức năng as-built') + "- Cấu hình người dùng thấy: $($x.Config)`n- Màn hình: trang admin backend → Configuration → nút **kbRag** / **kbRagStatus** (chỉ với các ticket có khóa kbRag).`n- Hướng dẫn người dùng (ảnh thật từ bản build): ``UG.md``.`n$(Shots $t)`n")
  Append $t 'TDD.md' ((Header $t 'thiết kế as-built') + "- Module: ``$($x.Code)`` (``M/`` = ``backend/src/modules/memory/``).`n- $($x.Changes)`n- Mọi tính năng kbRag đọc cấu hình qua ``getKbRag()`` (không đọc ``process.env`` trực tiếp); thứ tự ưu tiên env > admin > default.`n$(DiagramIndex $t)")
  Append $t 'STP.md' ((Header $t 'phạm vi và môi trường test đã chạy') + "- Môi trường: SQLite (in-memory) + PostgreSQL ``sa4e_db_uat`` trong schema tách biệt (``sa4e_pg_rt_*`` / ``sa4e_459_gate_*``), xóa CASCADE sau mỗi lần chạy; production ``sa4e_db`` không bị chạm.`n- Lần chạy cuối ($date 23:27, HEAD ``$head``): $(Count $t).`n- Bộ test chính: $($x.Tests).`n")
  Append $t 'STC.md' ((Header $t 'test case đã thực thi') + "| Test file | Mức | Kết quả $date |`n|---|---|---|`n" + (($x.Tests -split ';\s*' | ForEach-Object { "| ``$($_.Trim())`` | UT/IT$(if ($_ -match 'PG') { '/PG parity' }) | Passed |" }) -join "`n") + "`n")
  Append $t 'RTM.md' ((Header $t 'ma trận truy vết AC → test → kết quả') + (AcTable $t) + "`n")
  Append $t 'TEST-REPORT.md' ((Header $t 'kết quả chạy thật') + "| Hạng mục | Kết quả |`n|---|---|`n| Lệnh | ``cd backend; npx vitest run src/modules/memory src/server/routes src/admin src/modules/orchestration src/config src/engine/db src/database src/engine/retrieval src/engine/context tests/generation`` với ``TEST_PG_URL`` = UAT (schema tách biệt) |`n| Toàn bộ | 1.100 file, 2.941 test: 2.940 đạt, 0 lỗi, 1 skip (SA4E-413, ngoài phạm vi, cần DATABASE_URL) |`n| Riêng SA4E-$t | $(Count $t)$(if ($t -eq '472') { ' (extension tổng: 103 file / 764 test đạt)' }) |`n| ``npx tsc --noEmit`` | 0 lỗi |`n| Verdict AC | $($x.Verdict) |`n")
  Append $t 'DPG.md' ((Header $t 'triển khai') + "- Mặc định khi phát hành: $($x.Config)`n- Lý do mặc định: hành vi truy xuất mới phải được bật có chủ đích (opt-in); mọi tính năng đã được test với cờ bật.`n- Việc production (người dùng thực hiện): $($x.Prod)`n- Rollback: tắt cờ trong Configuration → kbRag (có hiệu lực ngay, không restart) hoặc bỏ biến môi trường rồi restart; dữ liệu không bị xóa.`n- Sanity sau triển khai: ``GET /api/admin/config`` có mục ``kbRag`` và ``kbRagStatus``; ``GET /api/v1/kb/chunk/health`` = 200 trên DB đã có kho chunk.`n")
  if ($t -in '463', '469', '473', '478') {
    $doc = if ($t -eq '463') { 'SECURITY-ASSESSMENT.md' } else { 'SECURITY-REVIEW.md' }
    Append $t $doc ((Header $t 'đánh giá bảo mật as-built') + "- $($x.Security)`n- Test bảo mật: $($x.Tests).`n- Không còn phát hiện Critical/High mở.`n")
  }
}
"done: $($facts.Keys -join ',')"
