// SM probe #10 — (A) coordinator prompt: bang trang thai worker (DEAD/attempt)
// (B) danh sach spec trong AUTO-DELEGATION plan  (C) peer-worker-debug.log
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');
const COORD = path.join(SESS, '2026-12-03T20-59-44-866Z_01a23db4-bd62-739d-8b38-a00f7d542a32.jsonl');

const recs = fs.readFileSync(COORD, 'utf8').split(/\r?\n/).filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

console.log('===== COORDINATOR TRANSCRIPT — noi dung user message (theo thu tu) =====');
recs.forEach((r, i) => {
  if (r.type !== 'message' || r.message?.role !== 'user') return;
  const text = (r.message.content || []).map((b) => b.text || '').join('');
  console.log(`\n---------- user msg #${i} (${r.timestamp}) len=${text.length} ----------`);
  console.log(text);
});

console.log('\n\n===== assistant messages: usage + stop =====');
recs.forEach((r, i) => {
  if (r.type !== 'message' || r.message?.role !== 'assistant') return;
  const m = r.message;
  const text = (m.content || []).map((b) => b.text || '').join('');
  const think = (m.content || []).map((b) => b.thinking || '').join('');
  console.log(`#${i} ${r.timestamp} stop=${m.stopReason} err=${m.errorMessage ?? '-'} usage=${JSON.stringify(m.usage)} textLen=${text.length} thinkLen=${think.length}`);
});
