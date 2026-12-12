// SA4E-445 — Hàm số học & tiện ích chuẩn (không phụ thuộc I/O).

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const round1 = (v) => Math.round(v * 10) / 10;
export const round2 = (v) => Math.round(v * 100) / 100;
export const tab8 = (id) => String(id || '').slice(0, 8);

/** Escape ký tự đặc biệt của regex (dùng khi ghép id tab vào RegExp). */
export const escapeRe = (s) => String(s ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
