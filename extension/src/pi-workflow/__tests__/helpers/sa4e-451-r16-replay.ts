/**
 * SA4E-451 — the REPLAY harness of the live E2E `preuat-qwen16k-r16`.
 *
 * The fixture (`sa4e-451-r16-fixtures.ts`) holds the MEASURED rows of the
 * real session (the truth). This harness re-ingests those bodies through the
 * CURRENT index-row builder (`newIndexEntry`) ⇒ the rows the host would write
 * NOW (the SA4E-451 fix included) ⇒ the replay measures the FIXED behaviour.
 *
 * The pre-fix rows stay available (`r16Rows()`) ⇒ the mutation proof can
 * compare "measured" vs "re-ingested" without touching the real session.
 */
import { newIndexEntry } from '../../peer/worker-findings-kb-index-entry.js';
import type { FindingVerification } from '../../peer/finding-verify-types.js';
import type {
  WorkerFindingIndexEntry,
  WorkerFindingMeta,
} from '../../session-host/worker-findings-types.js';
import { R16_BODIES, r16Rows } from './sa4e-451-r16-fixtures.js';

/**
 * The MEASURED citation-level verdict of each fixture row.
 *
 * #656677 is the only row whose citation check FAILED on the real workspace
 * (`the cited line(s) do not contain visitIndexSel`) ⇒ its `verified` is false
 * and its system-check marker is the measured one (reproduced byte-for-byte by
 * `formatCheck`).
 */
const MEASURED_VERIFY: Record<number, FindingVerification> = {
  656642: { verified: true, checks: [] },
  656668: { verified: true, checks: [] },
  656677: {
    verified: false,
    checks: [{
      kind: 'line',
      ref: 'backend/src/modules/pega/expression/ExpressionAstBuilder.ts',
      found: false,
      reason: 'the cited line(s) do not contain `visitIndexSel` (found at line(s) 102)',
    }],
  },
  656694: { verified: true, checks: [] },
};

/** The producer metadata of one fixture row. */
function metaOf(row: WorkerFindingIndexEntry): WorkerFindingMeta {
  return {
    sessionId: 'r16-925b6ff4',
    role: row.role,
    scope: row.scope,
    round: row.round,
    verifier: row.verifier,
  };
}

/** Re-ingest ONE fixture row through the current index-row builder. */
function reingest(row: WorkerFindingIndexEntry): WorkerFindingIndexEntry {
  const body = R16_BODIES[row.kbId!] ?? '';
  const entry = newIndexEntry(
    metaOf(row),
    body,
    row.declaredCount ?? null,
    { banner: false, verifiedCount: row.verifiedCount ?? 0 },
    MEASURED_VERIFY[row.kbId!] ?? { verified: true, checks: [] },
    null,
    null,
  );
  entry.kbId = row.kbId;
  return entry;
}

/** The 4 fixture rows re-ingested through the CURRENT index-row builder. */
export function reingestR16Rows(): WorkerFindingIndexEntry[] {
  return r16Rows().map(reingest);
}
