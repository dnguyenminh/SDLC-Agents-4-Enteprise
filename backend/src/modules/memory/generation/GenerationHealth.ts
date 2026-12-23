/**
 * GenerationHealth — the §8.2 module health probe (SA4E-462).
 * `ready` only when the feature flag is on, migration v022 is applied and the
 * LLM provider answers. Otherwise `degraded` with a reason code. The LLM probe
 * result is cached for 30s so /health never hammers the provider.
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { LLMClient } from './LLMClient.js';
import type { GenerationConfig } from './types.js';

export interface GenerationHealth { status: 'ready' | 'degraded'; reason: string | null; }

const LLM_PROBE_TTL_MS = 30_000;

export class GenerationHealthProbe {
  private llmAvailability?: { at: number; available: boolean };

  constructor(
    private readonly db: DatabaseAdapter,
    private readonly llm: LLMClient | null,
    private readonly config: GenerationConfig,
    private readonly logger?: Logger,
  ) {}

  async probe(): Promise<GenerationHealth> {
    if (!this.config.enabled) return { status: 'degraded', reason: 'GENERATION_DISABLED' };
    if (!(await this.isMigrationApplied())) {
      return { status: 'degraded', reason: 'MIGRATION_V022_NOT_APPLIED' };
    }
    if (!(await this.cachedLlmAvailability())) {
      return { status: 'degraded', reason: 'LLM_UNAVAILABLE' };
    }
    return { status: 'ready', reason: null };
  }

  /** §10.1 — the ledger must carry the version 22 row. */
  private async isMigrationApplied(): Promise<boolean> {
    try {
      const row = await this.db.getAsync<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM kb_schema_ledger WHERE version = 22',
      );
      return Number(row?.cnt ?? 0) > 0;
    } catch (err) {
      this.logger?.debug({ err: err instanceof Error ? err.message : String(err) }, 'ledger probe failed');
      return false;
    }
  }

  private async cachedLlmAvailability(): Promise<boolean> {
    if (!this.llm) return false;
    const now = Date.now();
    if (this.llmAvailability && now - this.llmAvailability.at < LLM_PROBE_TTL_MS) {
      return this.llmAvailability.available;
    }
    const available = await this.llm.isAvailable();
    this.llmAvailability = { at: now, available };
    return available;
  }
}
