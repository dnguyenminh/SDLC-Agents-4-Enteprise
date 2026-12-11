// SA4E-445 / SA4E-451 — SM VERIFY ĐỘC LẬP — vòng 3 (lớp I2 `c1`).
//
// Chạy:  node <repo>/node_modules/vitest/vitest.mjs run --config \
//           documents/SA4E-445/evidence/tier1/i2-r17-rootcause-probe.vitest.config.ts \
//           c1-fix-verification
//
// MỌI phép đo dùng module THẬT:
//   - `sanitizeReport` (extension/src/pi-workflow/peer/report-sanitize.ts) — hàm production;
//   - `checkHallucinations` (scripts/scorecard/invariants.mjs) — BỘ ĐO ĐÓNG BĂNG (oracle);
//   - `rowsFromEntries` (scripts/scorecard/session.mjs) — rows thật của scorecard.
//
// VÒNG 3 (file mới `report-verdict-anchor.ts` — luật "UNANCHORED VERDICT"):
//   dòng có token [CONFIRMED] mà cửa sổ (dòng + 2) KHÔNG có neo citation
//   ⇒ mọi occurrence của tag trên dòng đó ⇒ [UNVERIFIED].
//
// TIÊU CHÍ (đo được, không suy đoán):
//   A  r17 THẬT: checkHallucinations(sanitizeReport(r17)) === 0   (I2 sạch sau sanitize)
//   B  downgraded === 0                                            (KHÔNG dán nhãn "fabricated")
//   C  không có note in-band "no file:symbol citation"
//   D  không có chữ "fabricat" trong output
//   E  idempotent: sanitizeReport( sanitizeReport(x) ) === sanitizeReport(x)
//   F  CONTROL: các shape đã có neo citation GIỮ nguyên [CONFIRMED] (không trung hòa oan)
//   G  thứ tự pass còn đúng: MIXED_SCOPE vẫn bị scope-pass hạ (downgraded > 0)
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkHallucinations } from '../../../../scripts/scorecard/invariants.mjs';
import { loadSession, mapEntriesToTranscripts, rowsFromEntries } from '../../../../scripts/scorecard/session.mjs';
import { sanitizeReport } from '../../../../extension/src/pi-workflow/peer/report-sanitize.ts';
import {
  REAL_FENCED, REAL_URL, REAL_MARKED, REAL_REGEX, ABSENCE, MIXED_SCOPE, PROSE_SCOPE,
} from '../../../../extension/src/pi-workflow/__tests__/helpers/sa4e-450-real-fixtures.ts';
import { notesOf } from '../../../../extension/src/pi-workflow/__tests__/helpers/sa4e-450-report-helpers.ts';

