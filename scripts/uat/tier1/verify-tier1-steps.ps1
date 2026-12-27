# SA4E-445 — Các bước đo của verify-tier1.ps1 (dot-sourced).
# Mỗi bước trả về EXIT CODE: 0 = OK, khác 0 = FAIL / KHÔNG đo được.
# NGUYÊN TẮC: KHÔNG BAO GIỜ biến "không lấy được kết quả" thành violation-count = 0.

function Write-Line([string]$text) { [Console]::Out.WriteLine($text) }

function Write-Lines($lines) {
  foreach ($l in @($lines)) { Write-Line ([string]$l) }
}

# BÀI HỌC (a) BOM: file JSON phải là UTF-8 KHÔNG BOM.
# `Out-File -Encoding utf8` trên PowerShell 7.6 thêm BOM (EF BB BF) ⇒ JSON.parse throw.
# Chuẩn hoá line-ending sang LF ⇒ byte đầu ổn định (7b 0a 20) trên mọi phiên bản PS.
function Write-Utf8NoBom([string]$path, [string]$content) {
  $lf = $content -replace "`r`n", "`n"
  [System.IO.File]::WriteAllText($path, $lf, (New-Object System.Text.UTF8Encoding($false)))
}

function Invoke-TscExtension {
  Push-Location $script:Ext
  npx tsc -p ./ --noEmit
  $code = $LASTEXITCODE
  Pop-Location
  Write-Line "TSC_EXTENSION_EXIT=$code"
  return $code
}

function Invoke-TscBackend {
  Push-Location $script:Backend
  npx tsc --noEmit
  $code = $LASTEXITCODE
  Pop-Location
  Write-Line "TSC_BACKEND_EXIT=$code"
  return $code
}

# BÀI HỌC (c) COMMAND LINE DÀI: Windows `cmd.exe` giới hạn 8.191 ký tự.
#   76 file test với đường dẫn TUYỆT ĐỐI (mỗi file ~100 ký tự) ⇒ "The command line
#   is too long" ⇒ bước đo KHÔNG chạy được ⇒ KHÔNG phải số đo (fail-loud).
#   ⇒ DÙNG ĐƯỜNG DẪN TƯƠNG ĐỐI (relative to extension/) + KHÔNG LẶP FILE.
# BÀI HỌC (d) SIZE-GATE: hàm <= 20 SLOC ⇒ danh sách filter tách ra helper (hành vi GIỐNG HỆT).
function Get-TargetedTestPatterns {
  return @(
    "sa4e-445-uat-part19*.test.ts",       # part19 (Vòng 1/19)
    "sa4e-445-uat-vong25*.test.ts",       # Vòng 2.5 — 4 suite replay fix1..fix4
    "sa4e-445-uat-live9b9af7b5*.test.ts", # Gói vá 4 lỗi hạ tầng (phiên live 9b9af7b5)
    "sa4e-445-pipeline-wiring.test.ts",   # Tầng 1.5 — wiring Real-LLM E2E Pre-UAT Gate
    "sa4e-445-uat-preuat-gate*.test.ts",  # Gói Pre-UAT Gate — root cause ESM
    "sa4e-445-uat-round5*.test.ts",       # Vòng 5 — chunk của lượt control + built-in
    "sa4e-445-uat-round6*.test.ts",       # Vòng 6 — 5 trụ cột 16K
    "sa4e-445-uat-7e010c33*.test.ts", "sa4e-454-harness-m2*.test.ts"  # UAT 7e010c33 + SA4E-454 M2 (H2/H3/H4 adversarial replay)
  )
}

