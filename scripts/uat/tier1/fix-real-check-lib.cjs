// SA4E-445 — PHẦN 18 "FIX THẬT HAY CHƯA": helper phân tích symbol export + usage.
const fs = require('node:fs');
const path = require('node:path');

/** Duyệt đệ quy mọi file .ts (bỏ node_modules/dist/out). */
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'out') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

/** Nạp file .ts thành { rel, text }. */
function loadFiles(root) {
  return walk(root, []).map((f) => ({ rel: path.relative(root, f), text: fs.readFileSync(f, 'utf8') }));
}

/** File test không tính vào production. */
const isTestFile = (rel) => rel.includes('__tests__') || rel.endsWith('.test.ts') || rel.endsWith('.spec.ts');

/** symbol -> Map(defRel -> số lần khai báo). */
function buildDefs(prod) {
  const defs = new Map();
  const add = (name, rel) => {
    if (!defs.has(name)) defs.set(name, new Map());
    const m = defs.get(name);
    m.set(rel, (m.get(rel) ?? 0) + 1);
  };
  for (const f of prod) {
    let m; const re = /export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)/g;
    while ((m = re.exec(f.text)) !== null) add(m[1], f.rel);
    const re2 = /export\s+(?:const|let|class)\s+([A-Za-z0-9_$]+)/g;
    while ((m = re2.exec(f.text)) !== null) add(m[1], f.rel);
    const re3 = /export\s*\{([^}]*)\}/g;
    while ((m = re3.exec(f.text)) !== null) {
      for (const raw of m[1].split(',')) {
        const name = raw.trim().split(/\s+as\s+/).pop().trim();
        if (/^[A-Za-z0-9_$]+$/.test(name)) add(name, f.rel);
      }
    }
  }
  return defs;
}

/** Số lần symbol được GỌI trong production (identifier + `(`). */
function prodCalls(name, prod) {
  const re = new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\s*\\(', 'g');
  let n = 0;
  for (const f of prod) n += (f.text.match(re) || []).length;
  return n;
}

/** Số lần symbol được THAM CHIẾU trong production (mọi dạng). */
function prodRefs(name, prod) {
  const re = new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\b', 'g');
  let n = 0;
  for (const f of prod) n += (f.text.match(re) || []).length;
  return n;
}

/** Tập symbol mà 1 file test import (tên trước `as`). */
function importsOf(testText) {
  const out = new Set();
  let m; const re = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
  while ((m = re.exec(testText)) !== null) {
    for (const raw of m[1].split(',')) {
      const name = raw.trim().split(/\s+as\s+/)[0].trim();
      if (/^[A-Za-z0-9_$]+$/.test(name) && name !== 'type') out.add(name);
    }
  }
  return out;
}

module.exports = { walk, loadFiles, isTestFile, buildDefs, prodCalls, prodRefs, importsOf };
