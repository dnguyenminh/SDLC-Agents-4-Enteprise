# SA4E-445 — chạy riêng TARGETED vitest (dùng cho vòng verify nhanh).
$ErrorActionPreference = "Continue"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..\..")).Path
$script:RepoRoot = $repo
$script:Ext = Join-Path $repo "extension"
$script:Backend = Join-Path $repo "backend"
$script:Evidence = Join-Path $repo "documents\SA4E-445\evidence\tier1"
$script:Version = "1.55.21"
$script:SkipFullVitest = $false
$script:Cutoff = "2026-12-03T20:30:00"
$script:Tier1Dir = Join-Path $repo "scripts\uat\tier1"
. (Join-Path $script:Tier1Dir "verify-tier1-files.ps1")
. (Join-Path $script:Tier1Dir "verify-tier1-steps.ps1")
$files = @(Get-TargetedTestFiles)
Write-Output ("TARGETED_COUNT=" + $files.Count)
Push-Location $script:Ext
npx vitest run @files --reporter=dot 2>&1 | Select-Object -Last 12
Write-Output ("VITEST_TARGETED_EXIT=" + $LASTEXITCODE)
Pop-Location
