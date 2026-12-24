/**
 * SA4E-461 IC-49 (AC2.7/BR-W2-10) - the ONE truthful description of `mem_search`.
 *
 * Both mem_search definitions (`definitions/search.ts` and `tool-definitions.ts`)
 * import this constant, so the description cannot drift from the shipped
 * behaviour. SA4E-459 Wave A: the hybrid 3-leg RRF path is controlled by the
 * setting `kbRag.hybridSearchEnabled` (backend admin config screen, hot-reload,
 * no restart; env KB_HYBRID_SEARCH_ENABLED=1/0 overrides and locks it). The
 * shipped default is OFF: the A5 default-on gate is not fully green
 * (documents/SA4E-461/OPEN-DECISION-HYBRID-FLAG.md).
 */
export const MEM_SEARCH_DESCRIPTION =
  'Search local workspace memory. Default: lexical FTS (BM25) + composite scoring with Pega graph fallback. '
  + 'When the setting kbRag.hybridSearchEnabled is on (backend admin config screen, default off; env KB_HYBRID_SEARCH_ENABLED=1/0 overrides it): '
  + 'hybrid RRF retrieval across BM25 + vector + graph legs (RRF_K=60, composite score preserved), '
  + 'fail-closed project/scope filters, source-labelled packaged context, and a degraded flag (lexical-only, with a warning log) when the vector leg or the query embedding fails. '
  + 'Missing project context => PROJECT_CONTEXT_REQUIRED error (never a silent empty result).';
