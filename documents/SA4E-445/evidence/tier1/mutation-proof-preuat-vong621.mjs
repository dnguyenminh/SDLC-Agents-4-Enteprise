// SA4E-445 — VÒNG 6.2.1 — MUTATION PROOF của 5 nhóm lỗi thật (HM1..HM5).
//
// 20 MUTATION: 6 của HM1 (false positives của nhãn scope) · 6 của HM2 (rolling
// fold) · 3 của HM3 (sanitizer) · 4 của HM4 (metrics + contention) · 1 của
// HM5 (citation regex không giới hạn độ dài ⇒ backtracking O(n²)).
//
// CONTROL RUN: mỗi mutation chạy test-set trên code CHƯA MUTATE trước (PASS
// mới được tính PROVEN) — bằng chứng "test thật sự bắt được lỗi" chứ không phải
// do flaky (các lần chạy vitest có thể SONG SONG — pool=forks).
//
// LOG RIÊNG: `mutation-proof-preuat-vong621.log` (log CŨ của 23 mutation vòng
// 6.2 KHÔNG bị ghi đè bởi proof này).
// AN TOÀN: mọi file mutate được restore BYTE-EXACT (SHA-256 trước == sau) — KỂ CẢ
// các file MỚI của vòng 6.2.1 ⇒ bảng residue verify ở cuối log.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProof } from './mutation-proof-harness.mjs';
import { MUTATIONS_VONG621 } from './mutation-proof-vong621-mutations.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'mutation-proof-preuat-vong621.log');

process.exit(runProof({
  logFile: LOG,
  mutations: MUTATIONS_VONG621,
  control: true,
  title: 'SA4E-445 round-6.2.1 mutation proof (HM1 + HM2 + HM3 + HM4 + HM5)',
  summary: 'round-6.2.1 mutation proof (HM1 false positives, HM2 rolling fold, HM3 sanitizer, HM4 metrics + contention, HM5 citation regex backtracking)',
}));
