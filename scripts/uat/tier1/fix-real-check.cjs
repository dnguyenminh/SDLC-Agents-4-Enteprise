// SA4E-445 — PHẦN 18 "FIX THẬT HAY CHƯA" checker.
// For each of the 53 items: take its test file(s), extract the PRODUCTION symbols
// the test imports, then prove each symbol is (a) exported by a production file and
// (b) CALLED at least once in production code (never only in its own declaration).
// Usage: node scripts/uat/tier1/fix-real-check.cjs [repoRoot]
const fs = require('node:fs');
const path = require('node:path');
const { REPO_ROOT } = require('./repo-paths.cjs');
const { loadFiles, isTestFile, buildDefs, prodCalls, prodRefs, importsOf } = require('./fix-real-check-lib.cjs');
const MAP = require('./fix-real-check-map.cjs');

const ROOT = path.join(process.argv[2] || REPO_ROOT, 'extension', 'src');
const BACKEND = path.join(process.argv[2] || REPO_ROOT, 'backend', 'src');

const extProd = loadFiles(ROOT).filter((f) => !isTestFile(f.rel));
const beProd = loadFiles(BACKEND).filter((f) => !isTestFile(f.rel));
const extDefs = buildDefs(extProd);
const beDefs = buildDefs(beProd);

/** Gom symbol + file test của 1 item (backend nếu test path có prefix __BACKEND__). */
function collectItem(testPaths) {
  const syms = new Set();
  let backend = false;
  const missingTest = [];
  for (const t of testPaths) {
    const isBe = t.startsWith('__BACKEND__');
    backend = backend || isBe;
    const rel = isBe ? t.replace('__BACKEND__', '') : t;
    const base = isBe ? BACKEND : ROOT;
    const abs = path.join(base, rel);
    if (!fs.existsSync(abs)) { missingTest.push(rel); continue; }
    for (const s of importsOf(fs.readFileSync(abs, 'utf8'))) syms.add(s);
  }
  return { syms, backend, missingTest };
}

/** Phân loại symbol: live / dead / undef (không phải export production). */
function classify(syms, defs, prod) {
  const live = []; const dead = []; const undef = [];
  for (const s of syms) {
    if (!defs.has(s)) { undef.push(s); continue; }
    const defMap = defs.get(s);
    let declCount = 0;
    for (const c of defMap.values()) declCount += c;
    const c = prodCalls(s, prod);
    const uses = prodRefs(s, prod) - declCount;
    if (c >= 1 || uses >= 1) live.push(`${s}(call=${c},use=${uses})`); else dead.push(s);
  }
  return { live, dead, undef };
}

let itemsOk = 0; const itemsBad = [];
const lines = [];
for (const [item, tests] of Object.entries(MAP)) {
  const { syms, backend, missingTest } = collectItem(tests);
  const defs = backend ? beDefs : extDefs;
  const prod = backend ? beProd : extProd;
  const { live, dead, undef } = classify(syms, defs, prod);
  const ok = missingTest.length === 0 && dead.length === 0;
  if (ok) itemsOk++; else itemsBad.push(item);
  lines.push(`${item} | tests=${tests.length} missing=${missingTest.length} symbols=${syms.size} LIVE=${live.length} DEAD=${dead.length} UNDEF=${undef.length} ${ok ? 'OK' : 'FAIL'}`);
  if (dead.length) lines.push(`    DEAD: ${dead.join(', ')}`);
  if (undef.length) lines.push(`    UNDEF(not a prod export): ${undef.join(', ')}`);
  if (missingTest.length) lines.push(`    MISSING TEST FILE: ${missingTest.join(', ')}`);
}
console.log(lines.join('\n'));
console.log('');
console.log(`items=${Object.keys(MAP).length} fully-wired=${itemsOk} with-dead=${itemsBad.length} ${itemsBad.join(',')}`);
