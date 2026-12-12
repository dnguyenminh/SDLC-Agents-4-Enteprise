// SM probe — r1: workers with input tokens near/over 16384 + any context error text
const fs = require('fs');
const path = require('path');

const REPO = 'C:/projects/kiro/SDLC-Agents-4-Enterprise';
const SESS = path.join(REPO, '.pi/sessions');

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith('.jsonl')) yield p;
  }
}

const rows = [];
for (const f of walk(SESS)) {
  const raw = fs.readFileSync(f, 'utf8');
  const recs = raw.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const msgs = recs.filter((r) => r.type === 'message');
  const user0 = msgs.find((r) => r.message?.role === 'user');
  const u0 = (user0?.message?.content || []).map((b) => b.text || '').join('');
  const isWorker = u0.includes('[DELEGATED TASK');
  const scope = u0.match(/YOUR NARROW SCOPE: "([^"]+)"/)?.[1] || (isWorker ? '(no scope line)' : '(coordinator)');
  let maxIn = 0, maxTotal = 0, stops = [];
  for (const r of msgs) {
    const u = r.message?.usage;
    if (u) {
      const tot = (u.input || 0) + (u.cacheRead || 0);
      maxIn = Math.max(maxIn, u.input || 0);
      maxTotal = Math.max(maxTotal, tot);
    }
    if (r.message?.stopReason) stops.push(r.message.stopReason);
  }
  const errText = raw.includes('exceed_context') || raw.includes('context_size') ? 'YES' : '';
  rows.push({ file: path.basename(f), isWorker, scope: scope.slice(0, 70), maxIn, maxTotal, stops: stops.join('|'), errText });
}

rows.sort((a, b) => b.maxTotal - a.maxTotal);
console.log('file | worker | scope | maxInput | maxInput+cacheRead | stops | ctxErr');
for (const r of rows) {
  console.log(`${r.file.slice(0, 34).padEnd(36)} ${String(r.isWorker).padEnd(6)} ${r.scope.padEnd(52)} ${String(r.maxIn).padStart(7)} ${String(r.maxTotal).padStart(9)}  ${r.stops.slice(0, 60).padEnd(60)} ${r.errText}`);
}

// grep any file mentioning context error
console.log('\n--- raw grep context error ---');
for (const f of walk(SESS)) {
  const raw = fs.readFileSync(f, 'utf8');
  const m = raw.match(/.{0,120}(exceed_context_size_error|context_size_error|400).{0,160}/g);
  if (m) { console.log(path.basename(f)); m.slice(0, 4).forEach((s) => console.log('   ', s.replace(/\s+/g, ' '))); }
}
