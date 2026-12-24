/**
 * SA4E-459 Wave A — admin config glue for the `kbRag` section:
 * effective-config merge, PATCH validation (zod), reset, startup load.
 * Precedence env > admin > default is computed by config/kb-rag.
 */
import { getLatestConfigValue, recordConfigChange } from '../../../admin/admin-db.js';
import { KB_RAG_KEYS, validateKbRagValue } from '../../../config/kb-rag/kb-rag-schema.js';
import { getKbRagResolution, loadKbRagFromDb, subscribeKbRagStore } from '../../../config/kb-rag/kb-rag-store.js';
import type { KbRagValue } from '../../../config/kb-rag/models/KbRagSetting.js';
import { getDbAdapter } from '../../../admin/db/core.js';
import { isRerankerModelPresent } from '../../../modules/memory/rerank/CrossEncoderScorer.js';
import { getOcrProviderStatus } from '../../../modules/memory/ingest/multimodal/multimodal-runtime.js';
import { bus, Events } from '../../../shared/EventBus.js';

/** Load persisted kbRag values and subscribe to changes. Call after the admin DB is ready. */
export async function initKbRagConfig(): Promise<void> {
  subscribeKbRagStore();
  await loadKbRagFromDb(getLatestConfigValue);
}

/** Merge the effective kbRag values into the base config; returns the per-key meta. */
export function mergeKbRag(base: Record<string, Record<string, any>>): Record<string, unknown> {
  subscribeKbRagStore();
  const { values, meta } = getKbRagResolution();
  base.kbRag = { ...values };
  return meta;
}

/**
 * Read-only status rows shown next to the kbRag settings (not editable): the cross-encoder model is in the
 * cache (SA4E-469) and the number of doc-graph edges (SA4E-471).
 */
export async function mergeKbRagStatus(base: Record<string, Record<string, any>>): Promise<void> {
  const row = await getDbAdapter().getAsync<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM knowledge_graph_edges');
  base.kbRagStatus = {
    rerankerModelPresent: isRerankerModelPresent(getKbRagResolution().values.rerankerModelId),
    docGraphEdgeCount: Number(row?.cnt ?? 0),
    // SA4E-473: can OCR / VLM run now? (read-only; never faked)
    ocrProviderStatus: (await getOcrProviderStatus()).state,
  };
}
/** Validation outcome for a PATCH on the kbRag section. */
export type KbRagPatchCheck =
  | { ok: true; value: KbRagValue }
  | { ok: false; status: 400 | 409; body: Record<string, unknown> };

/** Validate a PATCH value (zod) and reject keys locked by an environment variable. */
export function checkKbRagPatch(key: string, value: unknown): KbRagPatchCheck {
  const parsed = validateKbRagValue(key, value);
  if (!parsed.ok) return { ok: false, status: 400, body: { error: parsed.error } };
  const meta = getKbRagResolution().meta as Record<string, { locked: boolean; envVar: string }>;
  if (meta[key]?.locked) {
    return {
      ok: false, status: 409,
      body: { error: 'LOCKED_BY_ENV', details: `${key} is set by environment variable ${meta[key].envVar}`, action: `Unset ${meta[key].envVar} to edit it here` },
    };
  }
  return { ok: true, value: parsed.value };
}

/** Reset all kbRag overrides: a '' history row clears each key (history stays auditable). */
export async function resetKbRag(changedBy: string): Promise<void> {
  const cur = getKbRagResolution();
  const metaAll = cur.meta as Record<string, { source: string }>;
  for (const def of KB_RAG_KEYS) {
    if (metaAll[def.key]?.source !== 'admin') continue; // nothing persisted to clear
    const old = String((cur.values as unknown as Record<string, unknown>)[def.key]);
    await recordConfigChange('kbRag', def.key, old, '', changedBy, def.requiresRestart);
    await bus.emit(Events.KB_RAG_CONFIG_CHANGED, { section: 'kbRag', key: def.key, value: '' });
  }
}
