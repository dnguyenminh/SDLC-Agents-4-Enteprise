// SM probe #11 — Bug 3: 3 chet tuc thoi do exceed_context_size_error.
// Doc transcript tat ca + peer-worker-debug.log, trich moi thong tin token/error.
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');
const LOG = path.join(REPO, '.code-intel', 'peer-worker-debug.log');

console.log('===== A. peer-worker-debug.log (77 KB) — cac dong key =====');
const log = fs.readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean);
console.log('total lines = ' + log.length);
const pick = log.filter((l) => /exceed_context_size|PI_CONTEXT_BUDGET|stop=|completed|DEAD|dead|tokens|error/i.test(l));
for (const l of pick.slice(-120)) console.log('  ' + l.slice(0, 400));

console.log('\n===== B. transcript tat ca: loi + usage =====');
for (const f of fs.readdirSync(SESS).filter((x) => x.endsWith('.jsonl')).sort()) {
  const recs = fs.readFileSync(path.join(SESS, f), 'utf8').split(/\r?\n/).filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const firstUser = recs.find((r) => r.type === 'message' && r.message?.role === 'user');
  const fu = firstUser ? (firstUser.message.content || []).map((b) => b.text || '').join('') : '';
  const isWorker = fu.includes('[DELEGATED TASK');
  console.log(`\n--- ${f} ${isWorker ? '(WORKER)' : '(coord/chat)'} firstUserLen=${fu.length}`);
  for (const r of recs) {
    if (r.type !== 'message' || r.message?.role !== 'assistant') continue;
    const m = r.message;
    const text = (m.content || []).map((b) => b.text || '').join('');
    const think = (m.content || []).map((b) => b.thinking || '').join('');
    const u = m.usage ? `in=${m.usage.input} out=${m.usage.output} cache=${m.usage.cacheRead} tot=${m.usage.totalTokens}` : '-';
    console.log(`   ${r.timestamp} stop=${m.stopReason} err="${(m.errorMessage || '').slice(0, 220)}" ${u} text=${text.length} think=${think.length}`);
  }
  // system message: sections/size
  const sys = recs.find((r) => r.type === 'message' && r.message?.role === 'system');
  if (sys) {
    const s = sys.message;
    console.log(`   SYSTEM: contentChars=${JSON.stringify(s.content).length} sections=${(s.sections || []).length} toolsAdded=${(s.toolsAdded || []).length}`);
  }
}
