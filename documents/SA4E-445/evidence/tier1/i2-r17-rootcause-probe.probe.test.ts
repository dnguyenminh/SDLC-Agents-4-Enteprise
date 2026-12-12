// SA4E-445 / SA4E-451 — SM ROOT-CAUSE PROBE — vì sao live E2E r17 vẫn I2=VIOLATED.
//
// Chạy:  node <repo>/node_modules/vitest/vitest.mjs run --config \
//           documents/SA4E-445/evidence/tier1/i2-r17-rootcause-probe.vitest.config.ts
//
// Câu hỏi (4) — MỌI phép đo dùng module THẬT (không re-implement):
//   Q1  bộ đo scorecard (scripts/scorecard/invariants.mjs — ĐÓNG BĂNG) bắn gì?
//       và rows ĐÚNG kiểu scorecard dùng (rowsFromEntries) ⇒ phép đo c3 trung thực.
//   Q1c c3 (dropped verified) của r16 vs r17 ⇒ nguyên nhân gốc SA4E-451 đã vá chưa?
//   Q2  sanitizer của extension (report-sanitize.ts) có bắt được dòng đó không?
//   Q3  hợp đồng SA4E-450 (AC-450-8) có xung đột với bộ đo không?
import { describe, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkHallucinations } from '../../../../scripts/scorecard/invariants.mjs';
import { droppedVerifiedViolations } from '../../../../scripts/scorecard/invariants-citations.mjs';
import { loadSession, mapEntriesToTranscripts, rowsFromEntries } from '../../../../scripts/scorecard/session.mjs';
import { sanitizeReport } from '../../../../extension/src/pi-workflow/peer/report-sanitize.ts';
import { PROSE_SCOPE } from '../../../../extension/src/pi-workflow/__tests__/helpers/sa4e-450-real-fixtures.ts';

const REPO = new URL('../../../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const R16_TAB = '925b6ff4-df55-43fd-8d80-f682f34d6884';
const R17_TAB = '1dc63620-37ae-4a3f-b010-162815009d19';

const load = (tab: string): string => {
  const dir = `${REPO}/.pi/sessions/${tab}`;
  const j = JSON.parse(readFileSync(`${dir}/delivered-report.json`, 'utf8'));
  return String(j.report ?? j);
};
/** The rows the SCORECARD really uses (rowsFromEntries — the c3 shape). */
const realRows = (tab: string): any[] => {
  const session = loadSession(REPO, tab);
  const map = mapEntriesToTranscripts(session.entries, session.transcripts);
  return rowsFromEntries(session, map);
};

describe('SM probe — I2 r17 (the second root cause)', () => {
  it('measures', () => {
    const r16 = load(R16_TAB);
    const r17 = load(R17_TAB);

    console.log('=== Q1 — bộ đo scorecard (ĐÓNG BĂNG) trên report THẬT ===');
    for (const [tag, text, tab] of [['r16', r16, R16_TAB], ['r17', r17, R17_TAB]] as const) {
      const h = checkHallucinations(text, REPO, realRows(tab));
      console.log(`  ${tag}: count=${h.count}`);
      for (const s of h.samples) console.log(`      reason="${s.reason}" line="${s.line}"`);
    }

    console.log('\n=== Q1b — dòng verdict trong report r17 (+ cửa sổ 5 dòng) ===');
    const lines17 = r17.split(/\r?\n/);
    lines17.forEach((l, i) => {
      if (/\[(CONFIRMED|REFUTED|CORRECTED)\]/i.test(l)) {
        console.log(`  L${i + 1}: ${l}`);
        for (let k = 1; k <= 4; k++) console.log(`      +${k}: ${lines17[i + k] ?? ''}`);
      }
    });

    console.log('\n=== Q1c — CÁC LỚP C1 / C2 / C3 RIÊNG (rows THẬT của scorecard) ===');
    const c3r17 = droppedVerifiedViolations(realRows(R17_TAB), r17);
    console.log(`  c3 (dropped verified) của r17 = ${c3r17.length}`);
    for (const s of c3r17) console.log(`      ${s.reason}`);
    const c3r16 = droppedVerifiedViolations(realRows(R16_TAB), r16);
    console.log(`  c3 của r16 (để so) = ${c3r16.length}`);
    for (const s of c3r16) console.log(`      ${s.reason}`);

    console.log('\n=== Q1d — CENSUS rows (view của scorecard: entry.verified + row.declared) ===');
    for (const [tag, tab, text] of [['r16', R16_TAB, r16], ['r17', R17_TAB, r17]] as const) {
      const rows = realRows(tab);
      const mandatory = rows.filter((r: any) => r.entry?.verified === true && Number(r.declared) > 0);
      console.log(`  ${tag}: rows=${rows.length} · verified=true&declared>0 = ${mandatory.length}`);
      for (const r of mandatory) {
        const mentioned = new RegExp(`#${r.entry.kbId}(?!\\d)`, 'i').test(text);
        console.log(`      kbId=${r.entry.kbId} verified=${r.entry.verified} declared=${r.declared} · report nhắc #${r.entry.kbId}? ${mentioned}`);
      }
    }

    console.log('\n=== Q2 — sanitizer của extension trên report r17 THẬT ===');
    const s17 = sanitizeReport(r17, REPO, R17_TAB);
    console.log(`  downgraded = ${s17.downgraded}`);
    const still = s17.text.split(/\r?\n/).filter((l) => /\[CONFIRMED\]/i.test(l));
    console.log(`  dòng [CONFIRMED] còn lại sau sanitizer = ${still.length}`);
    for (const l of still) console.log(`      ${l}`);
    console.log(`  report sau sanitizer === report trước sanitizer ? ${s17.text === r17}`);

    console.log('\n=== Q3 — hợp đồng SA4E-450 (AC-450-8) trên fixture PROSE_SCOPE ===');
    const sp = sanitizeReport(PROSE_SCOPE, REPO);
    console.log(`  downgraded = ${sp.downgraded}  (SA4E-450 yêu cầu === 0)`);
    console.log(`  còn [CONFIRMED] ? ${sp.text.includes('[CONFIRMED]')}  (SA4E-450 yêu cầu true)`);
    for (const l of PROSE_SCOPE.split(/\r?\n/)) console.log(`      ${l}`);

    console.log('\n=== Q3b — PROSE_SCOPE (fixture ĐÃ CÓ TRONG HEAD) có bị bộ đo bắn không? ===');
    const hp = checkHallucinations(PROSE_SCOPE, REPO, []);
    console.log(`  count=${hp.count}  ${hp.samples.map((s) => s.reason).join(' | ')}`);
  });
});
