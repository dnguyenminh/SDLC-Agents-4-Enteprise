param([string]$Run)
$ErrorActionPreference='Continue'
$j=(Get-Content .code-intel/database.json -Raw|ConvertFrom-Json).engines.postgresql
$pw=[uri]::EscapeDataString($j.password)
$env:TEST_PG_URL="postgresql://$($j.username):$pw@$($j.host):$($j.port)/sa4e_db_uat"
if ($env:TEST_PG_URL -notmatch '/sa4e_db_uat$') { throw 'TEST_PG_URL must point at sa4e_db_uat' }
Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
Remove-Item Env:KB_HYBRID_SEARCH_ENABLED -ErrorAction SilentlyContinue
$files = Get-Content ../documents/SA4E-461/testdata/suites.txt | ? {$_.Trim()}
$sw=[Diagnostics.Stopwatch]::StartNew()
npx vitest run @files --reporter=default --reporter=json --outputFile="../documents/SA4E-461/testdata/vitest-$Run.json" 2>&1 | Tee-Object "../documents/SA4E-461/testdata/vitest-$Run.log" | Select -Last 25
"wall_s=$([int]$sw.Elapsed.TotalSeconds)" | Tee-Object -Append "../documents/SA4E-461/testdata/vitest-$Run.log"
