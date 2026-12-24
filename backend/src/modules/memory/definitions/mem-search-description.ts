/**
 * SA4E-461 IC-49 (AC2.7/BR-W2-10) — the ONE truthful description of `mem_search`.
 *
 * Both mem_search definitions (`definitions/search.ts` and `tool-definitions.ts`)
 * import this constant, so the description cannot drift from the shipped
 * behaviour: the default path is lexical FTS (BM25) + composite scoring with the
 * Pega graph fallback; the hybrid 3-leg RRF path runs ONLY when
 * KB_HYBRID_SEARCH_ENABLED=1 (H6: dark by default until the C7/C8 exposure gate —
 * the default is an OPEN DECISION for the user, see documents/SA4E-461).
 */
export const MEM_SEARCH_DESCRIPTION =
  'Search local workspace memory. Default: lexical FTS (BM25) + composite scoring with Pega graph fallback. '
  + 'When KB_HYBRID_SEARCH_ENABLED=1: hybrid RRF retrieval across BM25 + vector + graph legs (RRF_K=60, composite score preserved), '
  + 'fail-closed project/scope filters, source-labelled packaged context, and a degraded flag when the vector leg fails. '
  + 'Missing project context => PROJECT_CONTEXT_REQUIRED error (never a silent empty result).';
