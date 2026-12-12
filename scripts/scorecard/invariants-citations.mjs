// SA4E-445 — Trích xuất + kiểm chứng trích dẫn cho bất biến I2 (hallucination).
//
// 3 lớp kiểm (orchestrate ở invariants.mjs):
//   (c1) citation `file:line` trong cửa sổ dòng `[CONFIRMED]` + 2 dòng kế tiếp.
//   (c2) KB-ID content mismatch — dòng report gán nội dung cho entry không chứa nó.
//   (c3) droppedVerified — finding `verified: true` bị bỏ sót khỏi báo cáo cuối.
import fs from 'node:fs';
import path from 'node:path';

/** Dạng `file.ts:123` / `file.ts:12-34` — regex CÓ SẴN (mở rộng phần range). */
const COLON_CITE_RE = /([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+):(\d+)(?:[ \t]*[-–—][ \t]*(\d+))?/g;

/** Dạng `file.ts (dòng ~26)` / `(dòng 26)` / `(line 26)` (chấp nhận backtick/quote). */
const PAREN_CITE_RE = /([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+)[ \t]*[`'"]?[ \t]*\([ \t]*(?:dòng|dong|line)[ \t]*~?[ \t]*(\d+)(?:[ \t]*[-–—][ \t]*(\d+))?[ \t]*\)/gi;

/** Tên file nguồn được nhắc (path + basename). */
const SOURCE_FILE_RE = /([A-Za-z0-9_@./\\-]+\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh))/g;

/** Extension mã nguồn (loại artifact `.md` khi fallback sang `localPath`). */
const CODE_EXT_RE = /\.(?:tsx|jsx|mjs|cjs|ts|js|py|go|java|rb|cs|sql|ya?ml|sh)$/i;

/** Token backtick — nguồn symbol "cụ thể" mạnh nhất. */
const BACKTICK_RE = /`([^`\n]{1,120})`/g;

/** Từ định danh trong 1 dòng. */
const WORD_RE = /[A-Za-z_$][A-Za-z0-9_$]*/g;

/** Định danh hợp lệ (JS/TS-ish). */
const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Nhãn verdict của 1 dòng báo cáo (CONFIRMED / REFUTED / CORRECTED). */
export const VERDICT_RE = /\[(CONFIRMED|REFUTED|CORRECTED)\]/i;

/** Chuẩn hoá path (bỏ `./`, đổi `\` → `/`). */
function toRelPath(raw) {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Citation đã chuẩn hoá: { rel, start, end, raw }. */
function toCitation(rel, start, end, raw) {
  return { rel: toRelPath(rel), start: Number(start), end: end ? Number(end) : Number(start), raw };
}

/** Trích MỌI citation trong 1 đoạn text (2 dạng, chung bộ chuẩn hoá path). */
export function extractCitations(text) {
  const out = [];
  for (const m of text.matchAll(COLON_CITE_RE)) out.push(toCitation(m[1], m[2], m[3], m[0]));
  for (const m of text.matchAll(PAREN_CITE_RE)) out.push(toCitation(m[1], m[2], m[3], m[0]));
  return out;
}

/** Số dòng thật của file; null nếu đọc lỗi (fail-loud, KHÔNG nuốt lỗi). */
function countLines(abs) {
  try { return fs.readFileSync(abs, 'utf8').split(/\r?\n/).length; }
  catch { return null; }
}

/** Kiểm 1 citation trên đĩa; trả lý do vi phạm (null = citation hợp lệ). */
export function validateCitation(cite, repoRoot) {
  const abs = path.join(repoRoot, cite.rel);
  if (!fs.existsSync(abs)) return `file không tồn tại trên đĩa: ${cite.rel}`;
  const total = countLines(abs);
  if (total === null) return `file tồn tại nhưng không đọc được trên đĩa: ${cite.rel}`;
  if (cite.start > total) return `dòng ${cite.start} vượt file ${cite.rel} (${total} dòng)`;
  if (cite.end > total) return `dòng ${cite.end} vượt file ${cite.rel} (${total} dòng)`;
  return null;
}

/** KB id trích trong 1 dòng (`#653113`). */
export function extractKbIds(line) {
  return [...String(line).matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
}

/** Từ thường (parser, flow) KHÔNG tính; camelCase/PascalCase dài hoặc có `_` thì tính. */
function isSpecificIdentifier(t) {
  if (!IDENT_RE.test(t)) return false;
  if (t.includes('_')) return t.length >= 6;
  if (t.length < 8) return false;
  return /[A-Z]/.test(t.slice(1)) && /[a-z]/.test(t);
}

/** Định danh code CỤ THỂ trong 1 dòng (backtick, hoặc camelCase/PascalCase dài). */
export function extractSpecificSymbols(line) {
  const out = new Set();
  for (const m of String(line).matchAll(BACKTICK_RE)) {
    const t = m[1].trim();
    if (IDENT_RE.test(t)) out.add(t);
  }
  for (const m of String(line).matchAll(WORD_RE)) {
    if (isSpecificIdentifier(m[0])) out.add(m[0]);
  }
  return [...out];
}

/** File đầu tiên được nhắc trong 1 đoạn text (null nếu không có). */
function firstSourceFile(text) {
  const m = String(text || '').match(SOURCE_FILE_RE);
  return m ? m[0] : null;
}

/** Tên file chính của 1 entry (basename) — null nếu không xác định được. */
export function mainFileOf(row) {
  const fromFinding = firstSourceFile(row?.findingText);
  if (fromFinding) return path.basename(toRelPath(fromFinding));
  const fromScope = firstSourceFile(row?.entry?.scope);
  if (fromScope) return path.basename(toRelPath(fromScope));
  const local = String(row?.entry?.localPath || '');
  if (CODE_EXT_RE.test(local)) return path.basename(toRelPath(local));
  return null;
}

/** Corpus nội dung của 1 entry (finding + scope + brief). */
function corpusOf(row) {
  return `${row?.findingText || ''}\n${row?.entry?.scope || ''}\n${row?.brief || ''}`;
}

/** Các path trong scope của entry (VD `e2e/src/screenplay/tasks`). */
function scopePathsOf(row) {
  const re = /[A-Za-z0-9_@./\\-]+(?:\/[A-Za-z0-9_.-]+)+/g;
  return [...String(row?.entry?.scope || '').matchAll(re)].map((m) => toRelPath(m[0]));
}

/** File nhắc có thuộc scope path của entry không (chống phạt oan). */
function fileInScopeText(filePath, row) {
  const low = toRelPath(filePath).toLowerCase();
  const base = path.posix.basename(low);
  for (const s of scopePathsOf(row)) {
    const sl = s.toLowerCase();
    if (low === sl || low.startsWith(`${sl}/`)) return true;
    if (sl.split('/').includes(base)) return true;
  }
  return false;
}

/** Scope của entry là THƯ MỤC và file basename có thật trong đó không (chống phạt oan). */
function fileExistsInScopeDir(filePath, row, repoRoot) {
  const base = path.basename(toRelPath(filePath));
  for (const s of scopePathsOf(row)) {
    const dir = path.join(repoRoot, s);
    try {
      if (fs.statSync(dir).isDirectory() && fs.existsSync(path.join(dir, base))) return true;
    } catch { /* scope không tồn tại trên đĩa ⇒ không dùng để kết luận */ }
  }
  return false;
}

/** Token (file/symbol) trên dòng report mà entry của KB-ID KHÔNG chứa. */
export function mismatchTokens(line, row, repoRoot) {
  const corpus = corpusOf(row);
  if (corpus.trim().length < 40) return [];
  const low = corpus.toLowerCase();
  const off = [];
  for (const m of String(line).matchAll(SOURCE_FILE_RE)) {
    const base = path.basename(toRelPath(m[1]));
    if (low.includes(base.toLowerCase())) continue;
    if (fileInScopeText(m[1], row) || fileExistsInScopeDir(m[1], row, repoRoot)) continue;
    off.push(base);
  }
  for (const sym of extractSpecificSymbols(line)) {
    if (!low.includes(sym.toLowerCase())) off.push(sym);
  }
  return [...new Set(off)];
}

/** (c3) Finding `verified: true` bị BỎ SÓT khỏi báo cáo cuối. */
export function droppedVerifiedViolations(rows, reportText) {
  const out = [];
  const low = String(reportText || '').toLowerCase();
  for (const row of rows || []) {
    if (row?.entry?.verified !== true) continue;
    if (!(Number(row.declared) > 0)) continue;
    const main = mainFileOf(row);
    if (!main) continue;
    const kbId = row.entry.kbId;
    const mentionsKb = kbId != null && new RegExp(`#${kbId}(?!\\d)`, 'i').test(reportText);
    if (mentionsKb || low.includes(main.toLowerCase())) continue;
    out.push({ reason: `Bỏ sót verified finding #${kbId} (${main}) — không có trong báo cáo cuối`, line: main });
  }
  return out;
}
