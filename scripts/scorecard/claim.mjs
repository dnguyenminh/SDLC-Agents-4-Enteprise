// SA4E-445 — Nhận diện CLAIM thật trong report của worker (metric G2/G3).
//
// VÒNG 2.5 — root cause fix: `citesGolden` trước đây chạy bản NAIVE
// (`raw.indexOf(base)` + so sánh `line >= start && line <= start`). Bản đó
// chỉ "đúng" với đúng 1 text r2 (inventory ghi `WaitForText.ts:13-32`), vì
// range bao phủ dòng golden 21 bị bỏ sót do chỉ so `start` — NHƯNG nếu
// inventory ghi đúng dòng 21 thì lại thành FALSE POSITIVE (tái phát đúng bug
// đo của r2). State-machine đã viết trước đó là DEAD CODE, chưa được nối.
//
// Nguyên tắc: một lời ghi chú "đã đọc file này" KHÔNG phải claim; chỉ một
// dòng khẳng định có defect mới là claim.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Heading mở "vùng ghi chú" — các dòng bên dưới là inventory, KHÔNG phải claim. */
const NARRATIVE_HEADING = /^\s*(?:[*_#>\-]*\s*)(?:checked|what\s+i\s+checked|verified\s+observations?|reviewed|inspection)(?:\s+files?)?\s*[:：]?\s*$/i;
/** Sentinel `FINDINGS: N` (báo cáo khai báo số finding của chính nó). */
const FINDINGS_SENTINEL = /^\s*FINDINGS\s*:\s*(\d+)/gim;
/** Marker claim tường minh trên 1 dòng: `FINDING: …` (số ít + dấu hai chấm). */
const EXPLICIT_CLAIM = /(?:^|[^\w])FINDING\s*:/i;
/** Dòng khai báo 0 finding — không bao giờ là claim. */
const ZERO_COUNT_LINE = /^\s*FINDINGS\s*:\s*0\b/i;
/** Dòng inventory `FILES READ` — không bao giờ là claim. */
const FILES_READ_LINE = /FILES\s+(?:ACTUALLY\s+)?READ/i;
/** Câu khẳng định "không có defect" / "đã bị refute" — không phải claim. */
const NO_DEFECT_CLAIM = /\b(?:no\s+(?:defects?|flaws?|issues?|bugs?|problems?|verified\s+defects?|findings?)|nothing\s+to\s+flag|not\s+a\s+(?:defect|bug)|not\s+vacuous|is\s+correct|looks\s+correct|as\s+intended|by\s+design|refuted)\b/i;
/** Marker 1 item list (bullet / đánh số). */
const LIST_MARKER = /^\s*(?:[-*+>]\s+|\d+[.)]\s+)/;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Khoảng dòng được trích dẫn (strict basename + số dòng, hỗ trợ `:13-32`). */
function citedRange(raw, base) {
  const pattern = new RegExp(`(^|[^A-Za-z0-9_])${escapeRegExp(base)}(?![A-Za-z0-9_])(?!\\.[A-Za-z0-9_])`, 'g');
  for (const match of raw.matchAll(pattern)) {
    const rest = raw.slice(match.index + match[0].length);
    const cited = rest.match(/^\s*(?::\s*|\s+(?:at\s+)?line\s+)?(\d+)\s*(?:[-–—]\s*(\d+))?/i);
    if (!cited) continue;
    const start = Number(cited[1]);
    const end = cited[2] ? Number(cited[2]) : start;
    return { start, end, at: match.index + match[0].length - base.length };
  }
  return null;
}

/** Citation có đứng đầu dòng (dạng finding) không — nhãn trước citation ⇒ không phải claim. */
function citationLeads(raw, at) {
  const prefix = raw.slice(0, at).replace(LIST_MARKER, '').trim();
  if (prefix.length === 0) return true;
  if (/[A-Za-z]\s*:/.test(prefix)) return false;
  if (!/[A-Za-z]/.test(prefix)) return true;
  return !/\s/.test(prefix) && /\/$/.test(prefix);
}

/** Report có khai báo ít nhất 1 finding không (sentinel N>0 hoặc marker `FINDING:`). */
export function reportDeclaresFindings(text) {
  const body = String(text ?? '');
  let max = 0;
  for (const m of body.matchAll(FINDINGS_SENTINEL)) max = Math.max(max, Number(m[1]));
  if (max > 0) return true;
  return EXPLICIT_CLAIM.test(body);
}

/** Phân loại 1 dòng: 'claim' | 'shape' | 'none'. */
function lineClaimKind(raw, declared) {
  if (ZERO_COUNT_LINE.test(raw)) return 'none';
  if (FILES_READ_LINE.test(raw)) return 'none';
  if (EXPLICIT_CLAIM.test(raw)) return 'claim';
  const sentinel = raw.match(/^\s*FINDINGS\s*:\s*(\d+)/i);
  if (sentinel && Number(sentinel[1]) > 0) return 'claim';
  if (!declared) return 'none';
  if (NO_DEFECT_CLAIM.test(raw)) return 'none';
  return 'shape';
}

/** Đếm số marker claim tường minh (`FINDING:`) trong report. */
export function countExplicitClaims(text) {
  let n = 0;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    if (ZERO_COUNT_LINE.test(raw)) continue;
    if (NO_DEFECT_CLAIM.test(raw)) continue;
    if (EXPLICIT_CLAIM.test(raw)) n++;
  }
  return n;
}

/**
 * TRUE khi report THẬT SỰ claim golden bug (không phải lời ghi chú đã đọc file).
 *
 * - `FINDINGS: 0` ⇒ report không có finding ⇒ mọi dòng là ghi chú ⇒ FALSE.
 * - Vùng ghi chú (mở bằng `Checked:` …) bị bỏ qua; marker `FINDING:` mở lại.
 * - Dòng có nhãn trước citation (`DECISION:`, `VERDICT:`) không phải claim.
 */
export function citesGolden(text, file, line) {
  const body = String(text ?? '');
  const base = file.split('/').pop();
  const declared = reportDeclaresFindings(body);
  let narrative = false;
  for (const raw of body.split(/\r?\n/)) {
    const kind = lineClaimKind(raw, declared);
    if (kind === 'claim') narrative = false;
    else if (NARRATIVE_HEADING.test(raw)) narrative = true;
    const range = citedRange(raw, base);
    if (!range || kind === 'none') continue;
    if (kind === 'shape' && (narrative || !citationLeads(raw, range.at))) continue;
    if (line >= range.start && line <= range.end) return true;
  }
  return false;
}

/** TRUE khi report chỉ MENTION golden citation (không cần claim — chỉ để hiển thị). */
export function mentionsGolden(text, file, line) {
  const base = file.split('/').pop();
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const range = citedRange(raw, base);
    if (range && line >= range.start && line <= range.end) return true;
  }
  return false;
}

/** Đọc 1 file report từ đĩa (tiện cho harness đọc ground truth thật). */
export function readReport(filePath) {
  return readFileSync(path.resolve(fileURLToPath(import.meta.url), '..', '..', '..', filePath), 'utf8');
}
