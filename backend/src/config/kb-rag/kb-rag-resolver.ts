/**
 * SA4E-459 Wave A — resolves kbRag settings with precedence
 * env (set and valid) > persisted admin value > schema default.
 * Never throws: an invalid env/persisted value is warned about and skipped.
 */
import { KB_RAG_KEYS, zodFor } from './kb-rag-schema.js';
import type {
  KbRagMetaEntry, KbRagPersisted, KbRagResolution, KbRagSettingDef, KbRagSettings, KbRagValue,
} from './models/KbRagSetting.js';

/** Warning sink (defaults to console.warn; the server passes its pino logger). */
export type KbRagWarn = (msg: string) => void;

/** Parse a raw string with the definition's zod schema; undefined when empty or invalid. */
function parseRaw(def: KbRagSettingDef, raw: string | undefined): KbRagValue | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const r = zodFor(def).safeParse(raw);
  return r.success ? (r.data as KbRagValue) : undefined;
}

function resolveOne(
  def: KbRagSettingDef, env: NodeJS.ProcessEnv, persisted: KbRagPersisted, warn: KbRagWarn,
): { value: KbRagValue; meta: KbRagMetaEntry } {
  const base = { requiresRestart: def.requiresRestart, envVar: def.envVar, defaultValue: def.defaultValue, description: def.description };
  const envRaw = env[def.envVar];
  const fromEnv = parseRaw(def, envRaw);
  if (envRaw !== undefined && envRaw.trim() !== '' && fromEnv === undefined) {
    warn(`[kbRag] ignoring invalid ${def.envVar}="${envRaw}" (expected )`);
  }
  if (fromEnv !== undefined) return { value: fromEnv, meta: { ...base, source: 'env', locked: true } };
  const fromAdmin = parseRaw(def, persisted[def.key]);
  if (fromAdmin !== undefined) return { value: fromAdmin, meta: { ...base, source: 'admin', locked: false } };
  return { value: def.defaultValue, meta: { ...base, source: 'default', locked: false } };
}

/** Resolve every kbRag setting. */
export function resolveKbRag(
  env: NodeJS.ProcessEnv, persisted: KbRagPersisted, warn: KbRagWarn = (m) => console.warn(m),
): KbRagResolution {
  const values: Record<string, KbRagValue> = {};
  const meta: Record<string, KbRagMetaEntry> = {};
  for (const def of KB_RAG_KEYS) {
    const r = resolveOne(def, env, persisted, warn);
    values[def.key] = r.value;
    meta[def.key] = r.meta;
  }
  return { values: values as unknown as KbRagSettings, meta: meta as KbRagResolution['meta'] };
}
