/**
 * The declared limitations + the interim banner of the ANN benchmark.
 *
 * SA4E-467 (TDD §9.3.4, N4). The artefact MUST declare its limitations — the
 * shipped artefact did not declare the query set at all. The banner is the
 * literal caveat of a provisional (interim) run: it is printed on stdout AND
 * embedded in the artefact.
 *
 * The logic is PURE ⇒ it lives here (not in the script) so the unit tests
 * and the operator script share ONE implementation.
 */

/** The literal caveat of a provisional run (TDD §9.3.4). */
export const INTERIM_BANNER = 'KHÔNG PHẢI BẰNG CHỨNG AC-A.4/A.5';

/** The input of the `limits[]` builder. */
export interface LimitsInput {
  /** The number of searchable rows of the corpus. */
  corpusRows: number;
  /** Is the corpus the synthetic one (the benchmark corpus)? */
  corpusIsSynthetic: boolean;
  /** Is the run an interim (provisional) one? */
  interim: boolean;
  /** The stale rows of the corpus (`needs_reindex = true`). */
  staleRows: number;
}

/** The corpus size below which the ANN speed-up is NOT demonstrated (TDD §9.3 D-4). */
export const SMALL_CORPUS_ROWS = 10_000;

/** The mandatory entries (TDD §9.3.4): corpus, QS-A, QS-B, overhead convention, drift symmetry. */
function mandatoryLimits(corpusRows: number, corpusIsSynthetic: boolean): string[] {
  return [
    corpusIsSynthetic
      ? 'the corpus is synthetic (real ONNX vectors over realistic text): the ANN/exact comparison proves the INDEX behaviour, not the production ranking quality'
      : `the corpus is the production corpus (${corpusRows} searchable rows): the comparison mixes the migrated rows and the live rows`,
    'the query set QS-A is synthetic (held-out): the ranking agreement on the production distribution is shown by the supplementary set QS-B',
    'the real query set QS-B is supplementary (ranking only): its latency is not meaningful, the 5x verdict comes from QS-A',
    'the raw p95 includes the fixed per-transaction overhead (BEGIN + SET LOCAL + COMMIT); p95RatioNet is the same comparison with the measured overhead subtracted from BOTH sides',
    'the corpus of the migrated rows keeps its historical recipe — the drift affects both sides of the comparison equally, so it cannot bias the recall',
  ];
}
/**
 * The `limits[]` of the artefact.
 *
 * The mandatory entries are always present (TDD §9.3.4): the corpus, the
 * synthetic query set (QS-A), the supplementary real set (QS-B), the overhead
 * convention and the drift symmetry.
 */
export function buildLimits(options: LimitsInput): string[] {
  const { corpusRows, corpusIsSynthetic, interim, staleRows } = options;
  const limits = mandatoryLimits(corpusRows, corpusIsSynthetic);
  if (!corpusIsSynthetic && corpusRows < SMALL_CORPUS_ROWS) {
    limits.push(
      `the corpus holds ${corpusRows} searchable rows — below ${SMALL_CORPUS_ROWS} rows the planner `
      + 'may prefer a sequential scan, so the latency ratio of THIS run does NOT demonstrate the '
      + 'AC-A.4 speed-up: the >= 10k corpus run decides',
    );
  }
  if (interim) {
    limits.push(
      `INTERIM: the corpus still holds ${staleRows} stale row(s) (needs_reindex = true) ⇒ `
      + 'the measurement is NOT the evidence of AC-A.4 / AC-A.5 — it is a provisional engineering measurement',
    );
  }
  return limits;
}

/** The input of the provisional block builder. */
export interface ProvisionalInput {
  /** Is the run an interim (provisional) one? */
  interim: boolean;
  /** The stale rows of the corpus (`needs_reindex = true`). */
  staleRows: number;
  /** The explicit reason (overrides the derived one). */
  reason?: string | null;
}

/** The provisional block of the artefact (TDD §9.3.4). */
export interface ProvisionalBlock {
  /** Is the artefact a provisional one? */
  provisional: boolean;
  /** WHY it is provisional (null for a final artefact). */
  provisionalReason: string | null;
  /** Is the run an interim one? */
  interim: boolean;
  /** The banner (only on a provisional artefact). */
  banner?: string;
}

/**
 * The provisional block of the artefact (TDD §9.3.4).
 *
 * `provisional` is `true` for a `KB_VECTOR_BENCH_INTERIM=1` run; the reason
 * names the cause. A provisional artefact without a reason is
 * indistinguishable from a broken one.
 */
export function buildProvisional(options: ProvisionalInput): ProvisionalBlock {
  const { interim, staleRows, reason } = options;
  if (!interim) {
    return { provisional: false, provisionalReason: null, interim: false };
  }
  return {
    provisional: true,
    provisionalReason: reason ?? `staleRows=${staleRows} > 0`,
    interim: true,
    banner: INTERIM_BANNER,
  };
}
