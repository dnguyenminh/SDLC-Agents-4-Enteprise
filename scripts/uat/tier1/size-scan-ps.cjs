// SA4E-445 — Size gate cho PowerShell: heuristic brace-scanner
// (TypeScript AST không parse được .ps1).
// Quy ước đo GIỐNG hàm JS/TS: số dòng nằm GIỮA `{` và `}`.

/** Khai báo function/filter ở đầu dòng. */
const PS_FUNCTION_RE = /^\s*(?:function|filter)\s+([\w-]+)/;

/** Bỏ comment (`#`) + nội dung chuỗi ⇒ chỉ còn code để đếm ngoặc. */
function codeOnly(line) {
  let out = '';
  let quote = null;
  for (const ch of line) {
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '#') break;
    out += ch;
  }
  return out;
}

/** Dòng đầu tiên (>= start) chứa `{`. */
function findOpenLine(lines, start) {
  for (let i = start; i < lines.length; i++) {
    if (codeOnly(lines[i]).includes('{')) return i;
  }
  return -1;
}

/** Dòng chứa `}` khớp với ngoặc mở ở openLine (-1 nếu không khớp). */
function findCloseLine(lines, openLine) {
  let depth = 0;
  for (let i = openLine; i < lines.length; i++) {
    for (const ch of codeOnly(lines[i])) {
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) return i; }
    }
  }
  return -1;
}

/** Đo 1 file .ps1 → { lines, long[] }. */
function measurePs(file, text) {
  const lines = text.split(/\r?\n/);
  const long = [];
  for (let i = 0; i < lines.length; i++) {
    const m = PS_FUNCTION_RE.exec(lines[i]);
    if (!m) continue;
    const open = findOpenLine(lines, i);
    if (open < 0) continue;
    const close = findCloseLine(lines, open);
    if (close < 0) continue;
    const body = close - open - 1;
    if (body > 20) long.push(`${m[1]}@${i + 1} (${body} lines)`);
  }
  return { lines: lines.length, long };
}

module.exports = { measurePs };
