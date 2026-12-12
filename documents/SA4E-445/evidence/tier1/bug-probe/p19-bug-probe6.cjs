// SM probe #15 — phien MOI dang chay: coordinator/worker, co bug DEAD 8/8 khong?
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');

function readJsonl(f) { return fs.readFileSync(path.join(SESS, f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
function texts(recs, role) { return recs.filter((r) => r.type === 'message' && r.message?.role === role).map((r) => (r.message.content || []).map((b) => b.text || '').join('')); }

for (const f of fs.readdirSync(SESS).filter((x) => x.endsWith('.jsonl')).sort()) {
  const recs = readJsonl(f);
  const fu = texts(recs, 'user')[0] ?? '';
  const isWorker = fu.includes('[DELEGATED TASK');
  console.log(`\n=========== ${f} ${isWorker ? '(WORKER)' : '(coord/chat)'} firstUserLen=${fu.length}`);
  const scope = fu.match(/YOUR NARROW SCOPE: "([^"]+)"/);
  if (scope) console.log(`   scope=${scope[1]}`);
  for (const r of recs) {
    if (r.type !== 'message' || r.message?.role !== 'assistant') continue;
    const m = r.message;
    const t = (m.content || []).map((b) => b.text || '').join('');
    const th = (m.content || []).map((b) => b.thinking || '').join('');
    console.log(`   ${r.timestamp} stop=${m.stopReason} err="${(m.errorMessage || '').slice(0, 150)}" text=${t.length} think=${th.length}`);
  }
  // coordinator: dump user msg voi AUTO-DELEGATION + DEAD lines
  if (!isWorker) {
    for (const [i, u] of texts(recs, 'user').entries()) {
      if (!u.includes('[AUTO-DELEGATION]')) continue;
      console.log(`   --- user msg #${i} (len=${u.length}) ---`);
      u.split(/\r?\n/).filter((l) => /DEAD|no result|STILL RUNNING|GAP|NO FINDINGS|UNVERIFIED|VERIFIED|F-\d\d|worker\(s\)|→/.test(l)).slice(0, 40).forEach((l) => console.log('      ' + l.slice(0, 220)));
    }
  }
}
