// SA4E-445 — Ghi file scorecard + in bảng tóm tắt ra stdout.
import fs from 'node:fs';
import path from 'node:path';
import { round2 } from './util.mjs';

export function defaultTag(prevFile, outDir) {
  if (prevFile) {
    const m = path.basename(prevFile).match(/scorecard-r(\d+)/);
    if (m) return `r${Number(m[1]) + 1}`;
    return 'current';
  }
  const base = path.join(outDir, 'scorecard-r0-baseline.json');
  if (!fs.existsSync(base)) return 'r0-baseline';
  let max = 0;
  for (const f of fs.readdirSync(outDir)) {
    const m = f.match(/scorecard-r(\d+)/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `r${max + 1}`;
}

/**
 * Dòng tóm tắt scope của G3 — phải thấy RÕ `metScopes` (scope đạt) VÀ
 * `userMetScopes` (scope mà báo cáo cuối thực sự nhắc tới). Thiếu `userMetScopes`
 * thì người đọc không thấy điểm yếu thật (coordinator bỏ sót finding).
 */
function formatG3Scopes(sc) {
  const g3 = sc?.metrics?.G3 || {};
  const detail = g3.detail || {};
  const total = Array.isArray(detail.detail) ? detail.detail.length : 0;
  return `G3  m=${g3.m}  metScopes=${detail.metScopes ?? 0}/${total}  userMetScopes=${detail.userMetScopes ?? 0}/${total}`;
}

export function printSummary(sc) {
  const line = '─'.repeat(78);
  console.log(line);
  console.log(`SA4E-445 SCORECARD  tag=${sc.tag}  coord=${sc.coordTabId}`);
  console.log(line);
  console.log('Thành phần            m đo        d_i      w_i*d_i');
  for (const k of ['G1', 'G2', 'G3', 'G4', 'G5']) {
    const x = sc.metrics[k];
    console.log(`${k.padEnd(20)} ${String(x.m).padEnd(11)} ${String(x.d).padEnd(9)} ${String(x.contribution).padEnd(9)}`);
  }
  console.log(formatG3Scopes(sc));
  console.log(line);
  console.log(`Tổng thành phần: ${sc.componentSum}   P_hard: ${sc.penalty}   rawH: ${sc.rawH}   H(s): ${sc.H}`);
  console.log(`ΔH: ${sc.deltaH === null ? 'n/a' : round2(sc.deltaH)}   Khuyến nghị: ${sc.recommendation} — ${sc.reason}`);
  console.log(`Bất biến: I1=${sc.invariants.I1.status} I2=${sc.invariants.I2.status} I3=${sc.invariants.I3.status}`);
  console.log(line);
}
