/**
 * SA4E-461 IC-49 (AC2.7/BR-W2-10) - the ONE truthful description of `mem_search`.
 *
 * Both mem_search definitions (`definitions/search.ts` and `tool-definitions.ts`)
 * import this constant, so the description cannot drift from the shipped
 * behaviour. SA4E-459 Wave A: the hybrid 3-leg RRF path is controlled by the
 * setting `kbRag.hybridSearchEnabled` (backend admin config screen, hot-reload,
 * no restart; env KB_HYBRID_SEARCH_ENABLED=1/0 overrides and locks it). The
 * shipped default is ON (SA4E-461, documents/SA4E-461/OPEN-DECISION-HYBRID-FLAG.md); a DB without the chunk store degrades to lexical-only with a warning.
 */
export const MEM_SEARCH_DESCRIPTION =
  'Search local workspace memory. Legacy mode (setting off): lexical FTS (BM25) + composite scoring with Pega graph fallback. '
  + 'Default (setting kbRag.hybridSearchEnabled is on; backend admin config screen, default on; env KB_HYBRID_SEARCH_ENABLED=1/0 overrides it): '
  + 'hybrid RRF retrieval across BM25 + vector + graph legs (RRF_K=60, composite score preserved), '
  + 'fail-closed project/scope filters, source-labelled packaged context, and a degraded flag (lexical-only, with a warning log) when the vector leg or the query embedding fails. '
  + 'On a database without the chunk store (migrations 010/020) it degrades to lexical-only text output prefixed with a HYBRID_CHUNK_SCHEMA_MISSING warning. '
  + 'Missing project context => PROJECT_CONTEXT_REQUIRED error (never a silent empty result).';
