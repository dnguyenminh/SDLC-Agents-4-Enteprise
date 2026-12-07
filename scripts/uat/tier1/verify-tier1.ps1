param(
  [string]$RepoRoot = "",
  [string]$Version = "",
  [switch]$SkipBuild,
  [switch]$SkipFullVitest,
  [string]$Cutoff = "2026-12-03T20:30:00"
)
$ErrorActionPreference = "Continue"
if (-not $RepoRoot) { $RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path }
. (Join-Path $PSScriptRoot "version-resolve.ps1")
$script:RepoRoot = $RepoRoot
# Version = nguồn sự thật: extension/package.json (tránh hardcode stale).
if (-not $Version) { $Version = Resolve-ExtensionVersion $RepoRoot }
$script:Version = $Version
$script:SkipFullVitest = [bool]$SkipFullVitest
$script:Cutoff = $Cutoff
$script:Tier1Dir = $PSScriptRoot
$script:Ext = Join-Path $RepoRoot "extension"
$script:Backend = Join-Path $RepoRoot "backend"
$script:Evidence = Join-Path $RepoRoot "documents\SA4E-445\evidence\tier1"
$script:Scorecards = Join-Path $RepoRoot "documents\SA4E-445\scorecards"
$script:SizeViolations = -1
$script:MarkerExit = 0
$script:FixMarkerExit = 0
$script:ResidueExit = 0
$script:DeadExit = 0
$script:FixRealExit = 0
New-Item -ItemType Directory -Force -Path $script:Evidence | Out-Null
. (Join-Path $PSScriptRoot "verify-tier1-files.ps1")
. (Join-Path $PSScriptRoot "verify-tier1-steps.ps1")
. (Join-Path $PSScriptRoot "verify-tier1-gates.ps1")

function Step($n) { Write-Line ""; Write-Line "=== $n ===" }

foreach ($cmd in @("node", "npx")) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    Write-Line "ERROR: thiếu lệnh '$cmd' — không thể đo. Dừng."
    exit 2
  }
}

Write-Line "REPO_ROOT=$script:RepoRoot"
Write-Line "EVIDENCE=$script:Evidence"

Step "1/10 tsc extension (npx tsc -p ./ --noEmit)"
$tscExtExit = Invoke-TscExtension

Step "2/10 tsc backend (npx tsc --noEmit)"
$tscBackExit = Invoke-TscBackend

Step "3/10 targeted vitest (Part 16-19 + KK11 + Part19)"
$vitestTargetExit = Invoke-TargetedVitest

$vitestFullExit = 0
if ($script:SkipFullVitest) {
  Step "4/10 full extension vitest SKIPPED"
} else {
  Step "4/10 full extension vitest (regression)"
  $vitestFullExit = Invoke-FullVitest
}

Step "5/10 size gate (Vong-1 touched extension/src files)"
$sizeExit = Invoke-SizeGate

$pkgExit = 0
$instExit = 0
if (-not $SkipBuild) {
  Step "6/10 npm run package:prod"
  $pkgExit = Invoke-Package
  Step "7/10 kiro --install-extension --force"
  $instExit = Invoke-InstallExtension
} else {
  Step "6-7/10 build + install SKIPPED"
}

Step "8/10 SHA-256 compare (repo vs installed bundle)"
$hashExit = Invoke-HashCompare

Step "9/10 PHAND-18 markers + fix marker + mutation residue"
$markerExit = Invoke-MarkerChecks

Step "10/10 dead export scan + fix-real wiring check"
$deadExit = Invoke-DeadExportChecks

Write-Line ""
Write-Line "SUMMARY: TSC_EXT=$tscExtExit TSC_BACK=$tscBackExit VITEST_TARGETED=$vitestTargetExit VITEST_FULL=$vitestFullExit SIZE=$script:SizeViolations PACKAGE=$pkgExit INSTALL=$instExit HASH=$hashExit MARKER=$script:MarkerExit FIX_MARKER=$script:FixMarkerExit RESIDUE=$script:ResidueExit DEAD=$script:DeadExit FIX_REAL=$script:FixRealExit"

Step "11/11 regenerate gates-latest.json (I1 evidence)"
$gatesExit = Invoke-GatesStep $tscExtExit $tscBackExit

$fail = 0
$codes = @($tscExtExit, $tscBackExit, $vitestTargetExit, $vitestFullExit, $sizeExit,
  $pkgExit, $instExit, $hashExit, $markerExit, $script:FixMarkerExit,
  $script:ResidueExit, $deadExit, $script:FixRealExit, $gatesExit)
foreach ($c in $codes) { if ($c -ne 0) { $fail = 1 } }
Write-Line "GATE_FAIL=$fail"
exit $fail
