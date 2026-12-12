# SA4E-451 — SM helper: the LIVE E2E r18 (same conditions as r17/r16).
#
# WHY THIS IS A SCRIPT: the run takes ~24 minutes, so it runs in the BACKGROUND
# while the other gates work. The script also proves FRESHNESS: the SHA-256 of
# every production file of the ticket is captured BEFORE and AFTER the run — if
# they differ, the run did not exercise the code that was reviewed.
#
# Usage (from the repo root):
#   powershell -NoProfile -ExecutionPolicy Bypass -File `
#     documents/SA4E-445/evidence/tier1/run-live-e2e-r18.ps1
#
# Conditions (IDENTICAL to r16/r17):
#   - LLM      : http://127.0.0.1:1234/v1  (router), model alias `qwen-text`, served window 16384
#   - prev     : documents/SA4E-445/scorecards/scorecard-r2.json   (the SAME prev as r16)
#   - mode     : full
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here '..\..\..\..')
$ev = Join-Path $root 'documents\SA4E-445\evidence\tier1'
$tag = if ($env:SA4E_451_TAG) { $env:SA4E_451_TAG } else { 'preuat-qwen16k-r18' }
$prev = 'documents/SA4E-445/scorecards/scorecard-r2.json'

# The production files whose SHA-256 proves the run tested the reviewed code.
$prod = @(
  'extension/src/pi-workflow/peer/report-verdict-anchor.ts',
  'extension/src/pi-workflow/peer/report-sanitize.ts',
  'extension/src/pi-workflow/peer/findings-directive.ts',
  'extension/src/pi-workflow/peer/report-verdict-denial.ts',
  'extension/src/pi-workflow/peer/finding-verify-verdict.ts',
  'extension/src/pi-workflow/peer/report-verdict-marker.ts',
  'extension/src/pi-workflow/peer/worker-findings-kb-index-entry.ts',
  'extension/src/pi-workflow/peer/worker-findings-status-states.ts',
  'extension/src/pi-workflow/session-host/coordinator-verified-appendix.ts'
)
$before = @{}
foreach ($f in $prod) { $p = Join-Path $root $f; if (Test-Path $p) { $before[$f] = (Get-FileHash $p -Algorithm SHA256).Hash } }

$env:LIVE_LLM_BASE_URL = 'http://127.0.0.1:1234/v1'
$env:LIVE_LLM_MODEL = 'qwen-text'

Write-Host "=== SA4E-451 LIVE E2E $tag ==="
Write-Host "REPO_ROOT=$root"
Write-Host "LIVE_LLM_BASE_URL=$($env:LIVE_LLM_BASE_URL) LIVE_LLM_MODEL=$($env:LIVE_LLM_MODEL)"
Write-Host "PREV=$prev"

# 1) The PREFLIGHT (the bundle MUST be the installed one).
$preLog = Join-Path $ev "live-e2e-preflight-$($tag -replace '^.*-(r\d+)$','$1').log"
Write-Host "--- preflight ---"
& node (Join-Path $root 'scripts\uat\live-e2e-preflight.mjs') --check-vsix 2>&1 | Tee-Object -FilePath $preLog
if ($LASTEXITCODE -ne 0) { Write-Host 'PREFLIGHT_EXIT=1'; exit 1 }
Write-Host 'PREFLIGHT_EXIT=0'

# 2) The LIVE E2E (the real pipeline against the real LLM).
#    --timeout-min 50 = THE SAME wall-clock budget as r16/r17 (the default is 30).
$runLog = Join-Path $ev "live-e2e-full-$tag.log"
Write-Host "--- live e2e (this takes ~24 min) ---"
# node writes deprecation warnings to stderr — with ErrorActionPreference=Stop that
# would abort the script. The EXIT CODE is the real signal.
$ErrorActionPreference = 'Continue'
& node (Join-Path $root 'scripts\uat\tier2-live-llm-e2e.mjs') --mode full --prev $prev --tag $tag --timeout-min 50 2>&1 |
  Tee-Object -FilePath $runLog
$e2eCode = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
Write-Host "E2E_EXIT=$e2eCode"

# 3) The FRESHNESS proof (the production code did not change during the run).
$changed = @()
foreach ($f in $before.Keys) {
  $p = Join-Path $root $f
  $now = (Get-FileHash $p -Algorithm SHA256).Hash
  if ($now -ne $before[$f]) { $changed += $f }
}
Write-Host ("PRODUCTION_CHANGED_DURING_RUN={0}" -f $changed.Count)
foreach ($f in $changed) { Write-Host "  CHANGED: $f" }
Write-Host ("E2E_FRESH={0}" -f $(if ($changed.Count -eq 0) { 'YES' } else { 'NO' }))
exit $e2eCode
