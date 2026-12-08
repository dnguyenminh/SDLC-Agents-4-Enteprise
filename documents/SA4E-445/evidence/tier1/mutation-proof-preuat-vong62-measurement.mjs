// SA4E-445 — VÒNG 6.2 (BỔ SUNG #2) — MUTATION PROOF của CÔNG CỤ ĐO TẦNG-2.
//
// 17 MUTATION = 15 mutation lõi vòng 6.2 (dùng chung — KHÔNG nhân bản) + 2 mutation
// của công cụ đo (SM follow-up #2 — bỏ "báo động giả" trong bảng 1:1):
//   MEAS-a — `trips` LUÔN lấy proxy (bỏ `tripsSource='artifact'`) ⇒ suite đỏ;
//   MEAS-b — `workersWithTripsMissingMetrics` luôn RỖNG (nuốt cảnh báo) ⇒ suite đỏ.
//
// LOG RIÊNG: `mutation-proof-preuat-vong62-measurement.log` (log CŨ của 15 mutation
// `…-hm1-hm2-compaction.log` KHÔNG bị ghi đè).
// AN TOÀN: mọi file mutate được restore BYTE-EXACT (SHA-256 trước == sau) — KỂ CẢ
// các file MỚI của công cụ đo ⇒ bảng residue verify ở cuối log.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProof } from './mutation-proof-harness.mjs';
import { MUTATIONS_VONG62 } from './mutation-proof-vong62-mutations.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, 'mutation-proof-preuat-vong62-measurement.log');

/** The regression suite of the measurement tool (the MEAS mutations). */
const T_MEAS = ['src/pi-workflow/__tests__/sa4e-445-uat-round62-measurement-tool.test.ts'];
/** The production file of the READERS of the measurement tool. */
const PROBE = 'documents/SA4E-445/evidence/tier1/round62-compaction-probe.mjs';
/** The production file of the TOTALS + the FAIL-LOUD split. */
const TOTALS = 'documents/SA4E-445/evidence/tier1/round62-compaction-totals.mjs';

/** The 2 mutations of the measurement tool (the follow-up #2 semantics). */
const MUTATIONS_MEAS = [
  ['MEAS-a the trips ALWAYS come from the proxy (the authoritative artifact is ignored)',
    PROBE,
    [[`  const tripsSource = metrics ? 'artifact' : 'proxy';
  const trips = metrics ? metrics.trips : Math.max(evidence, stops);`,
      `  const tripsSource = 'proxy';
  const trips = Math.max(evidence, stops);`]], T_MEAS],
  ['MEAS-b the FAIL-LOUD group is ALWAYS empty (the missing artifact is swallowed)',
    TOTALS,
    [[`    withTripsMissing: workers.filter((w) => w.trips > 0 && !w.metricsPresent).map((w) => w.tab8),`,
      `    withTripsMissing: [],`]], T_MEAS],
];

process.exit(runProof({
  logFile: LOG,
  mutations: [...MUTATIONS_VONG62, ...MUTATIONS_MEAS],
  title: 'SA4E-445 round-6.2 mutation proof (HM0 + HM1 + HM2 + metrics + MEAS)',
  summary: 'round-6.2 mutation proof (HM0, HM1, HM2, metrics, MEAS)',
}));
