# SA4E-459 Wave D — (re)start an ISOLATED backend for UG evidence: temp data dir, port 48799, same env as the
# repo's tests/e2e/setup/global-setup.ts. Changes the first-login admin password (temp instance only) and stores it
# in %TEMP%\sa4e-ug-pw.txt (never printed). Then runs the transcript and screenshot capture.
$ProgressPreference = 'SilentlyContinue'
$root = Resolve-Path "$PSScriptRoot/../../.."
Get-NetTCPConnection -LocalPort 48799 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
Start-Sleep 2
$d = Join-Path $env:TEMP ("sa4e-ug-" + [guid]::NewGuid().ToString('N').Substring(0, 8)); New-Item -ItemType Directory $d | Out-Null
$vars = @{ CODE_INTEL_DATA_DIR = $d; CODE_INTEL_WORKSPACE = $d; CODE_INTEL_PORT = '48799'; ADMIN_INITIAL_PASSWORD = 'test-admin-pw-01'; NODE_ENV = 'test'; LOG_LEVEL = 'warn' }
foreach ($k in $vars.Keys) { Set-Item "Env:$k" $vars[$k] }
$p = Start-Process cmd.exe -ArgumentList '/c', 'npx tsx src/index.ts' -WorkingDirectory "$root/backend" -PassThru -WindowStyle Hidden -RedirectStandardOutput "$d/out.log" -RedirectStandardError "$d/err.log"
foreach ($k in $vars.Keys) { Remove-Item "Env:$k" }
Set-Content "$env:TEMP/sa4e-ug-instance.txt" "$($p.Id) $d"
for ($i = 0; $i -lt 40; $i++) { try { Invoke-WebRequest 'http://127.0.0.1:48799/health' -UseBasicParsing -TimeoutSec 3 | Out-Null; break } catch { Start-Sleep 3 } }
$np = 'UgCapture' + [guid]::NewGuid().ToString('N').Substring(0, 12) + '!A1'
$t = Invoke-RestMethod 'http://127.0.0.1:48799/api/admin/auth/login' -Method POST -ContentType 'application/json' -Body '{"username":"admin","password":"test-admin-pw-01"}'
Invoke-WebRequest 'http://127.0.0.1:48799/api/admin/auth/change-password' -Method POST -ContentType 'application/json' -Headers @{ Authorization = "Bearer $($t.token)" } -Body (@{ currentPassword = 'test-admin-pw-01'; newPassword = $np } | ConvertTo-Json -Compress) -UseBasicParsing | Out-Null
Set-Content "$env:TEMP/sa4e-ug-pw.txt" $np -NoNewline
Copy-Item (Get-ChildItem "$root/documents" -Recurse -Filter architecture.drawio | Select-Object -First 1).FullName "$d/architecture.drawio" -Force
$env:ADMIN_PW = $np
& pwsh -NoProfile -File "$PSScriptRoot/ug-transcripts.ps1" -Base 'http://127.0.0.1:48799' -Out "$root/documents/SA4E-459/evidence/ug-transcripts.md"
$shots = "$env:TEMP/sa4e-shots"; New-Item -ItemType Directory $shots -Force | Out-Null
& node "$PSScriptRoot/capture-screens.mjs" 'http://127.0.0.1:48799' $shots
Remove-Item Env:ADMIN_PW
"instance pid=$($p.Id) dir=$d"
