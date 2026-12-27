/**
 * SA4E-472 — sync of the gate settings from the backend admin config screen. The extension holds no
 * copy of the flag: it reads `kbRag.selfRag*` from GET /api/admin/config (same auth headers as the
 * /api/engine clients) and caches the answer for CACHE_TTL_MS. Any failure resolves to the safe
 * default (gate OFF = every question retrieves as before) and is logged as a warning.
 */
import { logger } from '../../../logger';
import { buildEngineAuthHeaders, type EngineSessionClientConfig } from '../../../pi-agent/engine-session-client';
import {
  DEFAULT_RETRIEVAL_GATE_CONFIG, KbRagGateResponseSchema, type RetrievalGateConfig,
} from '../../../pi-agent/models/RetrievalGate';

const CACHE_TTL_MS = 30_000; // admin changes apply within 30 s, no extension restart
const FETCH_TIMEOUT_MS = 3_000;

/** Supplies the effective gate settings. */
export interface IGateSettingsSource {
  get(): Promise<RetrievalGateConfig>;
}

export class AdminConfigGateSettingsSource implements IGateSettingsSource {
  private cached: { at: number; value: RetrievalGateConfig } | null = null;

  constructor(private readonly client: EngineSessionClientConfig, private readonly now: () => number = Date.now) {}

  async get(): Promise<RetrievalGateConfig> {
    if (this.cached && this.now() - this.cached.at < CACHE_TTL_MS) return this.cached.value;
    const value = await this.fetchSettings();
    this.cached = { at: this.now(), value };
    return value;
  }

  private async fetchSettings(): Promise<RetrievalGateConfig> {
    const fetchImpl = this.client.fetchFn ?? globalThis.fetch;
    try {
      const headers = await buildEngineAuthHeaders(this.client);
      const res = await fetchImpl(`${this.client.baseUrl.replace(/\/+$/, '')}/api/admin/config`, {
        headers, signal: AbortSignal.timeout(this.client.timeoutMs ?? FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`admin config HTTP ${res.status}`);
      return toGateConfig(await res.json());
    } catch (err) {
      logger.warn('Self-RAG gate settings unavailable, gate stays off', { error: (err as Error).message });
      return DEFAULT_RETRIEVAL_GATE_CONFIG;
    }
  }
}

/** Validate the payload (zod safeParse) and map the backend keys to the gate config. */
export function toGateConfig(payload: unknown): RetrievalGateConfig {
  const parsed = KbRagGateResponseSchema.safeParse(payload);
  if (!parsed.success) throw new Error('admin config payload has no valid kbRag.selfRag* settings');
  const k = parsed.data.config.kbRag;
  return {
    enabled: k.selfRagEnabled, retrieveThreshold: k.selfRagRetrieveThreshold,
    segmentRelevanceThreshold: k.selfRagSegmentThreshold, maxRetryRounds: k.selfRagMaxRetryRounds,
    retryTokenBudget: k.selfRagRetryTokenBudget, graderTimeoutMs: k.selfRagGraderTimeoutMs,
  };
}
