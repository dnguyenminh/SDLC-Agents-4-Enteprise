// SA4E-445 — VÒNG 6.2 (TA fix) — MUTATION PROOF của các finding của TA.
//
// 23 MUTATION = 15 mutation lõi vòng 6.2 (dùng chung — KHÔNG nhân bản) + 8
// mutation mới của các finding F1/F2/F3/F4/F5/F6/F7/F9.
//
// LOG RIÊNG: `mutation-proof-preuat-vong62-ta-fix.log` (log CŨ của 15 mutation
// `…-hm1-hm2-compaction.log` và log của 17 mutation `…-measurement.log` KHÔNG bị
// ghi đè bởi proof này).
// AN TOÀN: mọi file mutate được restore BYTE-EXACT (SHA-256 trước == sau) — KỂ CẢ
// các file MỚI của vòng 6.2 ⇒ bảng residue verify ở cuối log.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProof } from './mutation-proof-harness.mjs';
import { MUTATIONS_VONG62 } from './mutation-proof-vong62-mutations.mjs';
import { MUTATIONS_TA_FIX } from './mutation-proof-vong62-ta-fix-mutations.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'mutation-proof-preuat-vong62-ta-fix.log');

process.exit(runProof({
  logFile: LOG,
  mutations: [...MUTATIONS_VONG62, ...MUTATIONS_TA_FIX],
  title: 'SA4E-445 round-6.2 mutation proof (HM0 + HM1 + HM2 + metrics + TA fixes)',
  summary: 'round-6.2 mutation proof (HM0, HM1, HM2, metrics, TA fixes F1-F9)',
}));
