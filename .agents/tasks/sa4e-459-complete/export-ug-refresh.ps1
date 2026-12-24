# SA4E-459 Wave D (gate fix) - re-export + attach + ingest the three refreshed UGs and the AC report. Never transitions Jira.
$ProgressPreference = 'SilentlyContinue'
$root = Resolve-Path "$PSScriptRoot/../../.."
$mcp = ((Get-Content "$root/.kiro/settings/mcp.json" -Raw | ConvertFrom-Json).mcpServers.'code-intelligence').url
function Call([string]$name, [hashtable]$a) {
  $b = @{ jsonrpc = '2.0'; method = 'tools/call'; params = @{ name = $name; arguments = $a }; id = 1 } | ConvertTo-Json -Depth 10
  try {
    $j = (Invoke-WebRequest -Uri $mcp -Method POST -ContentType 'application/json' -Headers @{ Accept = 'application/json, text/event-stream' } -Body $b -TimeoutSec 900 -UseBasicParsing).Content | ConvertFrom-Json
    if ($j.error) { return @{ ok = $false; text = $j.error.message } }
    return @{ ok = -not $j.result.isError; text = (($j.result.content | ForEach-Object { $_.text }) -join ' ') }
  } catch { return @{ ok = $false; text = $_.Exception.Message } }
}
function Dyn([string]$tool, [hashtable]$a) { Call 'execute_dynamic_tool' @{ toolName = $tool; arguments = $a } }
$res = foreach ($t in '462', '467', '468', '459') {
  $key = "SA4E-$t"; $dir = "documents/$key"
  $doc = if ($t -eq '459') { 'AC-VERIFICATION-REPORT' } else { 'UG' }
  $name = "$doc-v2.1-$key"; $emb = "$dir/$doc-embedded.md"; $out = "$dir/$name.docx"
  $e = Call 'embed_image' @{ file_path = "$dir/$doc.md"; output_path = $emb }
  if ($e.ok) { $lines = Get-Content "$root/$emb" | ForEach-Object { if ($_ -match '^\s*-{3,}\s*$') { '* * *' } else { $_ } }; Set-Content "$root/$emb" $lines -Encoding utf8 }
  $x = Dyn 'export_docx' @{ file_path = $emb; file_name = $name; output_path = $out }
  $a = if ($x.ok -and (Test-Path "$root/$out")) { Dyn 'jira_attach_file' @{ issue_key = $key; file_path = $out } } else { @{ ok = $false; text = 'not exported' } }
  $i = Call 'mem_ingest_file' @{ file_path = "$dir/$doc.md"; type = $(if ($t -eq '459') { 'ARCHITECTURE' } else { 'PROCEDURE' }); scope = 'PROJECT' }
  [pscustomobject]@{ ticket = $key; doc = $doc; embed = $e.ok; export = $x.ok; attach = $a.ok; ingest = $i.ok; detail = ($x.text + ' | ' + $a.text).Substring(0, 160) }
}
$res | ConvertTo-Json | Set-Content "$PSScriptRoot/export-ug-refresh.log.json" -Encoding utf8
$res | Format-Table -AutoSize | Out-String
