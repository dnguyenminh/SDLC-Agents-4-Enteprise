// SA4E-445 — Shared: quét marker trong bundle đã build (node fs.includes()).
// TUYỆT ĐỐI KHÔNG dùng Select-String trên bundle 1 dòng 22 MB (false negatives).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Quét 1 bundle: đếm marker tìm thấy / tổng. */
function scanBundleMarkers(file, label, markers) {
  if (!fs.existsSync(file)) {
    console.log(`${label}: MISSING bundle ${file}`);
    return { found: 0, total: markers.length };
  }
  const text = fs.readFileSync(file, 'utf8');
  let found = 0;
  for (const m of markers) {
    const ok = text.includes(m);
    if (ok) found++;
    console.log(`${ok ? 'FOUND   ' : 'MISSING '} ${JSON.stringify(m)}`);
  }
  console.log(`${label}: ${found}/${markers.length} markers found | bytes=${fs.statSync(file).size}`);
  return { found, total: markers.length };
}

/** Đường dẫn bundle của extension ĐÃ CÀI trong Kiro. */
function installedBundlePath(version) {
  const home = process.env.USERPROFILE || os.homedir();
  return path.join(home, '.kiro', 'extensions',
    `dnguyenminh.sdlc-agents-4-enterprise-${version}`, 'out', 'extension.js');
}

/** Đường dẫn bundle trong repo (đã build). */
function repoBundlePath(root) {
  return path.join(root, 'extension', 'out', 'extension.js');
}

module.exports = { scanBundleMarkers, installedBundlePath, repoBundlePath };
