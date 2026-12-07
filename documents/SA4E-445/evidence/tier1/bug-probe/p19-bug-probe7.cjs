// SM probe #16 — phien UAT MOI: coordinator tab, usage tokens, DEAD lines, footer
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');

function readJsonl(f) { return fs.readFileSync(path.join(SESS, f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
function texts(recs, role) { return recs.filter((r) => r.type === 'message' && r.message?.role === role).map((r) => (r.message.content || []).map((b) => b.text || '').join('')); }

console.log('===== A. session dirs moi (co index rows) =====');
for (const d of fs.readdirSync(SESS, { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const p = path.join(SESS, d.name);
  const files = fs.readdirSync(p);
  const idx = files.find((f) => f === 'worker-findings-index.json');
  let n = '-';
  if (idx) { try { n = JSON.parse(fs.readFileSync(path.join(p, idx), 'utf8')).length; } catch { n = 'ERR'; } }
  console.log(`  ${d.name}  files=${files.length} indexRows=${n}  findings=${files.filter((f) => f === 'findings').length ? fs.readdirSync(path.join(p, 'findings')).length : 0}  ${fs.statSync(p).mtime.toISOString()}`);
}

console.log('\n===== B. usage tokens cua worker moi (dau tien) =====');
for (const f of fs.readdirSync(SESS).filter((x) => x.endsWith('.jsonl')).sort()) {
  const recs = readJsonl(f);
  const fu = texts(recs, 'user')[0] ?? '';
  const scope = fu.match(/YOUR NARROW SCOPE: "([^"]+)"/);
  const first = recs.find((r) => r.type === 'message' && r.message?.role === 'assistant');
  const u = first?.message?.usage;
  console.log(`  ${f.slice(0, 24)} scope=${scope ? scope[1] : '?'}  firstUsage=${u ? `in=${u.input} out=${u.output} cache=${u.cacheRead} tot=${u.totalTokens}` : '-'}`);
}

console.log('\n===== C. transcript coordinator moi (tim theo AUTO-DELEGATION) =====');
for (const f of fs.readdirSync(SESS).filter((x) => x.endsWith('.jsonl')).sort()) {
  const recs = readJsonl(f);
  const us = texts(recs, 'user');
  const coord = us.find((u) => u.includes('[AUTO-DELEGATION]'));
  if (!coord) continue;
  console.log(`\n--- ${f} ---`);
  for (const [i, u] of us.entries()) {
    if (!u.includes('[AUTO-DELEGATION]')) continue;
    console.log(`  user msg #${i} len=${u.length}`);
    u.split(/\r?\n/).filter((l) => /DEAD|no result|STILL RUNNING|GAP|NO FINDINGS|UNVERIFIED|VERIFIED|F-\d\d|worker\(s\)|→/.test(l)).slice(0, 45).forEach((l) => console.log('     ' + l.slice(0, 230)));
  }
  for (const r of recs) {
    if (r.type !== 'message' || r.message?.role !== 'assistant') continue;
    const m = r.message;
    const t = (m.content || []).map((b) => b.text || '').join('');
    const th = (m.content || []).map((b) => b.thinking || '').join('');
    console.log(`  ASSIST ${r.timestamp} stop=${m.stopReason} err="${(m.errorMessage || '').slice(0, 120)}" text=${t.length} think=${th.length}`);
    if (t.length) console.log('     TEXT>>> ' + t.slice(0, 700).replace(/\n/g, ' | '));
  }
}
