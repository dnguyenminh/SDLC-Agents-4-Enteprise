// SM probe #14 — (A) parentId cua 11 transcript (ai la cha)
// (B) worker 2 chet: prompt/system/tool nao bi day vao 20K tokens
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');

console.log('===== A. parentId / cwd / modelId cua tung transcript =====');
for (const f of fs.readdirSync(SESS).filter((x) => x.endsWith('.jsonl')).sort()) {
  const recs = fs.readFileSync(path.join(SESS, f), 'utf8').split(/\r?\n/).filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const m = recs.find((r) => r.type === 'message');
  const firstUser = recs.find((r) => r.type === 'message' && r.message?.role === 'user');
  const fu = firstUser ? (firstUser.message.content || []).map((b) => b.text || '').join('') : '';
  const isWorker = fu.includes('[DELEGATED TASK');
  console.log(`\n${f}`);
  console.log(`   parentId=${m?.parentId ?? '-'}  modelId=${m?.modelId ?? '-'}  provider=${m?.provider ?? '-'}`);
  console.log(`   kind=${isWorker ? 'WORKER' : 'coord/chat'}`);
}

console.log('\n===== B. Transcript worker chet 21-00-06-844: tat ca record, chi type/role/size =====');
const f2 = '2026-12-03T21-00-06-844Z_01a23db5-133c-739d-8b38-a0102230a962.jsonl';
const recs2 = fs.readFileSync(path.join(SESS, f2), 'utf8').split(/\r?\n/).filter(Boolean)
  .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
recs2.forEach((r, i) => {
  const size = JSON.stringify(r).length;
  const role = r.message?.role ?? r.type;
  console.log(`  #${i} type=${r.type} role=${role} size=${size} ts=${r.timestamp}`);
  if (r.message?.content) {
    for (const b of r.message.content) {
      const k = Object.keys(b).join(',');
      const sz = JSON.stringify(b).length;
      console.log(`       block[${k}] ${sz} B  ${sz > 400 ? JSON.stringify(b).slice(0, 400) + '…' : ''}`);
    }
  }
  if (r.toolsAdded) console.log(`       toolsAdded=${JSON.stringify(r.toolsAdded)}`);
  if (r.sections) console.log(`       sections=${JSON.stringify(r.sections).slice(0, 300)}`);
});
