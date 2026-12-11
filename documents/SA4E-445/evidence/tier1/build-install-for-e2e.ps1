# SA4E-451 — SM helper: build + install + verify the bundle BEFORE the live E2E.
#
# WHY: the live E2E runs against the INSTALLED extension. The Canonical Gate
# also does package+install (step 6-7) but only AFTER the full vitest (~30 min).
# This helper lets SM produce the SAME installed bundle up-front, so the live
# E2E (24 min) can run in PARALLEL with the gate. The gate re-packages at its
# step 6 — the bundle is byte-identical because the production code did not
# change in between (only test files, which are NOT bundled).
#
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File build-install-for-e2e.ps1
# Output: the repo-vs-installed SHA-256 (must be MATCH byte-exact) + the marker
#         presence of the SA4E-451 round-3 fix.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here '..\..\..\..')
$ext = Join-Path $root 'extension'
$tier1 = Join-Path $root 'scripts\uat\tier1'
$version = (Get-Content (Join-Path $ext 'package.json') -Raw | ConvertFrom-Json).version

# `Write-Line` is a helper of verify-tier1-steps.ps1 — this script is standalone.
function Write-Line($m) { Write-Host $m }

Write-Line "=== SA4E-451 build+install for E2E ==="
Write-Line "REPO_ROOT=$root"
Write-Line "VERSION=$version"

Push-Location $ext
# npm writes warnings to stderr — with ErrorActionPreference=Stop that would be a
# terminating error. The EXIT CODE is the real signal.
$ErrorActionPreference = 'Continue'
$out = npm run package:prod 2>&1 | Select-Object -Last 12
$pkgCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
Pop-Location
$out | ForEach-Object { Write-Line $_ }
Write-Line "PACKAGE_EXIT=$pkgCode"
if ($pkgCode -ne 0) { Write-Line 'BUILD_INSTALL_EXIT=1'; exit 1 }

$vsix = Join-Path $ext "sdlc-agents-4-enterprise-$version.vsix"
$kiroExe = Get-Command kiro -ErrorAction SilentlyContinue
$kiroPath = if ($kiroExe) { $kiroExe.Source } else { 'kiro' }
$ErrorActionPreference = 'Continue'
$out2 = & $kiroPath --install-extension $vsix --force 2>&1 | Select-Object -Last 6
$instCode = $LASTEXITCODE
$out3 = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $tier1 'deploy-verify.ps1') -Version $version -RepoRoot $root 2>&1
$hashCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
$out2 | ForEach-Object { Write-Line $_ }
Write-Line "INSTALL_EXIT=$instCode"
if ($instCode -ne 0) { Write-Line 'BUILD_INSTALL_EXIT=1'; exit 1 }
$out3 | ForEach-Object { Write-Line $_ }
Write-Line "HASH_EXIT=$hashCode"

# The freshness markers of the SA4E-451 fix (the identifiers are minified away,
# but the REGEX LITERAL and the replacement STRING survive the bundler).
$repoBundle = Join-Path $ext 'out\extension.js'
$installed = Join-Path $env:USERPROFILE ".kiro\extensions\dnguyenminh.sdlc-agents-4-enterprise-$version\out\extension.js"
$markers = @('\[CONFIRMED\]/i', '[UNVERIFIED]')
foreach ($b in @(@('repo', $repoBundle), @('installed', $installed))) {
  $text = if (Test-Path $b[1]) { [System.IO.File]::ReadAllText($b[1]) } else { '' }
  foreach ($m in $markers) {
    Write-Line ("MARKER {0} :: {1} => {2}" -f $b[0], $m, $text.Contains($m))
  }
}

$ok = ($hashCode -eq 0)
Write-Line ("BUILD_INSTALL_EXIT={0}" -f $(if ($ok) { 0 } else { 1 }))
exit $(if ($ok) { 0 } else { 1 })
