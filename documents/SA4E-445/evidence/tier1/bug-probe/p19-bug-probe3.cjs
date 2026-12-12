// SM probe #12 — (A) full coordinator user msg #4 (plan + trang thai worker)
// (B) scope cua 2 worker chet (21-00-06-844 / 21-00-06-867)
// (C) peer-worker-debug.log cua 8 worker trong phien UAT
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');
const LOG = path.join(REPO, '.code-intel', 'peer-worker-debug.log');

function readJsonl(f) {
  return fs.readFileSync(path.join(SESS, f), 'utf8').split(/\r?\n/).filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function texts(recs, role) {
  return recs.filter((r) => r.type === 'message' && r.message?.role === role)
    .map((r) => (r.message.content || []).map((b) => b.text || '').join(''));
}

console.log('===== A. COORDINATOR USER MSG #4 — FULL TEXT (6966 chars) =====');
const coord = readJsonl('2026-12-03T20-59-44-866Z_01a23db4-bd62-739d-8b38-a00f7d542a32.jsonl');
const u4 = texts(coord, 'user')[0];
console.log(u4);
console.log('\n----- so dong DEAD / no result trong msg nay -----');
u4.split(/\r?\n/).forEach((l, i) => {
  if (/DEAD|no result|attempt|submit_finding|F-0\d|worker/i.test(l)) console.log(`L${i + 1}: ${l}`);
});

console.log('\n===== B. SCOPE CUA 2 WORKER CHET =====');
for (const f of ['2026-12-03T21-00-06-844Z_01a23db5-133c-739d-8b38-a0102230a962.jsonl',
                 '2026-12-03T21-00-06-867Z_01a23db5-1353-739d-8b38-a0102230a962.jsonl']) {
  if (!fs.existsSync(path.join(SESS, f))) { console.log(`MISSING ${f}`); continue; }
  const t = texts(readJsonl(f), 'user')[0] || '';
  console.log(`\n--- ${f} (len=${t.length}) ---`);
  console.log(t.slice(0, 900));
}

console.log('\n===== C. peer-worker-debug.log — cac dong 2026-12-03 20:5x-21:2x =====');
const log = fs.readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean);
for (const l of log) {
  if (/^2026-12-03T(20:5|21:[0-2])/.test(l)) console.log('  ' + l.slice(0, 320));
}

console.log('\n===== D. ExprOperators.ts co ton tai? =====');
const exprDir = path.join(REPO, 'backend', 'src', 'modules', 'pega', 'expression', 'pega-expr');
for (const f of fs.readdirSync(exprDir)) {
  const st = fs.statSync(path.join(exprDir, f));
  const lines = fs.readFileSync(path.join(exprDir, f), 'utf8').split(/\r?\n/).length;
  console.log(`  ${f}  ${st.size} B  ${lines} lines`);
}
