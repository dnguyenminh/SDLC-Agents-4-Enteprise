// SA4E-445 — Đọc file từ đĩa: strip BOM + trim trước JSON.parse, WARN 1 lần/file.
import fs from 'node:fs';
import path from 'node:path';

export const safe = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };

/**
 * Bỏ BOM UTF-8 (U+FEFF — byte EF BB BF) ở vị trí 0 + khoảng trắng đầu file.
 * Bắt buộc: PowerShell `Out-File -Encoding utf8` sinh BOM ⇒ JSON.parse của Node THROW
 * (Unexpected token '﻿') ⇒ nếu không strip, file hỏng bị coi như "chưa có gates".
 */
export const stripBom = (text) => String(text ?? '').replace(/^\uFEFF/, '').trim();

/** Parse JSON đã strip BOM + trim — dùng cho MỌI file JSON đọc từ đĩa. */
export const parseJsonText = (text) => JSON.parse(stripBom(text));

/** Các file đã cảnh báo — mỗi file chỉ in 1 lần (chống spam). */
const warnedPaths = new Set();

/** In cảnh báo 1 lần/ file ra stderr. */
export function warnOnce(absPath, message) {
  const key = path.resolve(absPath);
  if (warnedPaths.has(key)) return;
  warnedPaths.add(key);
  console.warn(message);
}

/**
 * Đọc + parse 1 file JSON từ đĩa (strip BOM + trim trước JSON.parse).
 * - file KHÔNG tồn tại → { exists:false, ok:false, data:null } — KHÔNG cảnh báo ("chưa có file" là hợp lệ)
 * - file tồn tại nhưng parse hỏng → WARN 1 lần + { exists:true, ok:false, data:null } (KHÔNG nuốt lỗi im lặng)
 */
export function readJsonFile(absPath, warnMessage) {
  if (!fs.existsSync(absPath)) return { exists: false, ok: false, data: null };
  try {
    return { exists: true, ok: true, data: parseJsonText(safe(absPath)) };
  } catch {
    warnOnce(absPath, warnMessage ?? `WARN: ${path.basename(absPath)} không parse được (BOM/không phải JSON)`);
    return { exists: true, ok: false, data: null };
  }
}

/** Đọc JSONL (mỗi dòng 1 JSON record; dòng bị cắt cụt thì bỏ qua). */
export function readJsonl(file) {
  const recs = [];
  for (const line of stripBom(safe(file)).split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { recs.push(JSON.parse(line)); } catch { /* dòng bị cắt cụt — bỏ qua */ }
  }
  return recs;
}
