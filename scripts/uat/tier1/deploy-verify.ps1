param(
  [string]$Version = "",
  [string]$RepoRoot = ""
)

$ErrorActionPreference = "Stop"
if (-not $RepoRoot) { $RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path }
. (Join-Path $PSScriptRoot "version-resolve.ps1")
# Version = nguồn sự thật: extension/package.json (tránh hardcode stale).
if (-not $Version) { $Version = Resolve-ExtensionVersion $RepoRoot }
$extId = "dnguyenminh.sdlc-agents-4-enterprise-$Version"
$installed = Join-Path $env:USERPROFILE ".kiro\extensions\$extId"
$repoBundle = Join-Path $RepoRoot "extension\out\extension.js"
$installedBundle = Join-Path $installed "out\extension.js"

Write-Output "=== SHA-256 compare (repo vs installed) ==="
Write-Output "repo      : $repoBundle"
Write-Output "installed : $installedBundle"

if (-not (Test-Path $repoBundle)) { throw "repo bundle missing: $repoBundle" }
if (-not (Test-Path $installedBundle)) { throw "installed bundle missing: $installedBundle (extension not installed?)" }

$repoHash = (Get-FileHash -Algorithm SHA256 $repoBundle).Hash
$instHash = (Get-FileHash -Algorithm SHA256 $installedBundle).Hash

Write-Output "repo      SHA-256 : $repoHash"
Write-Output "installed SHA-256 : $instHash"
Write-Output ("repo size        : {0}" -f (Get-Item $repoBundle).Length)
Write-Output ("installed size   : {0}" -f (Get-Item $installedBundle).Length)

if ($repoHash -eq $instHash) {
  Write-Output "RESULT: MATCH (byte-exact)"
  exit 0
}
Write-Output "RESULT: MISMATCH"
exit 1
