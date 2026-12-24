# SA4E-459 Wave D — STATUS.json gets a `waveD_2026_12_24` block, RUN-LOG.md gets an appended section.
# Files that already carried someone else's uncommitted edits (baseline) are NOT touched: SA4E-460/RUN-LOG.md,
# SA4E-461/RUN-LOG.md, SA4E-461/STATUS.json; their Wave D record goes to the epic SA4E-459 files instead.
$ErrorActionPreference = 'Stop'
$root = Resolve-Path "$PSScriptRoot/../../.."
$facts = Import-PowerShellDataFile "$PSScriptRoot/ticket-facts.psd1"
$counts = Get-Content "$PSScriptRoot/d-vt4-by-ticket.json" -Raw | ConvertFrom-Json
$att = @(Get-Content "$PSScriptRoot/export-attach.log.json" -Raw | ConvertFrom-Json) + @((Get-Content "$PSScriptRoot/export-retry.log.json" -Raw | ConvertFrom-Json) | ForEach-Object { [pscustomobject]@{ ticket = $_.ticket; step = 'attach'; ok = $_.attach } })
$skip = @('documents/SA4E-460/RUN-LOG.md', 'documents/SA4E-461/RUN-LOG.md', 'documents/SA4E-461/STATUS.json')
$now = '2026-12-24T23:59:00+07:00'

function Block([string]$t) {
  $x = $facts[$t]; $c = $counts | Where-Object { $_.t -eq $t }
  $a = @($att | Where-Object { $_.ticket -eq $t -and $_.ok -and $_.step -like 'attach*' }).Count
  [ordered]@{
    updatedAt = $now; branch = 'SA4E-445'; head = 'd4ea1cef'; acVerdict = $x.Verdict
    tests = if ($t -eq '472') { 'extension 4 files / 30 passed (total extension 103 files / 764 passed)' } else { "$($c.files) files / $($c.passed) passed / $($c.failed) failed / $($c.skipped) skipped" }
    pgParity = 'executed on sa4e_db_uat isolated schemas'
    userGuide = 'end-user format, real screenshots / real transcripts (2026-12-24)'
    jiraAttachments = $a; jiraTransition = 'not performed (recommendation in user-actions.md)'
    report = 'documents/SA4E-459/AC-VERIFICATION-REPORT.md §7'
  }
}
function AddStatus([string]$rel, $block) {
  $f = "$root/$rel"; if ($skip -contains $rel -or -not (Test-Path $f)) { return }
  $s = (Get-Content $f -Raw).TrimEnd(); if (-not $s.EndsWith('}')) { throw "unexpected JSON tail in $rel" }
  $json = ($block | ConvertTo-Json -Depth 5) -replace "`n", "`n  "
  Set-Content $f ($s.Substring(0, $s.Length - 1).TrimEnd() + ",`n  `"waveD_2026_12_24`": $json`n}`n") -NoNewline -Encoding utf8
  $null = Get-Content $f -Raw | ConvertFrom-Json  # throws when the result is not valid JSON
}
function AddRunLog([string]$rel, [string]$t, $block) {
  $f = "$root/$rel"; if ($skip -contains $rel) { return }
  Add-Content $f "`n`n## 2026-12-24 — SA4E-459 Wave D (documents + evidence + Jira attach)`n`n| # | Timestamp | Agent | Phase | Action | Result |`n|---|---|---|---|---|---|`n| D-1 | 2026-12-24 23:59 | dev-agent | 5.5 / 6 | Docs as-built addendum (BRD/FSD/TDD/STP/STC/RTM/TEST-REPORT/DPG), UG end-user format, tests $($block.tests), $($block.jiraAttachments) Jira attachments, KB ingest | ✅ $($block.acVerdict) |" -Encoding utf8
}

foreach ($t in $facts.Keys) {
  $b = Block $t
  AddStatus "documents/SA4E-$t/STATUS.json" $b
  AddRunLog "documents/SA4E-$t/RUN-LOG.md" $t $b
}
# Epic: one block carrying every ticket, including the 460/461 records that could not go into their own files.
$epic = [ordered]@{ updatedAt = $now; head = 'd4ea1cef'; backendTests = '1100 files / 2941 tests: 2940 passed, 0 failed, 1 skipped (SA4E-413, needs DATABASE_URL)'; tsc = 'backend 0 errors, extension 0 errors'
  stories = [ordered]@{}; note = 'SA4E-460/RUN-LOG.md, SA4E-461/RUN-LOG.md and SA4E-461/STATUS.json carried pre-existing uncommitted edits by another session; their Wave D record is kept here.' }
foreach ($t in ($facts.Keys | Sort-Object)) { $epic.stories["SA4E-$t"] = (Block $t) }
AddStatus 'documents/SA4E-459/STATUS.json' $epic
Add-Content "$root/documents/SA4E-459/RUN-LOG.md" "`n`n## 2026-12-24 — Wave D close-out`n`n| # | Timestamp | Agent | Phase | Action | Result |`n|---|---|---|---|---|---|`n| D-1 | 2026-12-24 23:59 | dev-agent | 5.5 / 6 | AC report §7 (13 stories, 0 FAIL), docs + UG + DOCX/XLSX + Jira attach + KB ingest for 460–478; fixes 17d28922, 2af48357, d4ea1cef | ✅ |`n| D-2 | 2026-12-24 23:59 | dev-agent | 5.5 | SA4E-460 / SA4E-461 Wave D record kept in STATUS.json of the epic (own RUN-LOG/STATUS had foreign uncommitted edits) | ✅ |" -Encoding utf8
'status written'
