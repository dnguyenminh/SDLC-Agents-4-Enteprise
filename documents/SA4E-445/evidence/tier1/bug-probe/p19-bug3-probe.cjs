// SM probe — r1: worker transcripts that died with exceed_context_size_error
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

const files = [...walk(SESS)];
console.log('jsonl total:', files.length);

let hits = 0;
for (const f of files) {
  const raw = fs.readFileSync(f, 'utf8');
  if (!raw.includes('exceed_context_size_error')) continue;
  hits++;
  const recs = raw.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const user0 = recs.find((r) => r.type === 'message' && r.message?.role === 'user');
  const scope = (user0?.message?.content || []).map((b) => b.text || '').join('').match(/YOUR NARROW SCOPE: "([^"]+)"/)?.[1] || '?';
  console.log('\n===== FILE', path.basename(f));
  console.log('  scope:', scope);
  console.log('  n messages:', recs.filter((r) => r.type === 'message').length);

  // find the error message + the last few assistant messages w/ usage
  const msgs = recs.filter((r) => r.type === 'message');
  msgs.forEach((r, i) => {
    const m = r.message || {};
    const txt = (m.content || []).map((b) => b.text || '').join('');
    const think = (m.content || []).map((b) => b.thinking || '').join('');
    if (/exceed_context_size_error/.test(txt)) {
      console.log(`  [${i}] role=${m.role} ERROR TEXT: ${txt.slice(0, 300).replace(/\s+/g, ' ')}`);
      console.log(`       stopReason=${m.stopReason} usage=${JSON.stringify(m.usage || {})}`);
    }
  });

  // last assistant with usage
  const withUsage = msgs.filter((r) => r.message?.usage);
  for (const r of withUsage.slice(-4)) {
    const u = r.message.usage;
    console.log(`  usage turn: in=${u.input} cacheRead=${u.cacheRead} out=${u.output} stop=${r.message.stopReason} ts=${r.timestamp}`);
  }

  // tool call names in the last 3 assistant msgs
  const assistants = msgs.filter((r) => r.message?.role === 'assistant');
  for (const r of assistants.slice(-3)) {
    const blocks = r.message.content || [];
    const names = blocks.filter((b) => b.type === 'toolCall' || b.name).map((b) => b.name || b.toolName).filter(Boolean);
    const thinkLen = blocks.map((b) => b.thinking || '').join('').length;
    const textLen = blocks.map((b) => b.text || '').join('').length;
    console.log(`  last assistant: tools=[${names.join(',')}] thinkLen=${thinkLen} textLen=${textLen} stop=${r.message.stopReason}`);
  }
}
console.log('\nfiles with exceed_context_size_error:', hits);
