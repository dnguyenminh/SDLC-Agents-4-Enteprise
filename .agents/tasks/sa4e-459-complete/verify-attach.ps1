$mcp='http://127.0.0.1:9183/mcp'
function T($name,$a){ $b=@{jsonrpc='2.0';method='tools/call';params=@{name=$name;arguments=$a};id=1}|ConvertTo-Json -Depth 10
 try{ $c=(Invoke-WebRequest $mcp -Method POST -ContentType 'application/json' -Headers @{Accept='application/json, text/event-stream'} -Body $b -UseBasicParsing -TimeoutSec 600).Content|ConvertFrom-Json; return (($c.result.content|%{$_.text}) -join ' ') }catch{ return 'ERR '+$_.Exception.Message } }
function D($tool,$a){ T 'execute_dynamic_tool' @{toolName=$tool;arguments=$a} }
function Cut($s){ $s=[string]$s; $s.Substring(0,[Math]::Min(160,$s.Length)) }
$o=@()
$o+= 'ingest467: '+(Cut (T 'mem_ingest_file' @{file_path='documents/SA4E-467/UG.md';type='PROCEDURE';scope='PROJECT'}))
foreach($k in 'SA4E-467','SA4E-468','SA4E-459','SA4E-462'){ $r=[string](D 'jira_get_issue' @{issue_key=$k;fields='attachment'}); $o+="$k v2.1 count: "+([regex]::Matches($r,'v2\.1-SA4E-\d+\.docx')).Count }
$o | Set-Content "$PSScriptRoot/verify-attach.txt"