function Get-TargetedTestNames {
  $dir = Join-Path $script:Ext "src\pi-workflow\__tests__"
  $names = @(Get-ChildItem $dir -Filter "sa4e-445-uat-part1*.test.ts" -File | Select-Object -ExpandProperty Name)
  foreach ($f in @(Get-TargetedTestPatterns)) {
    $names += @(Get-ChildItem $dir -Filter $f -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name)
  }
  # Vòng 5 — 3 file test CŨ đã đụng (fixture trung thực của đường chunk + mock
  # `pi-coding-agent` tách module) + KK11 (3 file ingest/recall của Phần 18).
  $names += @("sa4e-445-blueprint-part-a.test.ts", "sa4e-445-blueprint-part-a2.test.ts", "pi-agent-session-host.auto-chunk.test.ts")
  $names += @("sa4e-445-uat-part18-c-ingest.test.ts", "sa4e-445-uat-part18-c-recall.test.ts", "sa4e-445-uat-part18-fix-f-findings-ingest.test.ts")
  return @($names | Sort-Object -Unique)
}

function Get-TargetedTestFiles {
  $dir = Join-Path $script:Ext "src\pi-workflow\__tests__"
  $out = @()
  foreach ($n in @(Get-TargetedTestNames)) {
    if (Test-Path (Join-Path $dir $n)) { $out += ("src/pi-workflow/__tests__/" + $n) }
  }
  return $out
}

function Invoke-TargetedVitest {
  $files = @(Get-TargetedTestFiles)
  Write-Line ("targeted files: " + $files.Count)
  $log = Join-Path $script:Evidence "targeted-vitest.log"
  # BAI HOC (e) COMMAND LINE DAN — LAN 2 (vong 6.2, gate #29): `npx` di qua `cmd.exe`
  # (gioi han 8.191) => 117 file targeted (8.323) vuot => "The command line is too long"
  # => buoc do KHONG chay duoc. Gioi han THAT cua Windows (CreateProcess) la 32.767 =>
  # goi vitest qua `node <entry>`; `node_modules/.bin/vitest.cmd` CHINH LA node +
  # vitest.mjs + %* => cung process + cung tham so => ket qua do KHONG doi.
  # (bang chung A/B/C: 117 file / 781 test o ca 2 cach)
  $entry = @((Join-Path (Split-Path $script:Ext -Parent) "node_modules\vitest\vitest.mjs"), (Join-Path $script:Ext "node_modules\vitest\vitest.mjs")) | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $entry) { Write-Line "ERROR: khong tim thay vitest entry (node_modules/vitest/vitest.mjs)"; return 1 }
  Push-Location $script:Ext
  $out = node $entry run @files --reporter=dot 2>&1 | Tee-Object -FilePath $log | Select-Object -Last 18
  $code = $LASTEXITCODE
  Pop-Location
  Write-Lines $out
  Write-Line "VITEST_TARGETED_EXIT=$code"
  return $code
}

function Invoke-FullVitest {
  $log = Join-Path $script:Evidence "full-vitest.log"
  Push-Location $script:Ext
  $out = npx vitest run --reporter=dot 2>&1 | Tee-Object -FilePath $log | Select-Object -Last 18
  $code = $LASTEXITCODE
  Pop-Location
  Write-Lines $out
  Write-Line "VITEST_FULL_EXIT=$code"
  return $code
}

# Lỗi size-gate: KHÔNG đo được ⇒ KHÔNG được coi là "0 violation".
function Write-SizeGateError([string]$why) {
  Write-Line "ERROR: size-scan $why — SIZE không đo được (KHÔNG coi là 0 violation)"
  return 1
}

function Resolve-SizeGateResult($out, $code) {
  if ($code -ne 0) { return (Write-SizeGateError "CRASH (exit=$code)") }
  $miss = @($out | Select-String -Pattern "^MISS ")
  if ($miss.Count -gt 0) { return (Write-SizeGateError ("MISS " + $miss.Count + " file")) }
  $summary = ($out | Select-String -Pattern "total files: .* violations: (\d+)" | Select-Object -First 1)
  if (-not $summary) { return (Write-SizeGateError "không trả summary") }
  $script:SizeViolations = [int]$summary.Matches[0].Groups[1].Value
  Write-Line "SIZE_SCAN_VIOLATIONS=$script:SizeViolations"
  if ($script:SizeViolations -ne 0) { return 1 }
  return 0
}

