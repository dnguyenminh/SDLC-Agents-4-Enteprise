/**
 * SA4E-445 live `9b9af7b5` (P0) — REPLAY of the KB SOURCE collision.
 *
 * THE MEASURED DEFECT: three COVERAGE BATCHES of the same module
 * (`…/expression#files=…`) produced the SAME slug — `slug()` cuts the scope at
 * 60 chars, and the `#files=` list comes last ⇒ one KB `source` ⇒
 * `mem_ingest` overwrote the siblings (all three landed in `#653498`) ⇒ a
 * lost report + a false `ROUND CONFLICT`.
 *
 * THE FIX: the scope part of the source carries a STABLE hash of the FULL raw
 * scope (the hash is computed BEFORE the slug is cut) + the worker
 * discriminator. A SHORT scope without a worker tab id keeps the legacy
 * source byte-for-byte.
 */
import { describe, expect, it } from 'vitest';
import { workerFindingSource } from '../peer/worker-findings-kb.js';

/** The session of the live run. */
const SESSION = 'tab-live';
/** The module the live batches covered. */
const DIR = 'backend/src/modules/pega/expression';
/** Batch 1 of the live run (ExprOperators.ts). */
const BATCH_A = `dev-agent → ${DIR}#files=${DIR}/ExprOperators.ts`;
/** Batch 2 of the live run (PegaExpressionAst.ts). */
const BATCH_B = `dev-agent → ${DIR}#files=${DIR}/PegaExpressionAst.ts`;

/** The meta of one batch worker (the tab id is optional). */
function metaOf(scope: string, workerTabId?: string) {
  return { sessionId: SESSION, role: 'dev-agent', scope, round: 1, verifier: false, ...(workerTabId ? { workerTabId } : {}) };
}

describe('bug 1 — two batches of one round never share a KB source', () => {
  it('two different batch scopes WITH a worker tab get different sources', () => {
    const a = workerFindingSource(metaOf(BATCH_A, 'eabdfbce-1111'), 'report A');
    const b = workerFindingSource(metaOf(BATCH_B, '1eaf014d-2222'), 'report B');
    expect(a).not.toBe(b);
  });

  it('two different batch scopes WITHOUT a worker tab get different sources', () => {
    const a = workerFindingSource(metaOf(BATCH_A), 'report A');
    const b = workerFindingSource(metaOf(BATCH_B), 'report B');
    expect(a).not.toBe(b);
  });

  it('the source of ONE batch is stable (the hash is deterministic)', () => {
    const a = workerFindingSource(metaOf(BATCH_A, 'eabdfbce-1111'), 'report A');
    const b = workerFindingSource(metaOf(BATCH_A, 'eabdfbce-1111'), 'report A (same)');
    expect(a).toBe(b);
  });

  it('a SHORT scope without a worker tab keeps the legacy source (byte-identical)', () => {
    const src = workerFindingSource(metaOf('backend/src'), 'report');
    expect(src).toBe(`worker-findings/${SESSION}/r1/dev-agent/backend-src`);
  });

  it('a worker tab disambiguates two workers of the SAME short scope', () => {
    const a = workerFindingSource(metaOf('backend/src', 'aaaaaaaa-1111'), 'report A');
    const b = workerFindingSource(metaOf('backend/src', 'bbbbbbbb-2222'), 'report B');
    expect(a).not.toBe(b);
  });
});
