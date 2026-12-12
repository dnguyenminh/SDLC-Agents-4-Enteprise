// SA4E-451 — SM VERIFY ĐỘC LẬP — ATTRIBUTION của live E2E r18 (I2=OK).
//
// Chạy:  node <repo>/node_modules/vitest/vitest.mjs run --config \
//           documents/SA4E-445/evidence/tier1/i2-r17-rootcause-probe.vitest.config.ts \
//           live-attribution
//
// VÌ SAO CẦN PROBE NÀY: live E2E r18 cho I2=OK / HV=0 / ΔH=0 — nhưng bằng
// chứng phải phân biệt 2 khả năng:
//   (a) luật UNANCHORED VERDICT đã xử lý đúng shape trong run thật;
//   (b) LLM ngẫu nhiên đơn giản KHÔNG phát sinh shape đó trong run r18
//       ⇒ luật KHÔNG kích hoạt ⇒ ΔH=0 do KHÔNG có penalty, KHÔNG do luật.
//
// PHÉP ĐO (module THẬT, không mock):
//   - `sanitizeVisibleReport` (session-host/turn-report-sanitize.ts) — ĐÚNG
//     entry point mà luồng coordinator dùng (visibleTextOf(): raw → sanitize
//     → guardCoordinatorReport → persistDeliveredReport) ⇒ `delivered-report.json`
//     là output SAU sanitize;
//   - `checkHallucinations` (scripts/scorecard/invariants.mjs) — BỘ ĐO ĐÓNG BĂNG;
//   - report thật của r17 (session 1dc63620-…) và của r18 (session c4f3fee6-…).
//
// KẾT LUẬN ĐƯỢC PIN (đo được, không suy đoán) — xem log stdout.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { checkHallucinations } from '../../../../scripts/scorecard/invariants.mjs';
import { sanitizeVisibleReport } from '../../../../extension/src/pi-workflow/session-host/turn-report-sanitize.ts';

const REPO = new URL('../../../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const R17_TAB = '1dc63620-37ae-4a3f-b010-162815009d19';
const R18_TAB = 'c4f3fee6-aea9-44b3-aa0b-60ec04b58c9b';
const NOTE = 'no file:symbol citation';

const load = (tab: string): string => {
  const file = `${REPO}/.pi/sessions/${tab}/delivered-report.json`;
  if (!existsSync(file)) return '';
  const j = JSON.parse(readFileSync(file, 'utf8'));
  return String(j.report ?? j.text ?? j);
};
const countTag = (text: string, tag: string): number =>
  text.split(/\r?\n/).filter((l) => l.toUpperCase().includes(tag.toUpperCase())).length;

describe('SA4E-451 — attribution của live E2E r18 (I2=OK / HV=0 / ΔH=0)', () => {
  it('LIVE-PATH: đường coordinator THẬT hạ verdict không neo của r17 ⇒ I2 sạch', () => {
    const r17 = load(R17_TAB);
    expect(r17.length).toBeGreaterThan(0);

    const before = checkHallucinations(r17, REPO);
    // ĐÚNG entry point của luồng live (không phải lời gọi trực tiếp sanitizeReport).
    const visible = sanitizeVisibleReport(r17, REPO, R17_TAB);
    const after = checkHallucinations(visible, REPO);

    console.log(`  [LIVE-PATH] r17 raw      : c1=${before.count} ${JSON.stringify(before.samples.map((s: any) => s.reason))}`);
    console.log(`  [LIVE-PATH] r17 sanitized: c1=${after.count} · [CONFIRMED]=${countTag(visible, '[CONFIRMED]')} · [UNVERIFIED]=${countTag(visible, '[UNVERIFIED]')}`);
    console.log(`  [LIVE-PATH] note in-band=${visible.includes(NOTE)} · "fabricat"=${/fabricat/i.test(visible)}`);

    // 1) cột đo đóng băng: trước ĐỎ, sau XANH.
    expect(before.count).toBeGreaterThan(0);
    expect(after.count).toBe(0);
    // 2) tag bị HẠ (thay), không bị BỎ (bỏ ⇒ headingIndex() = -1).
    expect(countTag(r17, '[CONFIRMED]')).toBeGreaterThan(0);
    expect(countTag(visible, '[CONFIRMED]')).toBe(0);
    expect(countTag(visible, '[UNVERIFIED]')).toBeGreaterThan(0);
    // 3) KHÔNG dán nhãn "fabricated" + KHÔNG note in-band.
    expect(visible).not.toMatch(/fabricat/i);
    expect(visible).not.toContain(NOTE);
    // 4) idempotent trên đường live.
    expect(sanitizeVisibleReport(visible, REPO, R17_TAB)).toBe(visible);
  });

  it('R18-ATTRIBUTION: run r18 KHÔNG phát sinh shape ⇒ luật KHÔNG kích hoạt (ghi nhận trung thực)', () => {
    const r18 = load(R18_TAB);
    expect(r18.length).toBeGreaterThan(0);

    const confirmed = countTag(r18, '[CONFIRMED]');
    const unverified = countTag(r18, '[UNVERIFIED]');
    const bareConfirmed = r18.split(/\r?\n/).filter((l) => /\bCONFIRMED\b/i.test(l)).length;
    const c1 = checkHallucinations(r18, REPO);

    console.log(`  [R18] bytes=${r18.length} · c1=${c1.count} · [CONFIRMED]=${confirmed} · [UNVERIFIED]=${unverified} · bare "CONFIRMED" lines=${bareConfirmed}`);
    console.log('  [R18] => luật KHÔNG kích hoạt trong run này: I2=OK là do shape vi phạm KHÔNG xuất hiện, KHÔNG phải do luật xử lý.');

    // PIN sự thật đo được (không suy đoán): r18 không có tag nào.
    expect(confirmed).toBe(0);
    expect(unverified).toBe(0);
    expect(bareConfirmed).toBe(0);
    expect(c1.count).toBe(0);
  });
});
