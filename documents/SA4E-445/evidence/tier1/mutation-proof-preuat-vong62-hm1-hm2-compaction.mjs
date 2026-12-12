// SA4E-445 — VÒNG 6.2 (HM0 + HM1 + HM2) — MUTATION PROOF của 3 fix đã CHỐT.
//
// MỤC TIÊU (bằng CHỨNG CỨ): mỗi fix được revert TẠM ⇒ regression suite của nó
// phải ĐỎ. Một test XANH khi fix bị revert là một test RỖNG (false pass).
// 3 NHÓM / 15 MUTATION: HM0 a..b · HM1 a..e · HM2 a..f (fold) + g..h (metrics).
// AN TOÀN: file gốc được đọc + băm SHA-256; anchor phải khớp ĐÚNG 1 lần (0 hoặc
// >1 ⇒ `SKIP` + fail-loud, KHÔNG tính PROVEN); file được restore BYTE-EXACT trong
// `finally`; bảng verify cuối in SHA trước/sau của MỌI file đã mutate.
// THỦ VỆ CHỐNG "XANH GIẢ": một suite KHÔNG TỒN TẠI ⇒ `SKIP` (KHÔNG tính PROVEN).
//
// (Harness + 15 mutation: DÙNG CHUNG với `mutation-proof-preuat-vong62-measurement.mjs`
//  — `mutation-proof-harness.mjs` + `mutation-proof-vong62-mutations.mjs`. Log RIÊNG:
//  file này ghi `…-hm1-hm2-compaction.log`; bản 17 mutation ghi `…-measurement.log`.)
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProof } from './mutation-proof-harness.mjs';
import { MUTATIONS_VONG62 } from './mutation-proof-vong62-mutations.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'mutation-proof-preuat-vong62-hm1-hm2-compaction.log');

process.exit(runProof({
  logFile: LOG,
  mutations: MUTATIONS_VONG62,
  title: 'SA4E-445 round-6.2 mutation proof (HM0 + HM1 + HM2 + metrics)',
  summary: 'round-6.2 mutation proof (HM0, HM1, HM2, metrics)',
}));
