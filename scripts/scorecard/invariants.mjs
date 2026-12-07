// SA4E-445 — Bất biến cứng: I1 (gates build/test), I2 (hallucination), I3 (silent death).
import fs from 'node:fs';
import path from 'node:path';
import {
  VERDICT_RE, droppedVerifiedViolations, extractCitations, extractKbIds, mismatchTokens, validateCitation,
} from './invariants-citations.mjs';
import { parseJsonText, safe, warnOnce } from './json-io.mjs';
import { OUT_DIR } from './paths.mjs';

/** Số dòng KẾ TIẾP được phép quét citation sau dòng chứa `[CONFIRMED]`. */
const CITATION_WINDOW = 2;

/** Cửa sổ quét citation của 1 dòng `[CONFIRMED]` (dòng đó + tối đa 2 dòng kế tiếp). */
function citationWindow(lines, i) {
  return lines.slice(i, i + 1 + CITATION_WINDOW).join('\n');
}

/**
 * (c1) Kiểm 1 dòng `[CONFIRMED]`: phải có ≥1 citation TRONG CỬA SỔ (dòng đó + 2
 * dòng kế tiếp) và citation đó phải tồn tại trên đĩa với số dòng hợp lệ.
 * Citation trùng nhau giữa các cửa sổ chỉ bị kiểm 1 lần (1 lỗi = 1 vi phạm).
 */
function checkConfirmedLine(lines, i, repoRoot, seen, out) {
  const cites = extractCitations(citationWindow(lines, i));
  const line = lines[i].slice(0, 120);
  if (!cites.length) {
    out.push({ reason: 'CONFIRMED mà không có trích dẫn file:line', line });
    return;
  }
  for (const c of cites) {
    const key = `${c.rel}:${c.start}-${c.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const reason = validateCitation(c, repoRoot);
    if (reason) out.push({ reason, line });
  }
}

/** Map kbId → row (entry đầu tiên có kbId đó). */
function kbIdMap(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const id = r?.entry?.kbId;
    if (id != null && !map.has(id)) map.set(id, r);
  }
  return map;
}

/**
 * (c2) Dòng report gán nội dung cho KB-ID mà entry đó KHÔNG có: ví dụ
 * `[#653153] [REFUTED] getPegaExpression` trong khi #653153 là analyzer-flow.ts.
 */
function kbIdMismatchViolations(reportText, rows, repoRoot) {
  const out = [];
  const byKb = kbIdMap(rows);
  for (const raw of String(reportText).split(/\r?\n/)) {
    if (!VERDICT_RE.test(raw)) continue;
    for (const kbId of extractKbIds(raw)) {
      const row = byKb.get(kbId);
      if (!row) continue;
      const off = mismatchTokens(raw, row, repoRoot);
      if (!off.length) continue;
      const names = off.map((t) => `'${t}'`).join(', ');
      out.push({ reason: `KB-ID content mismatch: #${kbId} nhắc ${names} nhưng entry #${kbId} không chứa nội dung này`, line: raw.slice(0, 120) });
    }
  }
  return out;
}

/**
 * Bất biến I2 (hallucination) — 3 lớp kiểm:
 *   (c1) citation `file:line` trong cửa sổ dòng `[CONFIRMED]` + 2 dòng kế tiếp;
 *   (c2) KB-ID content mismatch (dòng report gán nội dung sai cho entry);
 *   (c3) finding `verified: true` bị bỏ sót khỏi báo cáo cuối.
 * `rows` là TUYỲ CHỌN (mặc định `[]`) ⇒ gọi 2 tham số vẫn giữ hành vi cũ.
 */
export function checkHallucinations(reportText, repoRoot, rows = []) {
  const violations = [];
  if (!reportText.trim()) return { count: 0, samples: [] };
  const lines = reportText.split(/\r?\n/);
  const seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (!/\[CONFIRMED\]/i.test(lines[i])) continue;
    checkConfirmedLine(lines, i, repoRoot, seen, violations);
  }
  violations.push(...kbIdMismatchViolations(reportText, rows, repoRoot));
  violations.push(...droppedVerifiedViolations(rows, reportText));
  return { count: violations.length, samples: violations.slice(0, 5) };
}

/**
 * Nguồn gates (bằng chứng cổng chất lượng I1).
 * - `--gates` là TÁCH ĐỘNG LẬP (authoritative): file thiếu ⇒ I1=UNKNOWN (không cảnh báo,
 *   vì "chưa có gates" là hợp lệ); file hỏng ⇒ WARN 1 lần + I1=UNKNOWN.
 *   KHÔNG thay thế bằng file gates khác — đo bằng bằng chứng khác = sai số đo im lặng.
 * - Không có `--gates`: thử env `SA4E445_GATES` → mặc định `documents/SA4E-445/scorecards/gates-latest.json`.
 */
export function loadGates(repoRoot, explicit) {
  const candidates = explicit
    ? [explicit]
    : [process.env.SA4E445_GATES, path.join(OUT_DIR, 'gates-latest.json')].filter(Boolean);
  const broken = [];
  for (const c of candidates) {
    const abs = path.isAbsolute(c) ? c : path.join(repoRoot, c);
    if (!fs.existsSync(abs)) continue; // không tồn tại ⇒ hợp lệ: KHÔNG cảnh báo, KHÔNG penalty
    try {
      return { source: abs, data: parseJsonText(safe(abs)) };
    } catch {
      broken.push(abs);
      break; // file hỏng ⇒ KHÔNG dùng nguồn khác (sẽ cảnh báo bên dưới)
    }
  }
  for (const b of broken) {
    warnOnce(b, `WARN: ${path.basename(b)} không parse được (BOM/không phải JSON) — I1 sẽ bị coi là UNKNOWN, KHÔNG tính penalty`);
  }
  return { source: null, data: null };
}
