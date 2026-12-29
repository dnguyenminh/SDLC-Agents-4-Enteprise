/**
 * SA4E-459 — zod schema + key table for the `kbRag` admin config section.
 * Every flag/number of the KB RAG features (hybrid, reranker, CRAG, doc-graph) lives here
 * so the backend admin config screen exposes all of them (one table = one source of truth).
 */
import { z } from 'zod';
import type { KbRagSettingDef, KbRagValue } from './models/KbRagSetting.js';
/**
 * Accepts a boolean or the strings 1/true/0/false (case-insensitive) and
 * normalises to boolean. Anything else fails validation.
 */
export const KbBooleanSchema = z.union([z.boolean(), z.string()]).transform((v, ctx) => {
  if (typeof v === 'boolean') return v;
  const s = v.trim().toLowerCase();
  if (s === '1' || s === 'true') return true;
  if (s === '0' || s === 'false') return false;
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'must be true/false (or 1/0)' });
  return z.NEVER;
});
/** Shipped default of hybrid search. Decided by the A5 gate: ON (the gate is green; legacy DB degrades to lexical-only), see documents/SA4E-461/OPEN-DECISION-HYBRID-FLAG.md. */
export const HYBRID_SEARCH_DEFAULT = true;
const flag = (key: string, envVar: string, defaultValue: boolean, description: string): KbRagSettingDef =>
  ({ key, envVar, type: 'boolean', defaultValue, requiresRestart: false, description });
const int = (key: string, envVar: string, defaultValue: number, min: number, max: number, description: string): KbRagSettingDef =>
  ({ key, envVar, type: 'integer', defaultValue, min, max, requiresRestart: false, description });
/**
 * SA4E-469 default cross-encoder: multilingual (the KB is Vietnamese). The English ms-marco MiniLM lowered
 * NDCG@10 on the Vietnamese fixture (documents/SA4E-469/evidence/rerank-eval.*.json); this one met all targets.
 */
