# SM helper — stage the 2 commits of SA4E-451 with EXPLICIT pathspecs.
#
# WHY: the ticket forbids `git add -A` / `git add .` (they would swallow the
# 8 dirty SA4E-190 files + the root vitest.config.ts + every untracked dir).
# This script stages ONLY the paths of the manifest, refuses a path that does
# not exist, and refuses a path that is NOT in the allowed roots.
#
# Usage: stage-commit-sa4e-451.ps1 -Manifest <file> [-DryRun]
param(
  [Parameter(Mandatory = $true)][string]$Manifest,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..\..')).Path
Set-Location $repo

# The ALLOWED roots — anything outside is refused (no accident, no wildcard).
$allowed = @(
  'extension/src/pi-workflow/',
  'extension/resources/\.sdlc-checksums\.json',
  'documents/SA4E-451/',
  'documents/SA4E-445/',
  'scripts/uat/tier1/'
)
# The FORBIDDEN paths (the ticket's explicit no-touch list).
$forbidden = @(
  'documents/SA4E-190/',
  'vitest.config.ts',
  'scripts/scorecard/',
  '.code-intel/',
  '.pi/',
  'graphify-out/',
  '.pi'
)

$paths = @(Get-Content $Manifest -Encoding utf8 | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
Write-Host "manifest: $Manifest · $($paths.Count) path(s)"

$bad = @()
foreach ($p in $paths) {
  $norm = $p.Replace('\', '/')
  if ($norm -notmatch ($allowed -join '|') -and $norm -notlike 'documents/SA4E-445/*') { $bad += "NOT-ALLOWED: $norm" }
  foreach ($f in $forbidden) { if ($norm -like "$f*" ) { $bad += "FORBIDDEN: $norm" } }
  if (-not (Test-Path (Join-Path $repo $norm))) { $bad += "MISSING: $norm" }
}
if ($bad.Count) {
  Write-Host '--- REFUSED ---'
  $bad | ForEach-Object { Write-Host "  $_" }
  exit 1
}

# The paths that are ALREADY staged (must be 0 before staging).
$pre = @(git diff --cached --name-only)
if ($pre.Count) { Write-Host '--- REFUSED: something is already staged ---'; $pre | ForEach-Object { Write-Host "  $_" }; exit 1 }

Write-Host '--- to stage ---'
$paths | ForEach-Object { Write-Host "  $_" }
if ($DryRun) { Write-Host 'DRY-RUN: nothing staged.'; exit 0 }

# EXPLICIT pathspecs only — never `git add -A` / `git add .`.
git add -- $paths
if ($LASTEXITCODE -ne 0) { Write-Host 'STAGE_EXIT=1'; exit 1 }

$staged = @(git diff --cached --name-only)
Write-Host "STAGED_COUNT=$($staged.Count)"
$staged | ForEach-Object { Write-Host "  $_" }
$extra = @($staged | Where-Object { $s = $_; -not ($paths | Where-Object { $s.Replace('\','/') -eq $_.Replace('\','/') }) })
if ($extra.Count) { Write-Host '--- REFUSED: staged paths OUTSIDE the manifest ---'; $extra | ForEach-Object { Write-Host "  $_" }; exit 1 }
Write-Host 'STAGE_OK=1 (every staged path is in the manifest)'
exit 0
