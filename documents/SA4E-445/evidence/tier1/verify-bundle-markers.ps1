# SA4E-451 — SM helper: the BUNDLE FRESHNESS proof for the round-3 fix.
#
# WHY: the canonical gate proves `repo bundle == installed bundle` (byte-exact),
# but its FIX_MARKER list is the SA4E-445 list — it does NOT assert that the
# SA4E-451 fix is IN the bundle. This helper does exactly that, and writes a
# citable log (the identifiers are minified away by esbuild; the REGEX LITERAL
# and the replacement STRING survive the bundler).
#
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File verify-bundle-markers.ps1
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here '..\..\..\..')
$ext = Join-Path $root 'extension'
$version = (Get-Content (Join-Path $ext 'package.json') -Raw | ConvertFrom-Json).version
$repoBundle = Join-Path $ext 'out\extension.js'
$installed = Join-Path $env:USERPROFILE ".kiro\extensions\dnguyenminh.sdlc-agents-4-enterprise-$version\out\extension.js"

# The markers of the SA4E-451 fix (the identifiers are minified away by
# esbuild; the REGEX LITERAL and the replacement STRING survive the bundler).
# Every marker below is a FRESHNESS marker: the literal does NOT exist in the
# production source at the pre-fix HEAD (`git grep -F` against HEAD), so its
# presence in the bundle PROVES that the fix is really shipped.
$markers = @(
  @{ id = 'R1-c3-source-file-re'; lit = '([A-Za-z0-9_@./\\-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh))'; rule = 'R1 — the appendix follows the c3 mainFileOf semantics' },
  @{ id = 'R1-code-ext-re'; lit = '\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|rb|cs|sql|ya?ml|sh)$/i'; rule = 'R1 — the localPath fallback of the c3 order' },
  @{ id = 'R2-defect-noun-family'; lit = 'bugs?|defects?|errors?|crash(?:es)?|regressions?|failures?|problems?|issues?|violations?|null-safety'; rule = 'R2 — the DEFECT-DENIAL rule' },
  @{ id = 'R2-no-longer-exclusion'; lit = '\\bno\\b(?!\\s+longer\\b)'; rule = 'R2 — a bare "no longer" is a CLAIM, never a denial' },
  @{ id = 'R3-marker-case-insensitive'; lit = '\[CONFIRMED\]/i'; rule = 'R3 — the marker mirrors the gate (case-insensitive)' },
  @{ id = 'R3-replacement'; lit = '[UNVERIFIED]'; rule = 'R3 — the verdict is REPLACED (never deleted)' },
  @{ id = 'R3-prompt-contract'; lit = 'belongs to a finding line, never to a section title'; rule = 'R3 — the prompt keeps [CONFIRMED] on a finding line' }
)

Write-Host "=== SA4E-451 bundle freshness (round-3 fix) ==="
Write-Host "VERSION=$version"
$repoText = if (Test-Path $repoBundle) { [System.IO.File]::ReadAllText($repoBundle) } else { '' }
$instText = if (Test-Path $installed) { [System.IO.File]::ReadAllText($installed) } else { '' }
$repoSha = if (Test-Path $repoBundle) { (Get-FileHash $repoBundle -Algorithm SHA256).Hash } else { 'MISSING' }
$instSha = if (Test-Path $installed) { (Get-FileHash $installed -Algorithm SHA256).Hash } else { 'MISSING' }
Write-Host "repo      SHA-256 : $repoSha"
Write-Host "installed SHA-256 : $instSha"
Write-Host ("byte-exact match   : {0}" -f ($repoSha -eq $instSha -and $repoSha -ne 'MISSING'))

$fail = 0
foreach ($m in $markers) {
  $r = $repoText.Contains($m.lit)
  $i = $instText.Contains($m.lit)
  if (-not ($r -and $i)) { $fail++ }
  Write-Host ("  {0,-26} repo={1,-5} installed={2,-5}  ({3})" -f $m.id, $r, $i, $m.rule)
}
Write-Host "MARKERS_FAILED=$fail"
Write-Host ("BUNDLE_FRESHNESS_EXIT={0}" -f $(if ($fail -eq 0 -and $repoSha -eq $instSha) { 0 } else { 1 }))
exit $(if ($fail -eq 0 -and $repoSha -eq $instSha) { 0 } else { 1 })
