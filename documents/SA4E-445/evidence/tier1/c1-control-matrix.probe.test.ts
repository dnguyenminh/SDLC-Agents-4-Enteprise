// SA4E-445 / SA4E-451 — SM BASELINE: control matrix của lớp c1 (bộ đo đóng băng).
//
// MỤC ĐÍCH: đo xem SHAPE nào của report (fixture thật + report live) vi phạm c1
//   ("CONFIRMED mà không có trích dẫn file:line") TRƯỚC và SAU khi sanitizer chạy.
//
// Bộ đo: scripts/scorecard/invariants.mjs (ĐÓNG BĂNG — chỉ đọc, không sửa).
// Sanitizer: extension/src/pi-workflow/peer/report-sanitize.ts (module THẬT).
//
// Chạy: node <repo>/node_modules/vitest/vitest.mjs run --config \
//   documents/SA4E-445/evidence/tier1/i2-r17-rootcause-probe.vitest.config.ts \
//   --reporter=verbose
import { describe, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkHallucinations } from '../../../../scripts/scorecard/invariants.mjs';
import { sanitizeReport } from '../../../../extension/src/pi-workflow/peer/report-sanitize.ts';
import { r15Report, REPO } from '../../../../extension/src/pi-workflow/__tests__/helpers/sa4e-450-fixtures.ts';
import {
  ABSENCE, MIXED_SCOPE, PROSE_SCOPE, REAL_FENCED, REAL_MARKED, REAL_REGEX, REAL_URL,
} from '../../../../extension/src/pi-workflow/__tests__/helpers/sa4e-450-real-fixtures.ts';

const R17_TAB = '1dc63620-37ae-4a3f-b010-162815009d19';
const loadReport = (tab: string): string => {
  const dir = `${REPO}/.pi/sessions/${tab}`;
  const j = JSON.parse(readFileSync(`${dir}/delivered-report.json`, 'utf8'));
  return String(j.report ?? j);
};

/** One row of the matrix: the raw shape + the shape AFTER the sanitizer. */
function measure(tag: string, text: string): void {
  const raw = checkHallucinations(text, REPO);
  const s = sanitizeReport(text, REPO);
  const san = checkHallucinations(s.text, REPO);
  const keepConfirmed = s.text.includes('[CONFIRMED]');
  console.log(
    `  ${tag.padEnd(22)} | raw c1=${String(raw.count).padStart(2)} | san c1=${String(san.count).padStart(2)}` +
    ` | downgraded=${s.downgraded} | [CONFIRMED] còn=${keepConfirmed}` +
    (raw.count ? ` | RAW: ${raw.samples.map((x) => x.reason).join(' ; ')}` : '') +
    (san.count ? ` | SAN: ${san.samples.map((x) => x.reason).join(' ; ')}` : ''),
  );
}

describe('SM baseline — c1 control matrix (SA4E-451)', () => {
  it('measures every report shape against the frozen invariant', () => {
    console.log('=== CONTROL MATRIX — shape vs lớp c1 của bộ đo đóng băng ===');
    measure('REAL_FENCED', REAL_FENCED);
    measure('REAL_MARKED', REAL_MARKED);
    measure('REAL_URL', REAL_URL);
    measure('REAL_REGEX', REAL_REGEX);
    measure('ABSENCE', ABSENCE);
    measure('MIXED_SCOPE', MIXED_SCOPE);
    measure('PROSE_SCOPE', PROSE_SCOPE);
    measure('r15Report (thật)', r15Report());
    measure('r17 delivered (thật)', loadReport(R17_TAB));
    console.log('\n=== KẾT LUẬN ===');
    console.log('  c1 = MỌI dòng chứa token [CONFIRMED] phải có ≥1 citation hợp lệ trong cửa sổ "dòng đó + 2 dòng kế tiếp".');
    console.log('  Shape "verdict-heading + citation ngoài cửa sổ" ⇒ c1 bắn ⇒ I2=VIOLATED ⇒ penalty 20 ⇒ HV=1.');
  });
});
