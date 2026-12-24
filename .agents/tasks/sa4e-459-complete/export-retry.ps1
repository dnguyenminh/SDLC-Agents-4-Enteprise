# SA4E-459 Wave D — retry the exports that Pandoc refused ("Error parsing YAML metadata"): a `---` horizontal
# rule followed by `key: value`-looking text is read as a YAML block. Only the GENERATED *-embedded.md is
# changed (`---` rule -> `* * *`, same rendering); the source document stays as written.
$ProgressPreference = 'SilentlyContinue'
$root = Resolve-Path "$PSScriptRoot/../../.."
$mcp = ((Get-Content "$root/.kiro/settings/mcp.json" -Raw | ConvertFrom-Json).mcpServers.'code-intelligence').url
$log = Get-Content "$PSScriptRoot/export-attach.log.json" -Raw | ConvertFrom-Json
function Dyn([string]$tool, [hashtable]$a) {
  $b = @{ jsonrpc = '2.0'; method = 'tools/call'; params = @{ name = 'execute_dynamic_tool'; arguments = @{ toolName = $tool; arguments = $a } }; id = 1 } | ConvertTo-Json -Depth 10
  $j = (Invoke-WebRequest -Uri $mcp -Method POST -ContentType 'application/json' -Headers @{ Accept = 'application/json, text/event-stream' } -Body $b -TimeoutSec 900 -UseBasicParsing).Content | ConvertFrom-Json
  return @{ ok = -not $j.result.isError; text = (($j.result.content | ForEach-Object { $_.text }) -join ' ') }
}
$out = foreach ($f in ($log | Where-Object { -not $_.ok -and $_.step -eq 'export' })) {
  $docx = $f.file; $emb = $docx -replace '-v1\.1-SA4E-\d+\.docx$', '-embedded.md'; $key = "SA4E-$($f.ticket)"
  $lines = Get-Content "$root/$emb"; $lines = $lines | ForEach-Object { if ($_ -match '^\s*-{3,}\s*$') { '* * *' } else { $_ } }
  Set-Content "$root/$emb" $lines -Encoding utf8
  $r = Dyn 'export_docx' @{ file_path = $emb; file_name = [IO.Path]::GetFileNameWithoutExtension($docx); output_path = $docx }
  $a = if ($r.ok -and (Test-Path "$root/$docx")) { Dyn 'jira_attach_file' @{ issue_key = $key; file_path = $docx } } else { @{ ok = $false; text = 'not exported' } }
  [pscustomobject]@{ ticket = $f.ticket; file = $docx; export = $r.ok; attach = $a.ok; detail = $r.text.Substring(0, [Math]::Min(200, $r.text.Length)) }
}
$out | ConvertTo-Json | Set-Content "$PSScriptRoot/export-retry.log.json" -Encoding utf8
$out | Format-Table ticket, file, export, attach -AutoSize | Out-String
