# SA4E-459 Wave D — embed_image → export_docx/xlsx → jira_attach_file (+ missing .drawio) → mem_ingest_file
# for every updated document. Never transitions Jira. Results go to export-attach.log.json.
$ProgressPreference = 'SilentlyContinue'
$root = Resolve-Path "$PSScriptRoot/../../.."
$mcp = ((Get-Content "$root/.kiro/settings/mcp.json" -Raw | ConvertFrom-Json).mcpServers.'code-intelligence').url
$log = [System.Collections.Generic.List[object]]::new()

function Call([string]$name, [hashtable]$a) {
  $b = @{ jsonrpc = '2.0'; method = 'tools/call'; params = @{ name = $name; arguments = $a }; id = 1 } | ConvertTo-Json -Depth 10
  try {
    $c = (Invoke-WebRequest -Uri $mcp -Method POST -ContentType 'application/json' -Headers @{ Accept = 'application/json, text/event-stream' } -Body $b -TimeoutSec 900 -UseBasicParsing).Content
    $j = $c | ConvertFrom-Json
    if ($j.error) { return @{ ok = $false; text = $j.error.message } }
    $txt = ($j.result.content | ForEach-Object { $_.text }) -join ' '
    return @{ ok = -not $j.result.isError; text = $txt }
  } catch { return @{ ok = $false; text = $_.Exception.Message } }
}
function Dyn([string]$tool, [hashtable]$a) { Call 'execute_dynamic_tool' @{ toolName = $tool; arguments = $a } }
function Rec($t, $step, $file, $r) {
  $log.Add([pscustomobject]@{ ticket = $t; step = $step; file = $file; ok = $r.ok; detail = $r.text.Substring(0, [Math]::Min(220, $r.text.Length)) })
}
function KbType([string]$doc) {
  if ($doc -match '^(BRD|FSD|RTM)') { return 'REQUIREMENT' }
  if ($doc -match '^(TDD|SECURITY|AC-VERIFICATION)') { return 'ARCHITECTURE' }
  return 'PROCEDURE'
}
function Existing([string]$key) {
  $r = Dyn 'jira_get_issue' @{ issue_key = $key; fields = 'attachment' }
  return [regex]::Matches($r.text, '"filename":\s*"([^"]+)"') | ForEach-Object { $_.Groups[1].Value }
}

$tickets = '460', '461', '462', '463', '467', '468', '469', '470', '471', '472', '473', '474', '478', '459'
$docs = 'BRD', 'FSD', 'TDD', 'STP', 'STC', 'RTM', 'UG', 'TEST-REPORT', 'DPG', 'RLN', 'SECURITY-REVIEW', 'SECURITY-ASSESSMENT', 'AC-VERIFICATION-REPORT'
foreach ($t in $tickets) {
  $key = "SA4E-$t"; $dir = "documents/$key"
  $have = @(Existing $key)
  foreach ($d in $docs) {
    if (-not (Test-Path "$root/$dir/$d.md")) { continue }
    if ($t -eq '459' -and $d -notin 'RLN', 'AC-VERIFICATION-REPORT') { continue }
    if ($t -ne '459' -and $d -in 'RLN', 'AC-VERIFICATION-REPORT') { continue }
    if (-not (Select-String -Path "$root/$dir/$d.md" -Pattern '2026-12-24' -Quiet)) { continue }
    $ver = if ($d -eq 'UG') { if ($t -eq '463') { 'v1.0' } else { 'v2.0' } } else { 'v1.1' }
    $isX = $d -eq 'STC'; $ext = if ($isX) { 'xlsx' } else { 'docx' }
    $emb = "$dir/$d-embedded.md"; $out = "$dir/$d-$ver-$key.$ext"
    $r = Call 'embed_image' @{ file_path = "$dir/$d.md"; output_path = $emb }; Rec $t 'embed' $emb $r
    $r = Dyn ($(if ($isX) { 'export_xlsx' } else { 'export_docx' })) @{ file_path = $emb; file_name = "$d-$ver-$key"; output_path = $out }; Rec $t 'export' $out $r
    if ($r.ok -and (Test-Path "$root/$out")) { $r = Dyn 'jira_attach_file' @{ issue_key = $key; file_path = $out }; Rec $t 'attach' $out $r }
    $r = Call 'mem_ingest_file' @{ file_path = "$dir/$d.md"; type = (KbType $d); scope = 'PROJECT' }; Rec $t 'ingest' "$dir/$d.md" $r
  }
  foreach ($dw in (Get-ChildItem "$root/$dir/diagrams" -Filter *.drawio -ErrorAction SilentlyContinue)) {
    if ($have -contains $dw.Name) { continue }
    $r = Dyn 'jira_attach_file' @{ issue_key = $key; file_path = "$dir/diagrams/$($dw.Name)" }; Rec $t 'attach-drawio' $dw.Name $r
  }
  $log | ConvertTo-Json -Depth 4 | Set-Content "$PSScriptRoot/export-attach.log.json" -Encoding utf8
}
"done $($log.Count) steps, failed $(($log | Where-Object { -not $_.ok }).Count)"
