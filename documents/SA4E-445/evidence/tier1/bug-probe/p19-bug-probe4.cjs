// SM probe #13 — (A) scope day du cua 2 worker chet
// (B) ExprOperators.ts / WaitForText.ts co ton tai?
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi', 'sessions');

function readJsonl(f) {
  return fs.readFileSync(path.join(SESS, f), 'utf8').split(/\r?\n/).filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function firstUser(f) {
  const recs = readJsonl(f);
  const r = recs.find((x) => x.type === 'message' && x.message?.role === 'user');
  return r ? (r.message.content || []).map((b) => b.text || '').join('') : '';
}

console.log('===== A. SCOPE 2 WORKER CHET =====');
const dead = fs.readdirSync(SESS).filter((f) => f.startsWith('2026-12-03T21-00-06-'));
for (const f of dead) {
  const t = firstUser(f);
  console.log(`\n--- ${f} (len=${t.length}) ---`);
  // in phan "--- begin task ---" tro di, cat ngan
  const idx = t.indexOf('--- begin task ---');
  console.log(t.slice(idx, idx + 1200));
}

function walk(dir, depth, out) {
  if (depth < 0) return;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { out.push('  '.repeat(depth) + e.name + '/'); walk(p, depth - 1, out); }
    else {
      let lines = 0;
      try { lines = fs.readFileSync(p, 'utf8').split(/\r?\n/).length; } catch { lines = -1; }
      out.push('  '.repeat(depth) + `${e.name}  (${lines} lines)`);
    }
  }
}

console.log('\n===== B. backend/src/modules/pega/expression (recursive) =====');
const a = []; walk(path.join(REPO, 'backend', 'src', 'modules', 'pega', 'expression'), 2, a);
a.forEach((l) => console.log('  ' + l));

console.log('\n===== C. e2e/src/screenplay/interactions (recursive) =====');
const b = []; walk(path.join(REPO, 'e2e', 'src', 'screenplay', 'interactions'), 2, b);
b.forEach((l) => console.log('  ' + l));

console.log('\n===== D. e2e/src/screenplay/tasks (recursive) =====');
const c = []; walk(path.join(REPO, 'e2e', 'src', 'screenplay', 'tasks'), 2, c);
c.forEach((l) => console.log('  ' + l));
