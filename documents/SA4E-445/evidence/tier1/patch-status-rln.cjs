// SM tool — bổ sung RLN vào STATUS.json (SA4E-445) + ghi RUN-LOG #127 (bổ sung).
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2] || path.resolve(__dirname, '..');
const doc = path.join(root, 'documents', 'SA4E-445');
const statusPath = path.join(doc, 'STATUS.json');
const runLogPath = path.join(doc, 'RUN-LOG.md');

const j = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
const v = j.phases.uat_followup_part19_vong2_defect_fixes;
v.residual_known = (v.residual_known || []).map((x) =>
  String(x).startsWith('Bug 3')
    ? x + ' — DA GHI NHAN trong documents/SA4E-445/RLN.md (Muc 2: gioi han model 16K + 3 khuyen nghi cho nguoi dung).'
    : x);
v.release_notes = 'documents/SA4E-445/RLN.md (133 dong, UTF-8 khong BOM) — phat hanh Vong 2: tom tat 6 nhom thay doi · gioi han da biet Bug 3 (16K) · huong dan nang cap (Reload Window + Clear All Chat History) · bang chung verify.';
const out = JSON.stringify(j, null, 2).replace(/\r\n/g, '\n');
fs.writeFileSync(statusPath, out, 'utf8');
const b = fs.readFileSync(statusPath);
console.log('STATUS BOM=', b[0] + ',' + b[1] + ',' + b[2], 'bytes=', b.length);
console.log('residual[0]=', v.residual_known[0]);

// RUN-LOG #127 — bổ sung 1 dòng ghi nhận RLN (nối vào cuối hàng #127, không tạo hàng mới).
let log = fs.readFileSync(runLogPath, 'utf8');
const marker = '**DỪNG, chờ user reload + UAT r2**';
if (log.includes('| 127 |') && !log.includes('RLN.md (Release Notes)')) {
  const idx = log.indexOf(marker);
  if (idx !== -1) {
    const insertAt = idx + marker.length;
    log = log.slice(0, insertAt)
      + ' — **BỔ SUNG (sau khi RLN xong):** `documents/SA4E-445/RLN.md` đã tạo (133 dòng, UTF-8 không BOM) theo Pivot 3.2 mục 3 ⇒ **Bug 3 (giới hạn model 16K) đã được ghi nhận chính thức trong Release Notes** (Mục 2: hiện tượng · root cause = giới hạn cứng của model · 3 lớp phòng thủ đã có · quyết định DỪNG vá code · 3 khuyến nghị cho người dùng) + Mục 4 hướng dẫn nâng cấp (Reload Window → Clear All Chat History → chạy lại benchmark) + Mục 5 bằng chứng verify; SM đối chiếu lại: VSIX 9.857.556 byte ✅ · bundle 22.095.904 byte ✅ · không BOM ✅ · `STATUS.json` đã trỏ tới RLN'
      + log.slice(insertAt);
    fs.writeFileSync(runLogPath, log, 'utf8');
    console.log('RUN-LOG #127 đã bổ sung mục RLN.');
  } else {
    console.log('WARN: không tìm thấy marker trong RUN-LOG #127 — KHÔNG ghi.');
  }
} else {
  console.log('RUN-LOG #127: đã có mục RLN hoặc chưa có hàng #127 — không đổi.');
}
