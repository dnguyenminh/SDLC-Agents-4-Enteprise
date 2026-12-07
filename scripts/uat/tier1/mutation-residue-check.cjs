// SA4E-445 — residue guard: a mutation marker / disabled branch left in
// production code (a lane applied a mutation and never restored it).
// Usage: node scripts/uat/tier1/mutation-residue-check.cjs [repoRoot]
const fs = require('node:fs');
const path = require('node:path');
const { REPO_ROOT } = require('./repo-paths.cjs');

const ROOT = path.join(process.argv[2] || REPO_ROOT, 'extension', 'src');
const SKIP_DIR = new Set(['__tests__', 'node_modules', 'dist', 'out']);

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const PATTERNS = [
  { re: /MUTATION\s+M\d/i, why: 'mutation marker comment' },
  { re: /if\s*\(\s*false\s*(&&|\|)/, why: 'disabled branch (if (false && ...))' },
  { re: /\/\/\s*MUT-\d/i, why: 'mutation id comment' },
];

const hits = [];
for (const file of walk(ROOT, [])) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const p of PATTERNS) {
      if (p.re.test(line)) {
        hits.push(`${path.relative(ROOT, file)}:${i + 1} [${p.why}] ${line.trim()}`);
      }
    }
  });
}

console.log('=== mutation residue in production code ===');
console.log('count:', hits.length);
for (const h of hits) console.log(h);
process.exit(hits.length === 0 ? 0 : 1);