const REPO = new URL('../../../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const R17_TAB = '1dc63620-37ae-4a3f-b010-162815009d19';
const NOTE = 'no file:symbol citation';

const load = (tab: string): string => {
  const j = JSON.parse(readFileSync(`${REPO}/.pi/sessions/${tab}/delivered-report.json`, 'utf8'));
  return String(j.report ?? j);
};
const realRows = (tab: string): any[] => {
  const session = loadSession(REPO, tab);
  const map = mapEntriesToTranscripts(session.entries, session.transcripts);
  return rowsFromEntries(session, map);
};
const textOf = (x: string): string => x;

describe('SM verify — vòng 3: luật UNANCHORED VERDICT (lớp I2 c1)', () => {
  it('A-D: report r17 THẬT — I2 sạch sau sanitize, không fabricated, không note', () => {
    const r17 = load(R17_TAB);
    const rows = realRows(R17_TAB);
    const before = checkHallucinations(r17, REPO, rows);
    const out = sanitizeReport(r17, REPO);
    const after = checkHallucinations(out.text, REPO, rows);

    console.log(`  c1 BEFORE sanitize : count=${before.count} ${JSON.stringify(before.samples.map((s: any) => s.reason))}`);
    console.log(`  c1 AFTER  sanitize : count=${after.count}`);
    console.log(`  downgraded=${out.downgraded} · note in-band=${out.text.includes(NOTE)} · fabricated=${/fabricat/i.test(out.text)}`);

    expect(before.count).toBeGreaterThan(0);   // report THẬT đang vi phạm
    expect(after.count).toBe(0);               // HỢP ĐỒNG: sau sanitize phải thỏa I2
    expect(out.downgraded).toBe(0);            // KHÔNG tăng bộ đếm (nhãn "fabricated" SAI)
    expect(out.text).not.toContain(NOTE);
    expect(out.text).not.toMatch(/fabricat/i);
  });

  it('E: idempotent (chạy lần 2 không đổi 1 byte)', () => {
    const r17 = load(R17_TAB);
    const once = sanitizeReport(r17, REPO);
    const twice = sanitizeReport(once.text, REPO);
    console.log(`  idempotent=${once.text === twice.text} · downgraded 1=${once.downgraded} 2=${twice.downgraded}`);
    expect(twice.text).toBe(once.text);
    expect(twice.downgraded).toBe(once.downgraded);
  });

  it('F: CONTROL — shape có neo citation GIỮ [CONFIRMED] (không trung hòa oan)', () => {
    const cases: Array<[string, string]> = [
      ['REAL_FENCED', REAL_FENCED], ['REAL_URL', REAL_URL],
      ['REAL_MARKED', REAL_MARKED], ['REAL_REGEX', REAL_REGEX],
    ];
    for (const [name, fx] of cases) {
      const out = sanitizeReport(textOf(fx), REPO);
      const kept = out.text.includes('[CONFIRMED]');
      console.log(`  ${name}: giữ [CONFIRMED]=${kept} · downgraded=${out.downgraded} · c1=${checkHallucinations(out.text, REPO).count}`);
      expect(kept).toBe(true);
    }
  });

  it('G: thứ tự pass còn đúng — scope-pass vẫn chạy (MIXED_SCOPE bị hạ, downgraded > 0)', () => {
    const mixed = sanitizeReport(textOf(MIXED_SCOPE), REPO);
    console.log(`  MIXED_SCOPE: downgraded=${mixed.downgraded} · c1=${checkHallucinations(mixed.text, REPO).count}`);
    expect(mixed.downgraded).toBeGreaterThan(0);
    expect(checkHallucinations(mixed.text, REPO).count).toBe(0);
  });

  it('H: PROSE_SCOPE — shape "heading không citation" giờ thỏa I2 (downgraded vẫn 0)', () => {
    const out = sanitizeReport(textOf(PROSE_SCOPE), REPO);
    const notes = notesOf(out.text);
    const fabricat = /fabricat/i.test(out.text);
    console.log(`  PROSE_SCOPE: c1=${checkHallucinations(out.text, REPO).count} · downgraded=${out.downgraded} · UNVERIFIED=${out.text.includes('[UNVERIFIED]')}`);
    console.log(`  notesOf=${JSON.stringify(notes)} · fabricated=${fabricat} · note in-band=${out.text.includes(NOTE)}`);
    // BA OI-1 / C-2 — bằng chứng đo bằng MODULE THẬT (không phải detector trực tiếp).
    expect(checkHallucinations(out.text, REPO).count).toBe(0);
    expect(out.downgraded).toBe(0);
    expect(out.text).not.toContain(NOTE);
    expect(notes).toEqual([]);
    expect(fabricat).toBe(false);
    expect(out.text).toContain('[UNVERIFIED]');
    expect(out.text).not.toContain('[CONFIRMED]');
  });

  it('I: ABSENCE — không có verdict ⇒ không đổi (control tuyệt đối)', () => {
    const before = textOf(ABSENCE);
    const out = sanitizeReport(before, REPO);
    console.log(`  ABSENCE: byte-identical=${out.text === before} · downgraded=${out.downgraded}`);
    expect(out.text).toBe(before);
    expect(out.downgraded).toBe(0);
  });
});
