// SA4E-445 — dead EXPORT scan over PHẦN-18 touched files (functions + consts + classes + re-exports).
// A symbol is DEAD if it is declared but never referenced outside its own declaration.
// Usage: node scripts/uat/tier1/dead-export-scan.cjs [listFile] [repoRoot]
// Mặc định listFile = fixtures/touched-part18-live.txt (trong workspace, KHÔNG ở temp).
const fs = require('node:fs');
const path = require('node:path');
const { REPO_ROOT, TOUCHED_LIST } = require('./repo-paths.cjs');

const ROOT = path.join(process.argv[3] || REPO_ROOT, 'extension', 'src');
const BACKEND = path.join(process.argv[3] || REPO_ROOT, 'backend', 'src');
const LIST = path.resolve(process.argv[2] || TOUCHED_LIST);

const touched = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'out') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const all = [...walk(ROOT, []), ...walk(BACKEND, [])].map((f) => ({
  abs: f,
  rel: f.startsWith(BACKEND) ? 'BE:' + path.relative(BACKEND, f) : path.relative(ROOT, f),
  text: fs.readFileSync(f, 'utf8'),
}));
const isTest = (rel) => rel.includes('__tests__') || rel.endsWith('.test.ts') || rel.endsWith('.spec.ts');
const prod = all.filter((f) => !isTest(f.rel));

// symbol -> { defRel, declCount }
const defs = new Map();
function add(name, rel) {
  if (!defs.has(name)) defs.set(name, { defRel: rel, declCount: 0 });
  defs.get(name).declCount += 1;
}
for (const f of prod) {
  let m;
  const reFn = /export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)/g;
  while ((m = reFn.exec(f.text)) !== null) add(m[1], f.rel);
  const reConst = /export\s+(?:const|let|class)\s+([A-Za-z0-9_$]+)/g;
  while ((m = reConst.exec(f.text)) !== null) add(m[1], f.rel);
  const reRe = /export\s*\{([^}]*)\}/g;
  while ((m = reRe.exec(f.text)) !== null) {
    for (const raw of m[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/).pop().trim();
      if (/^[A-Za-z0-9_$]+$/.test(name)) add(name, f.rel);
    }
  }
}

// per-file reference counts (all prod files)
const refs = new Map();
for (const f of prod) {
  for (const [name] of defs) {
    if (!refs.has(name)) refs.set(name, new Map());
    const re = new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\b', 'g');
    const n = (f.text.match(re) || []).length;
    if (n > 0) refs.get(name).set(f.rel, n);
  }
}

const dead = [];
for (const [name, info] of defs) {
  const fileMap = refs.get(name);
  let total = 0;
  for (const n of fileMap.values()) total += n;
  const uses = total - info.declCount;
  if (uses <= 0) {
    // only report when the DEFINING file is one of the PHẦN-18 touched files
    if (touched.some((t) => t.endsWith(info.defRel) || info.defRel.endsWith(t) || info.defRel === t)) {
      dead.push(`${info.defRel} :: ${name}`);
    }
  }
}
console.log('=== PHAND-18 touched files: exported symbol with ZERO production use ===');
console.log('count: ' + dead.length);
for (const d of dead) console.log(d);
