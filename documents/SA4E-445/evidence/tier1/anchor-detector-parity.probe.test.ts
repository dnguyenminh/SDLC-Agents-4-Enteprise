// SA4E-451 — SM VERIFY ĐỘC LẬP: detector của luật mới có MIRROR bộ đo không?
//
// Bộ đo (ĐÓNG BĂNG): scripts/scorecard/invariants-citations.mjs → extractCitations
//   COLON_CITE_RE + PAREN_CITE_RE
// Detector TA:  ANCHOR_CITATION_RE (đặc tả §2.2 của documents/SA4E-451/TA-REVIEW-v3.md)
// Detector sẵn có: citesOf (finding-citations.ts) — TA nói hụt 15/38.
//
// Yêu cầu: detector mới phải là SUPERSET của bộ đo (thực tế TA đo EXACT PARITY)
// ⇒ luật mới KHÔNG thể trung hòa một dòng mà bộ đo chấp nhận ⇒ không false neutralization.
import { describe, it, expect } from 'vitest';
import { extractCitations } from '../../../../scripts/scorecard/invariants-citations.mjs';
import { citesOf } from '../../../../extension/src/pi-workflow/peer/finding-citations.ts';

/** Detector của luật mới — copy NGUYÊN VĂN từ đặc tả TA §2.2. */
const ANCHOR_CITATION_RE =
  /[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+(?::\d+(?:[ \t]*[-–—][ \t]*\d+)?|[ \t]*[`'"]?[ \t]*\([ \t]*(?:dòng|dong|line)[ \t]*~?[ \t]*\d+(?:[ \t]*[-–—][ \t]*\d+)?[ \t]*\))/i;

/** 38 form citation: 2 dạng của bộ đo + biên (extension lạ, backtick, range, dấu gạch). */
const FORMS = [
  'src/a.ts:12', 'src/a.ts:12-34', 'src/a.ts:12–34', 'src/a.ts:12—34', 'src/a.ts:12 - 34',
  'a.ts:7', 'a.ts:7-9', 'config/app.cfg:12', 'build.gradle:3', 'app.kt:9', 'x.rs:4',
  'src/a.ts (dòng 26)', 'src/a.ts (dong 26)', 'src/a.ts (line 26)', 'src/a.ts (dòng ~26)',
  'src/a.ts (dòng 12-34)', 'src/a.ts (line 12-34)', 'src/a.ts (line 12 - 34)',
  '`src/a.ts:26`', '"src/a.ts:26"', "'src/a.ts:26'", '[src/a.ts:26]', '(src/a.ts:26)',
  'src/a.ts:26,', 'src/a.ts:26.', '- src/a.ts:26', 'x src/a.ts:26 y',
  'src\\a.ts:26', './src/a.ts:26', 'src/a.b.ts:26', 'src/a.tsx:26', 'src/a.test.ts:26',
  'no citation here', 'a.ts', 'a.ts:', 'dòng 26', 'line 26',
];

describe('SM — detector parity (luật mới vs bộ đo đóng băng)', () => {
  it('the new detector is a SUPERSET of the frozen gate', () => {
    let mismatchNew = 0;
    let mismatchCites = 0;
    const missedByNew: string[] = [];
    const missedByCites: string[] = [];
    for (const form of FORMS) {
      const gate = extractCitations(form).length > 0;
      const neu = ANCHOR_CITATION_RE.test(form);
      const old = citesOf(form).length > 0;
      if (gate !== neu) { mismatchNew++; missedByNew.push(form); }
      if (gate !== old) { mismatchCites++; missedByCites.push(form); }
    }
    console.log(`  forms=${FORMS.length} · mismatch detector MỚI vs bộ đo = ${mismatchNew}` +
      (missedByNew.length ? ` ⇒ ${JSON.stringify(missedByNew)}` : ' ⇒ EXACT PARITY'));
    console.log(`  forms=${FORMS.length} · mismatch citesOf vs bộ đo = ${mismatchCites}` +
      (missedByCites.length ? ` ⇒ ${JSON.stringify(missedByCites)}` : ''));
    expect(mismatchNew).toBe(0);
    expect(mismatchCites).toBeGreaterThan(0); // citesOf KHÔNG dùng được (TA đã cảnh báo)
  });
});