export const RERANKER_DEFAULT_MODEL = 'onnx-community/bge-reranker-v2-m3-ONNX';
/** Definition table of the editable kbRag settings. */
export const KB_RAG_KEYS: readonly KbRagSettingDef[] = [
  flag('hybridSearchEnabled', 'KB_HYBRID_SEARCH_ENABLED', HYBRID_SEARCH_DEFAULT,
    'mem_search hybrid retrieval (BM25 + vector + graph fused by RRF). Default ON. Off = legacy FTS + composite. On a DB without the chunk store (migrations 010/020) it degrades to lexical-only with a warning.'),
  flag('rerankerEnabled', 'KB_RERANKER_ENABLED', false,
    'SA4E-469: cross-encoder rerank of the RRF top-N (hybrid path only). Missing model = plain RRF + warning.'),
  { key: 'rerankerModelId', envVar: 'KB_RERANKER_MODEL', type: 'string', defaultValue: RERANKER_DEFAULT_MODEL,
    requiresRestart: true, description: 'SA4E-469: ONNX cross-encoder model id in the models cache (restart to reload).' },
  int('rerankerTopIn', 'KB_RERANKER_TOP_IN', 50, 1, 200, 'SA4E-469: RRF candidates fed to the cross-encoder.'),
  int('rerankerTopOut', 'KB_RERANKER_TOP_OUT', 10, 1, 100, 'SA4E-469: results kept after reranking.'),
  int('rerankerTimeoutMs', 'KB_RERANKER_TIMEOUT_MS', 3000, 50, 60000, 'SA4E-469: rerank deadline; on timeout plain RRF order is returned.'),
  int('rerankerCacheTtlSec', 'KB_RERANKER_CACHE_TTL_SEC', 300, 0, 86400, 'SA4E-469: rerank result cache TTL (0 = no cache).'),
  flag('cragEnabled', 'KB_CRAG_ENABLED', true,
    'SA4E-470: corrective RAG (evaluate retrieval, rewrite query, fallback chain) for mem_search. Default ON.'),
  { key: 'cragThreshold', envVar: 'KB_CRAG_THRESHOLD', type: 'number', defaultValue: 0.35, min: 0, max: 1,
    requiresRestart: false, description: 'SA4E-470: minimum retrieval-evaluator score to accept results.' },
  int('cragMaxRounds', 'KB_CRAG_MAX_ROUNDS', 2, 0, 5, 'SA4E-470: max query-rewrite rounds.'),
  int('cragTokenBudget', 'KB_CRAG_TOKEN_BUDGET', 1200, 500, 20000, 'SA4E-470: LLM token budget for all rewrite rounds of one query.'),
  flag('docGraphEnabled', 'KB_DOC_GRAPH_ENABLED', false,
    'SA4E-471: multi-hop document-graph expansion of mem_search results (hybrid path).'),
  int('docGraphMaxDepth', 'KB_DOC_GRAPH_MAX_DEPTH', 2, 1, 3, 'SA4E-471: hop depth (ceiling 3).'),
  int('docGraphNodeCap', 'KB_DOC_GRAPH_NODE_CAP', 200, 1, 5000, 'SA4E-471: max nodes visited per expansion (warning on cut).'),
  flag('selfRagEnabled', 'KB_SELF_RAG_ENABLED', true,
    'SA4E-472: Self-RAG gate - grade whether a question needs retrieval before the tool loop (fail-open: grader error = retrieve). Default ON.'),
  { key: 'selfRagRetrieveThreshold', envVar: 'KB_SELF_RAG_RETRIEVE_THRESHOLD', type: 'number', defaultValue: 0.5, min: 0, max: 1,
    requiresRestart: false, description: 'SA4E-472: necessity score at or above which retrieval runs (below = skip).' },
  { key: 'selfRagSegmentThreshold', envVar: 'KB_SELF_RAG_SEGMENT_THRESHOLD', type: 'number', defaultValue: 0.6, min: 0, max: 1,
    requiresRestart: false, description: 'SA4E-472: per-segment relevance score below which a retrieved segment is dropped.' },
  int('selfRagMaxRetryRounds', 'KB_SELF_RAG_MAX_RETRY_ROUNDS', 2, 0, 5, 'SA4E-472: max query-rewrite retrieval rounds after a low score.'),
  int('selfRagRetryTokenBudget', 'KB_SELF_RAG_RETRY_TOKEN_BUDGET', 2000, 100, 20000, 'SA4E-472: token budget shared by all retry rounds of one question.'),
  int('selfRagGraderTimeoutMs', 'KB_SELF_RAG_GRADER_TIMEOUT_MS', 2000, 50, 30000, 'SA4E-472: grader deadline; on timeout the gate fails open (retrieve).'),
  flag('selfLearningEnabled', 'KB_SELF_LEARNING_ENABLED', true,
    'SA4E-474: after an answer or a mem_outcome, score the cited entries (quality_scores) and queue promotion candidates (kb_promotion_queue). Default ON.'),
  int('selfLearningCooldownDays', 'KB_SELF_LEARNING_COOLDOWN_DAYS', 30, 1, 365, 'SA4E-474: days a REJECTED promotion candidate is not re-proposed.'),
  int('selfLearningJunkQualityFloor', 'KB_SELF_LEARNING_JUNK_QUALITY_FLOOR', 20, 0, 100, 'SA4E-474: entries scored below this never enter the promotion queue.'),
  int('selfLearningMinSummaryChars', 'KB_SELF_LEARNING_MIN_SUMMARY_CHARS', 3, 1, 200, 'SA4E-474: entries with a shorter summary are junk and never enter the promotion queue.'),
  int('multimodalMaxBytes', 'KB_MULTIMODAL_MAX_BYTES', 20000000, 1024, 200000000, 'SA4E-473: max size of a binary file accepted by mem_ingest_file (larger = rejected with a reason).'),
  int('multimodalConvertTimeoutMs', 'KB_MULTIMODAL_CONVERT_TIMEOUT_MS', 30000, 1000, 300000, 'SA4E-473: deadline of one OCR/convert call (breach = explicit timeout, no entry).'),
  int('multimodalOcrMinChars', 'KB_MULTIMODAL_OCR_MIN_CHARS', 20, 1, 10000, 'SA4E-473: OCR text shorter than this counts as empty and triggers the VLM fallback.'),
  flag('multimodalVlmEnabled', 'KB_MULTIMODAL_VLM_ENABLED', true,
    'SA4E-473: allow the VLM fallback (provider from the llm section) when OCR is empty. No provider = status OCR_VLM_NOT_CONFIGURED, nothing is invented.'),
  flag('allowUiProdMigrations', 'KB_ALLOW_UI_PROD_MIGRATIONS', false,
    'SA4E-479: WARNING - allows the admin Migrations page to apply migrations on the PRODUCTION database (also needs a verified backup and the typed database name). Default OFF in production; dev/UAT behave as ON while this is not set explicitly. Changing it needs the RBAC_MANAGE permission.'),
  flag('webIngestEnabled', 'KB_WEB_INGEST_ENABLED', false,
    'SA4E-478: allow mem_ingest_url / POST /api/admin/kb/web-ingest (allowlisted domains only).'),
  { key: 'webIngestAllowlist', envVar: 'KB_WEB_INGEST_ALLOWLIST', type: 'string', defaultValue: '',
    requiresRestart: false, description: 'SA4E-478: comma-separated domains approved for web ingest (exact host or *.domain). Empty = every URL is rejected.' },
  int('webIngestMaxBytes', 'KB_WEB_INGEST_MAX_BYTES', 2000000, 1024, 50000000, 'SA4E-478: max response size of one page (larger = explicit failure, nothing ingested).'),
  int('webIngestTimeoutMs', 'KB_WEB_INGEST_TIMEOUT_MS', 10000, 500, 120000, 'SA4E-478: total deadline of one fetch attempt (timeout = explicit failure).'),
  int('webIngestMaxRedirects', 'KB_WEB_INGEST_MAX_REDIRECTS', 3, 0, 10, 'SA4E-478: bounded redirect chain; every hop is re-validated (allowlist + SSRF).'),
  int('webIngestRetries', 'KB_WEB_INGEST_RETRIES', 2, 0, 5, 'SA4E-478: retries with exponential backoff on network error / 5xx / 429.'),
  int('webIngestMassInsertMax', 'KB_WEB_INGEST_MASS_INSERT_MAX', 20, 1, 10000, 'SA4E-478: max pages ingested from one host per 10 minutes before mass-insert detection blocks and audits.'),
];
/** Settings schema (parsed output = effective values). */
export const KbRagSettingsSchema = z.object(Object.fromEntries(
  KB_RAG_KEYS.map((d) => [d.key, zodFor(d)]),
) as Record<string, z.ZodTypeAny>);
/** The zod schema validating one setting definition's value. */
export function zodFor(def: KbRagSettingDef): z.ZodTypeAny {
  if (def.type === 'boolean') return KbBooleanSchema;
  if (def.type === 'string') return z.string().trim().min(1, 'must not be empty').max(200);
  const base = z.coerce.number().finite();
  const num = def.type === 'integer' ? base.int('must be an integer') : base;
  return num.min(def.min ?? -Infinity, `must be >= ${def.min}`).max(def.max ?? Infinity, `must be <= ${def.max}`);
}
/** Look up a definition by key. */
export function findKbRagDef(key: string): KbRagSettingDef | undefined {
  return KB_RAG_KEYS.find((d) => d.key === key);
}
/** Validate one key/value pair. Returns the normalised value or an error message. */
export function validateKbRagValue(key: string, value: unknown): { ok: true; value: KbRagValue } | { ok: false; error: string } {
  const def = findKbRagDef(key);
  if (!def) return { ok: false, error: `Unknown kbRag key "${key}"` };
  if (value === '' || value === null || value === undefined) return { ok: false, error: `${key}: value required` };
  const parsed = zodFor(def).safeParse(value);
  if (!parsed.success) return { ok: false, error: `${key}: ${parsed.error.issues[0]?.message ?? 'invalid value'}` };
  return { ok: true, value: parsed.data as KbRagValue };
}
