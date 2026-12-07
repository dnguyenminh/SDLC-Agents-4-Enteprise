# SA4E-445 — Bằng chứng I1: gates-latest.json (full run) hoặc gates-latest.partial.json (partial run).
#
# BÀI HỌC (a) BOM: file phải là UTF-8 KHÔNG BOM.
#   `Out-File -Encoding utf8` trên PowerShell 7.6 thêm BOM (EF BB BF) ⇒ JSON.parse throw
#   ⇒ scorecard im lặng hạ I1 xuống UNKNOWN ⇒ mất penalty 15.
# BÀI HỌC (b) PARTIAL: run partial KHÔNG BAO GIỜ ghi đè bằng chứng của full run.

# Đọc JSON; file hỏng ⇒ WARN 1 lần + null (KHÔNG im lặng coi như "chưa có").
function Read-JsonOrNull([string]$path) {
  if (-not (Test-Path $path)) { return $null }
  $raw = [System.IO.File]::ReadAllText($path)
  try { return ($raw | ConvertFrom-Json) }
  catch {
    Write-Line "WARN: $path không parse được (JSON hỏng) — coi như KHÔNG có dữ liệu đo được"
    return $null
  }
}

function New-GatesPayload {
  param($TscExt, $TscBack, $Failed, $Passed, $FilesFailed, $FilesTotal, $Partial, $Skipped, $SizeViolations)
  $gates = [ordered]@{
    generatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    round = "Vong-2.5 (G2 measurement harness claim-aware + Coverage Scope Batch + pxVal false-rejection fix + coordinator/QA polish (language line + claim citation + qa lens) + mem_search 2-tang compaction + 16K leaf budget fix + va 4 BUG AN: mem headroom transcript + scope label wiring + verdict tokens + sibling line bounds) + GOI VA 4 LOI HA TANG P0/P1 (live 9b9af7b5: kbId trung do slug cut + mem_get fallback localPath + race learnNCtx self-heal 1 lan + leaf prompt 16K + false fabricated + giu verifiedCount)"
    tscErrors = $TscExt
    tscBackendErrors = $TscBack
    testFailed = $Failed
    testPassed = $Passed
    testFilesFailed = $FilesFailed
    testFilesTotal = $FilesTotal
    # BẰNG CHỨNG (KHÔNG đổi công thức I1): số vi phạm size gate của vòng này.
    # Trước đây một vòng FAIL size gate vẫn ghi gates "xanh" ⇒ bằng chứng bị
    # "rửa trắng" (silent failure). Nay vi phạm hiện RÕ trong chính file gates.
    sizeViolations = $SizeViolations
  }
  if ($Partial) {
    $gates["partial"] = $true
    $gates["skipped"] = @($Skipped)
  }
  return $gates
}

# Đọc số liệu vitest từ log; KHÔNG parse được ⇒ null (KHÔNG default 0).
function Read-VitestCounts([string]$logPath) {
  if (-not (Test-Path $logPath)) { Write-Line "ERROR: không có log vitest: $logPath"; return $null }
  $text = [System.IO.File]::ReadAllText($logPath)
  $counts = [ordered]@{ failed = 0; passed = 0; filesFailed = 0; filesTotal = 0 }
  if ($text -match "Test Files\s+(?:(\d+)\s+failed\s*\|\s*)?(\d+)\s+passed") {
    $counts.filesFailed = if ($Matches[1]) { [int]$Matches[1] } else { 0 }
    $counts.filesTotal = [int]$Matches[2]
  } else { Write-Line "ERROR: log vitest không có dòng summary 'Test Files ...'"; return $null }
  if ($text -match "Tests\s+(?:(\d+)\s+failed\s*\|\s*)?(\d+)\s+passed") {
    $counts.failed = if ($Matches[1]) { [int]$Matches[1] } else { 0 }
    $counts.passed = [int]$Matches[2]
  } else { Write-Line "ERROR: log vitest không có dòng summary 'Tests ...'"; return $null }
  return $counts
}

function Invoke-GatesStep {
  param($TscExt, $TscBack)
  $gatesPath = Join-Path $script:Scorecards "gates-latest.json"
  $partialPath = Join-Path $script:Scorecards "gates-latest.partial.json"
  if ($script:SkipFullVitest) {
    $payload = New-GatesPayload -TscExt $TscExt -TscBack $TscBack -Failed $null -Passed $null -FilesFailed $null -FilesTotal $null -Partial $true -Skipped @("fullVitest") -SizeViolations $script:SizeViolations
    Write-Utf8NoBom $partialPath (($payload | ConvertTo-Json -Depth 5))
    Write-Line ("gates-latest.partial.json: " + (Get-Content $partialPath -Raw))
    Write-Line "WARN: full vitest không chạy ⇒ gates-latest.json KHÔNG được cập nhật (bằng chứng I1 phải là full run)"
    return 0
  }
  $counts = Read-VitestCounts (Join-Path $script:Evidence "full-vitest.log")
  if (-not $counts) { Write-Line "ERROR: gates-latest.json KHÔNG được cập nhật (không đọc được số liệu vitest)"; return 1 }
  $payload = New-GatesPayload -TscExt $TscExt -TscBack $TscBack -Failed $counts.failed -Passed $counts.passed -FilesFailed $counts.filesFailed -FilesTotal $counts.filesTotal -Partial $false -Skipped @() -SizeViolations $script:SizeViolations
  Write-Utf8NoBom $gatesPath (($payload | ConvertTo-Json -Depth 5))
  Write-Line ("gates-latest.json: " + (Get-Content $gatesPath -Raw))
  if (Test-Path $partialPath) { Write-Line "NOTE: gates-latest.partial.json (partial run trước) đã bị thay thế bởi gates-latest.json đầy đủ" }
  return 0
}
