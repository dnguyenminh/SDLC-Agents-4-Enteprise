// SA4E-445 — Hằng số của FIXTURE session (UUID GIẢ — không phải tab id thật của
// các phiên UAT đã chạy, tránh nhầm lẫn khi đọc transcript trên đĩa).
//
// Mọi giá trị ở đây PHẢI khớp với cây fixture `fixtures/session/**`.

/** Tab coordinator của fixture session (giả). */
const COORD_TAB = 'ddd44444-4444-4444-8444-444444444444';

/** Tab coordinator của fixture "không xác định được coordinator" (giả). */
const NO_COORD_TAB = 'eee55555-5555-4555-8555-555555555555';

/** Tên file transcript coordinator trong fixture. */
const COORD_TRANSCRIPT = '2026-12-04T10-00-00-000Z_fixture-coordinator.jsonl';

/** Timestamp assistant message CUỐI của coordinator trong fixture. */
const LAST_ASSISTANT_AT = '2026-12-04T10:05:00.000Z';

/** deliveredAt của artifact MỚI (>= LAST_ASSISTANT_AT ⇒ fresh). */
const FRESH_DELIVERED_AT = '2026-12-04T10:06:00.000Z';

/** deliveredAt của artifact CŨ (< LAST_ASSISTANT_AT ⇒ stale). */
const STALE_DELIVERED_AT = '2026-12-04T10:04:00.000Z';

module.exports = {
  COORD_TAB, NO_COORD_TAB, COORD_TRANSCRIPT,
  LAST_ASSISTANT_AT, FRESH_DELIVERED_AT, STALE_DELIVERED_AT,
};
