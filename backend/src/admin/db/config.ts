/**
 * admin/db/config.ts — Configuration change history tracking.
 * SA4E-50: All functions are async; use getDbAdapter() for multi-DB support.
 */

import { getDbAdapter } from './core.js';
import { maskSecret, isSecretConfigKey } from '../sanitize.js';

export interface ConfigChange {
  id: number;
  section: string;
  key: string;
  oldValue: string | null;
  newValue: string;
  changedBy: string;
  changedAt: string;
  requiresRestart: boolean;
}

/** Map raw DB row to typed ConfigChange. SA4E-338 S4 (D-SEC-06): secret rows are masked on read. */
function rowToConfigChange(r: any): ConfigChange {
  const secret = isSecretConfigKey(r.section, r.key);
  return {
    id: r.id,
    section: r.section,
    key: r.key,
    oldValue: secret ? maskSecret(r.old_value) : r.old_value,
    newValue: secret ? maskSecret(r.new_value) : r.new_value,
    changedBy: r.changed_by,
    changedAt: r.changed_at,
    requiresRestart: !!r.requires_restart,
  };
}

/**
 * Record a configuration change and prune old records keeping the latest 50.
 */
export async function recordConfigChange(
  section: string,
  key: string,
  oldValue: string | null,
  newValue: string,
  changedBy: string,
  requiresRestart: boolean,
): Promise<void> {
  const adapter = getDbAdapter();
  await adapter.runAsync(
    `INSERT INTO config_changes (section, key, old_value, new_value, changed_by, changed_at, requires_restart)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [section, key, oldValue, newValue, changedBy, new Date().toISOString(), requiresRestart ? 1 : 0],
  );
  // Prune: keep the most recent 50 entries AND the latest row per (section,key), because
  // getLatestConfigValue() reads persisted settings (e.g. kbRag flags) from this table.
  await adapter.runAsync(
    `DELETE FROM config_changes WHERE id NOT IN (
       SELECT id FROM config_changes ORDER BY changed_at DESC LIMIT 50
     ) AND id NOT IN (SELECT MAX(id) FROM config_changes GROUP BY section, key)`,
  );
}

/**
 * Retrieve recent configuration change history.
 * @param limit - Max entries (default 10)
 */
export async function getConfigChanges(limit = 10): Promise<ConfigChange[]> {
  // Fail-safe: if the config_changes table is not ready yet (e.g. right after
  // switching to a freshly-provisioned Postgres engine before migrations run),
  // return an empty history instead of throwing. Throwing here would bubble up
  // through GET /api/admin/config and blank out the ENTIRE config page
  // (LLM / taskWorker / auth sections all disappear, leaving only Database).
  // Mirrors the resilient pattern used by getLatestConfigValue/loadPersistedLLMConfig.
  try {
    const adapter = getDbAdapter();
    const rows = await adapter.allAsync<any>(
      'SELECT * FROM config_changes ORDER BY changed_at DESC LIMIT ?', [limit],
    );
    return rows.map(rowToConfigChange);
  } catch {
    return [];
  }
}

/**
 * Load the latest persisted value for a specific section.key from config_changes.
 * Returns undefined if no override has been saved yet.
 * Used by LLMInitializer to read Admin UI config instead of relying solely on env vars.
 */
export async function getLatestConfigValue(section: string, key: string): Promise<string | undefined> {
  try {
    const adapter = getDbAdapter();
    const row = await adapter.getAsync<any>(
      `SELECT new_value FROM config_changes WHERE section = ? AND key = ? ORDER BY changed_at DESC LIMIT 1`,
      [section, key],
    );
    return row?.new_value ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Load all LLM config overrides saved via Admin UI.
 * Returns partial config — only keys explicitly saved by user.
 * Callers should merge with env var defaults for missing keys.
 */
export async function loadPersistedLLMConfig(): Promise<Partial<{
  provider: string;
  model: string;
  baseUrl: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  tagAnalysisEnabled: boolean;
  tagConfidenceThreshold: number;
}>> {
  const keys = ['provider', 'model', 'baseUrl', 'apiKey', 'temperature', 'maxTokens', 'tagAnalysisEnabled', 'tagConfidenceThreshold'];
  const result: Record<string, any> = {};
  for (const key of keys) {
    const val = await getLatestConfigValue('llm', key);
    if (val !== undefined) {
      if (key === 'temperature' || key === 'tagConfidenceThreshold') {
        const n = parseFloat(val);
        if (!isNaN(n)) result[key] = n;
      } else if (key === 'maxTokens') {
        const n = parseInt(val, 10);
        if (!isNaN(n)) result[key] = n;
      } else if (key === 'tagAnalysisEnabled') {
        result[key] = val !== 'false';
      } else {
        result[key] = val;
      }
    }
  }
  return result;
}