function Invoke-SizeGate {
  $list = @(Get-TouchedFileList)
  $listFile = Join-Path $script:Evidence "touched.txt"
  Write-Utf8NoBom $listFile ($list -join "`n")
  Write-Line ("touched files: " + $list.Count)
  Push-Location $script:Ext
  $out = node (Join-Path $script:Tier1Dir "size-scan.cjs") $listFile 2>&1
  $code = $LASTEXITCODE
  Pop-Location
  Write-Lines $out
  return (Resolve-SizeGateResult $out $code)
}

function Get-KiroExe {
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\Kiro\bin\kiro.cmd"),
    (Join-Path $env:LOCALAPPDATA "Programs\Kiro\bin\kiro.exe")
  )
  foreach ($c in $candidates) { if (Test-Path $c) { return $c } }
  return "kiro"
}

function Invoke-Package {
  Push-Location $script:Ext
  $out = npm run package:prod 2>&1 | Select-Object -Last 12
  $code = $LASTEXITCODE
  Pop-Location
  Write-Lines $out
  Write-Line "PACKAGE_EXIT=$code"
  return $code
}

function Invoke-InstallExtension {
  $vsix = Join-Path $script:Ext "sdlc-agents-4-enterprise-$($script:Version).vsix"
  $kiroExe = Get-KiroExe
  $out = & $kiroExe --install-extension $vsix --force 2>&1 | Select-Object -Last 6
  $code = $LASTEXITCODE
  Write-Lines $out
  Write-Line "INSTALL_EXIT=$code"
  return $code
}

function Invoke-HashCompare {
  $ps1 = Join-Path $script:Tier1Dir "deploy-verify.ps1"
  $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $ps1 -Version $script:Version -RepoRoot $script:RepoRoot 2>&1
  $code = $LASTEXITCODE
  Write-Lines $out
  Write-Line "HASH_EXIT=$code"
  return $code
}

function Invoke-MarkerChecks {
  $out = node (Join-Path $script:Tier1Dir "marker-check.cjs") $script:RepoRoot $script:Version 2>&1
  $script:MarkerExit = $LASTEXITCODE
  Write-Lines ($out | Select-Object -Last 3)
  $out = node (Join-Path $script:Tier1Dir "fix-marker-check.cjs") $script:RepoRoot $script:Version 2>&1
  $script:FixMarkerExit = $LASTEXITCODE
  Write-Lines ($out | Select-Object -Last 3)
  $out = node (Join-Path $script:Tier1Dir "mutation-residue-check.cjs") 2>&1
  $script:ResidueExit = $LASTEXITCODE
  Write-Lines $out
  Write-Line "MARKER_EXIT=$script:MarkerExit FIX_MARKER_EXIT=$script:FixMarkerExit RESIDUE_EXIT=$script:ResidueExit"
  if ($script:MarkerExit -ne 0) { return $script:MarkerExit }
  if ($script:FixMarkerExit -ne 0) { return $script:FixMarkerExit }
  return $script:ResidueExit
}

function Invoke-DeadExportChecks {
  $out = node (Join-Path $script:Tier1Dir "dead-export-scan.cjs") 2>&1
  $script:DeadExit = $LASTEXITCODE
  Write-Lines ($out | Select-Object -Last 4)
  $out = node (Join-Path $script:Tier1Dir "fix-real-check.cjs") $script:RepoRoot 2>&1
  $script:FixRealExit = $LASTEXITCODE
  Write-Lines ($out | Select-Object -Last 4)
  Write-Line "DEAD_EXPORT_EXIT=$script:DeadExit FIX_REAL_EXIT=$script:FixRealExit"
  if ($script:DeadExit -ne 0) { return $script:DeadExit }
  return $script:FixRealExit
}
