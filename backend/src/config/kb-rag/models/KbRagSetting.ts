/** SA4E-459 — models for the `kbRag` admin config section. */
/** Where the effective value of a setting came from (precedence env > admin > default). */
export type KbRagSource = 'env' | 'admin' | 'default';
/** Value kinds an admin setting can hold. */
export type KbRagValue = boolean | number | string;
/** Static definition of one editable kbRag setting. */
export interface KbRagSettingDef {
  key: string;
  /** Environment variable that overrides the admin value (and locks the key in the screen). */
  envVar: string;
  type: 'boolean' | 'integer' | 'number' | 'string';
  defaultValue: KbRagValue;
  /** Inclusive bounds for integer/number settings. */
  min?: number;
  max?: number;
  requiresRestart: boolean;
  description: string;
}
/** Effective values of every kbRag setting. */
export interface KbRagSettings {
  hybridSearchEnabled: boolean;
  /** SA4E-469 cross-encoder reranker. */
  rerankerEnabled: boolean;
  rerankerModelId: string;
  rerankerTopIn: number;
  rerankerTopOut: number;
  rerankerTimeoutMs: number;
  rerankerCacheTtlSec: number;
  /** SA4E-470 corrective RAG. */
  cragEnabled: boolean;
  cragThreshold: number;
  cragMaxRounds: number;
  cragTokenBudget: number;
  /** SA4E-471 KB doc-graph. */
  docGraphEnabled: boolean;
  docGraphMaxDepth: number;
  docGraphNodeCap: number;
  /** SA4E-472 Self-RAG retrieval gate. */
  selfRagEnabled: boolean;
  selfRagRetrieveThreshold: number;
  selfRagSegmentThreshold: number;
  selfRagMaxRetryRounds: number;
  selfRagRetryTokenBudget: number;
  selfRagGraderTimeoutMs: number;
  /** SA4E-474 self-learning loop. */
  selfLearningEnabled: boolean;
  selfLearningCooldownDays: number;
  selfLearningJunkQualityFloor: number;
  selfLearningMinSummaryChars: number;
  /** SA4E-473 multimodal ingest. */
  multimodalMaxBytes: number;
  multimodalConvertTimeoutMs: number;
  multimodalOcrMinChars: number;
  multimodalVlmEnabled: boolean;
  /** SA4E-479 admin Migrations console: allow apply on the production database. */
  allowUiProdMigrations: boolean;
  /** SA4E-478 web ingest. */
  webIngestEnabled: boolean;
  webIngestAllowlist: string;
  webIngestMaxBytes: number;
  webIngestTimeoutMs: number;
  webIngestMaxRedirects: number;
  webIngestRetries: number;
  webIngestMassInsertMax: number;
}
/** Per-key resolution metadata shown by the admin screen. */
export interface KbRagMetaEntry {
  source: KbRagSource;
  /** true when env wins: the key is read-only in the screen. */
  locked: boolean;
  requiresRestart: boolean;
  envVar: string;
  defaultValue: KbRagValue;
  description: string;
}
/** Persisted (admin screen) raw values keyed by setting key; strings as stored in config_changes. */
export type KbRagPersisted = Record<string, string | undefined>;
/** Result of resolving every setting. */
export interface KbRagResolution {
  values: KbRagSettings;
  meta: Record<keyof KbRagSettings, KbRagMetaEntry>;
}
