# SA4E-445 — Nguồn duy nhất cho version extension khi chạy gate.
#
# BUG (phát hiện ở canonical gate #26, 2026-12-07): gate tooling hardcode
# version "1.55.21". Sau khi bump version lên 1.55.25, bước "npm run package:prod"
# đóng gói VSIX 1.55.25 nhưng bước "kiro --install-extension" lại cài VSIX
# 1.55.21 (file cũ còn nằm trong extension/) ⇒ so SHA-256 so với artifact SAI
# ⇒ HASH=1 giả (không phải lỗi code).
#
# FIX (root cause): đọc version từ extension/package.json — nguồn sự thật duy
# nhất — thay vì hardcode. Vẫn cho phép override qua tham số -Version /
# env SA4E445_VERSION để chạy lại một version cũ có chủ đích.
function Resolve-ExtensionVersion([string]$RepoRoot) {
  $pkg = Join-Path $RepoRoot "extension\package.json"
  if (-not (Test-Path $pkg)) { throw "thiếu extension/package.json: $pkg" }
  $json = Get-Content $pkg -Raw | ConvertFrom-Json
  if (-not $json.version) { throw "extension/package.json thiếu field 'version': $pkg" }
  return [string]$json.version
}
