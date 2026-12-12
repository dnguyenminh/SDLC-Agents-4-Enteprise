// SA4E-451 — SM: KIỂM CHỨNG GIẢ THUYẾT VÁ (chưa phải code production).
//
// Câu hỏi: nếu pass mới bỏ token [CONFIRMED] khỏi dòng KHÔNG có citation trong
// cửa sổ c1 ("dòng đó + 2 dòng kế tiếp") ⇒ I2 có xanh không, và có phá
// control nào của SA4E-450 không?
//
// ĐO bằng module THẬT: checkHallucinations (scripts/scorecard/invariants.mjs — ĐÓNG BĂNG).
// KHÔNG sửa bộ đo. Đây là phép đo của SM, không phải code production.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkHallucinations } from '../../../../scripts/scorecard/invariants.mjs';
import { sanitizeReport } from '../../../../extension/src/pi-workflow/peer/report-sanitize.ts';
import { REPO } from '../../../../extension/src/pi-workflow/__tests__/helpers/sa4e-450-fixtures.ts';
import {
  MIXED_SCOPE, PROSE_SCOPE, REAL_FENCED, REAL_URL,
} from '../../../../extension/src/pi-workflow/__tests__/helpers/sa4e-450-real-fixtures.ts';

const R17_TAB = '1dc63620-37ae-4a3f-b010-162815009d19';
const loadReport = (tab: string): string => {
  const dir = `${REPO}/.pi/sessions/${tab}`;
  const j = JSON.parse(readFileSync(`${dir}/delivered-report.json`, 'utf8'));
  return String(j.report ?? j);
};

/** Citation detector RỘNG HƠN bộ đo (superset) — để không trung hòa oan. */
const WIDE_CITE_RE = /[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+(?::\d+|\s*[`'"]?\s*\(\s*(?:dòng|dong|line)\s*~?\s*\d+)/i;

/** Cửa sổ c1: dòng đó + 2 dòng kế tiếp. */
function windowOf(lines: string[], i: number): string {
  return lines.slice(i, i + 3).join('\n');
}

/** GIẢ THUYẾT: bỏ token [CONFIRMED] khỏi dòng không citation trong cửa sổ. */
function neutralize(text: string): string {
  const lines = text.split(/\r?\n/);
  return lines.map((line, i) => {
    if (!/\[CONFIRMED\]/i.test(line)) return line;
    if (WIDE_CITE_RE.test(windowOf(lines, i))) return line;
    return line.replace(/\[CONFIRMED\]/gi, '').replace(/[ \t]{2,}/g, ' ').trimEnd();
  }).join('\n');
}

describe('SM — kiểm chứng giả thuyết vá lớp c1', () => {
  it('neutralise the unbacked heading ⇒ c1 xanh, control REAL_* giữ nguyên', () => {
    console.log('=== GIẢ THUYẾT: bỏ token [CONFIRMED] khi cửa sổ c1 không có citation ===');
    for (const [tag, text] of [
      ['PROSE_SCOPE', PROSE_SCOPE],
      ['r17 delivered', loadReport(R17_TAB)],
      ['REAL_FENCED', REAL_FENCED],
      ['REAL_URL', REAL_URL],
      ['MIXED_SCOPE', MIXED_SCOPE],
    ] as const) {
      const before = checkHallucinations(text, REPO);
      const after = checkHallucinations(neutralize(text), REPO);
      console.log(`  ${tag.padEnd(16)} | c1 trước=${before.count} → sau=${after.count}` +
        (after.count ? ` | ${after.samples.map((s) => s.reason).join(' ; ')}` : ''));
      expect(after.count).toBe(0);
    }
    console.log('\n=== CONTROL: các shape có citation trong cửa sổ PHẢI giữ token ===');
    for (const [tag, text] of [['REAL_FENCED', REAL_FENCED], ['REAL_URL', REAL_URL]] as const) {
      const out = neutralize(text);
      console.log(`  ${tag}: [CONFIRMED] còn = ${out.includes('[CONFIRMED]')}`);
      expect(out).toContain('[CONFIRMED]');
    }
    console.log('\n=== SANITIZER + GIẢ THUYẾT: report r17 sau sanitizer rồi trung hòa ⇒ c1? ===');
    const san = sanitizeReport(loadReport(R17_TAB), REPO, R17_TAB);
    const sanThen = checkHallucinations(san.text, REPO);
    console.log(`  sanitizeReport(r17).downgraded = ${san.downgraded} · c1 = ${sanThen.count}`);
    const both = checkHallucinations(neutralize(san.text), REPO);
    console.log(`  sanitize + neutralize ⇒ c1 = ${both.count}`);
    expect(both.count).toBe(0);
  });
});
