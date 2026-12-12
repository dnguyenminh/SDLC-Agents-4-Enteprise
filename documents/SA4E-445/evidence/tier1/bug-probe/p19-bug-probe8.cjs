// SM probe #18 — phien UAT MOI: tim coordinator tab, doc index/findings, DEAD lines, footer
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');

function readJsonl(f) { return fs.readFileSync(path.join(SESS, f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
function texts(recs, role) { return recs.filter((r) => r.type === 'message' && r.message?.role === role).map((r) => (r.message.content || []).map((b) => b.text || '').join('')); }

console.log('===== A. session dir co findings (coordinator) =====');
for (const d of fs.readdirSync(SESS, { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const p = path.join(SESS, d.name);
  const files = fs.readdirSync(p);
  const idx = files.find((f) => f === 'worker-findings-index.json');
  if (!idx) continue;
  console.log(`\n### ${d.name}`);
  let j;
  try { j = JSON.parse(fs.readFileSync(path.join(p, idx), 'utf8')); } catch (e) { console.log('  PARSE ERR ' + e.message); continue; }
  const rows = Array.isArray(j) ? j : (j.rows || j.entries || []);
  console.log(`  indexRows=${rows.length}`);
  rows.forEach((r, i) => console.log(`   [${i}] scope=${r.scope} role=${r.role} status=${r.status} declared=${r.declaredFindingsCount ?? r.declaredCount} workerTab=${String(r.workerTabId).slice(0, 8)} text="${String(r.text || r.snippet || '').slice(0, 90)}"`));
  const v = files.find((f) => f === 'verified-findings.json');
  if (v) {
    try { const vj = JSON.parse(fs.readFileSync(path.join(p, v), 'utf8')); const vr = Array.isArray(vj) ? vj : (vj.findings || vj.rows || []); console.log(`  verifiedFindings=${vr.length}`); } catch (e) { console.log('  verified PARSE ERR'); }
  }
  console.log(`  delivered-report.json present=${files.includes('delivered-report.json')}`);
  if (files.includes('delivered-report.json')) {
    const dr = JSON.parse(fs.readFileSync(path.join(p, 'delivered-report.json'), 'utf8'));
    console.log(`   deliveredAt=${dr.deliveredAt} source=${dr.source} reportLen=${String(dr.report || '').length}`);
    console.log('   report head: ' + String(dr.report || '').slice(0, 400).replace(/\n/g, ' | '));
  }
}

console.log('\n===== B. transcript coordinator moi =====');
for (const f of fs.readdirSync(SESS).filter((x) => x.endsWith('.jsonl')).sort()) {
  const recs = readJsonl(f);
  const us = texts(recs, 'user');
  const coord = us.find((u) => u.includes('[AUTO-DELEGATION]'));
  if (!coord) continue;
  console.log(`\n--- ${f} ---`);
  for (const [i, u] of us.entries()) {
    if (!u.includes('[AUTO-DELEGATION]')) continue;
    console.log(`  user msg #${i} len=${u.length}`);
    u.split(/\r?\n/).filter((l) => /DEAD|no result|STILL RUNNING|GAP|NO FINDINGS|UNVERIFIED|VERIFIED|F-\d\d|worker\(s\)|→/.test(l)).slice(0, 45).forEach((l) => console.log('     ' + l.slice(0, 240)));
  }
  for (const r of recs) {
    if (r.type !== 'message' || r.message?.role !== 'assistant') continue;
    const m = r.message;
    const t = (m.content || []).map((b) => b.text || '').join('');
    const th = (m.content || []).map((b) => b.thinking || '').join('');
    console.log(`  ASSIST ${r.timestamp} stop=${m.stopReason} err="${(m.errorMessage || '').slice(0, 140)}" text=${t.length} think=${th.length}`);
    if (t.length) console.log('     TEXT>>> ' + t.slice(0, 1200).replace(/\n/g, ' | '));
  }
}

console.log('\n===== C. transcript KHONG phai worker (chat/coordinator) — tat ca =====');
for (const f of fs.readdirSync(SESS).filter((x) => x.endsWith('.jsonl')).sort()) {
  const recs = readJsonl(f);
  const fu = texts(recs, 'user')[0] ?? '';
  if (fu.includes('[DELEGATED TASK')) continue;
  console.log(`\n--- ${f} firstUserLen=${fu.length}`);
  console.log('    head: ' + fu.slice(0, 300).replace(/\n/g, ' | '));
}
