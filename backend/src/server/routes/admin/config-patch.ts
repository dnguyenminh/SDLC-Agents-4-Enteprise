/** PATCH /api/admin/config/:section/:key handler (BR-18 extraction from config.ts). */
import type { Context } from 'hono';
import { recordConfigChange, recordAudit } from '../../../admin/admin-db.js';
import { maskSecret, isSecretConfigKey } from '../../../admin/sanitize.js';
import type { AdminContext } from './context.js';
import { bus, Events } from '../../../shared/EventBus.js';
import { authRuntimeOverrides } from '../../../config/EntraConfig.js';
import { getEffectiveConfig } from './config-effective.js';
import { checkKbRagPatch, requireKbRagKeyPermission } from './config-kbrag.js';

interface AuthedUser { userId: string; username: string }

export async function handleConfigPatch(c: Context, ctx: AdminContext, user: AuthedUser): Promise<Response> {
  const section = c.req.param('section') as string;
  const key = c.req.param('key') as string;
  const { value } = await c.req.json();
  if (value === undefined || value === null) return c.json({ error: 'value is required' }, 400);
  const config = await getEffectiveConfig(ctx);
  if (!config[section]) return c.json({ error: `Section "${section}" not found` }, 404);
  if (!(key in config[section])) return c.json({ error: `Key "${key}" not found in section "${section}"` }, 404);
  const denied = section === 'kbRag' ? await requireKbRagKeyPermission(c, ctx, user.userId, key) : null;
  if (denied) return denied;
  const checked = validatePatchValue(section, key, value, c);
  if (checked instanceof Response) return checked;
  const storedValue = checked.value;
  const oldValue = JSON.stringify(config[section][key]);
  const newValue = typeof storedValue === 'string' ? storedValue : JSON.stringify(storedValue);
  const requiresRestart = (ctx.RESTART_REQUIRED_KEYS[section] || []).includes(key);
  // SA4E-338 S4 (D-SEC-06): audit entries never carry secrets in plaintext.
  const secret = isSecretConfigKey(section, key);
  if (!ctx.configOverrides[section]) ctx.configOverrides[section] = {};
  ctx.configOverrides[section][key] = storedValue;
  await recordConfigChange(section, key, oldValue, newValue, user.username, requiresRestart);
  await recordAudit(user.userId, user.username, 'CONFIG_CHANGE', 'config', `${section}.${key}`, JSON.stringify({
    oldValue: secret ? maskSecret(oldValue) : oldValue,
    newValue: secret ? maskSecret(newValue) : newValue,
    requiresRestart,
  }));
  await emitSectionEvents(section, key, storedValue);
  // Echo never returns a submitted secret in plaintext (D-SEC-06).
  return c.json({ success: true, requiresRestart, section, key, value: secret ? maskSecret(newValue) : value });
}

/** Validate auth section keys (GUID / URL shapes) — returns 400 response or null. */
function validateAuthKey(section: string, key: string, value: unknown, c: Context): Response | null {
  if (section !== 'auth') return null;
  if (key === 'ssoEnabled') {
    if (typeof value !== 'boolean' && value !== 'true' && value !== 'false') {
      return c.json({ error: 'ssoEnabled must be true/false' }, 400);
    }
  }
  if (key === 'entraTenantId' || key === 'entraClientId') {
    if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(String(value))) {
      return c.json({ error: `${key} must be a valid GUID` }, 400);
    }
  }
  if (key === 'entraRedirectUri') {
    try { new URL(String(value)); } catch { return c.json({ error: 'entraRedirectUri must be a valid URL' }, 400); }
  }
  if (key === 'ssoAllowedRedirects') {
    const parts = String(value).split(',').map(s => s.trim()).filter(Boolean);
    for (const p of parts) { try { new URL(p); } catch { return c.json({ error: `ssoAllowedRedirects contains invalid URL: ${p}` }, 400); } }
  }
  return null;
}

/**
 * Validate a PATCH value per section: auth shapes, kbRag zod + env lock.
 * @returns the value to store, or the 4xx response to return.
 */
function validatePatchValue(section: string, key: string, value: unknown, c: Context): Response | { value: unknown } {
  const invalid = validateAuthKey(section, key, value, c);
  if (invalid) return invalid;
  if (section === 'kbRagStatus') return c.json({ error: 'kbRagStatus rows are read-only' }, 400);
  if (section !== 'kbRag') return { value };
  const chk = checkKbRagPatch(key, value);
  return chk.ok ? { value: chk.value } : c.json(chk.body, chk.status);
}
/** Hot-reload events per section (no restart): llm re-init, taskWorker, rate/index caps, SA4E-459 kbRag store. */
const SECTION_EVENTS: Record<string, string> = {
  llm: Events.LLM_CONFIG_CHANGED,
  taskWorker: Events.TASK_WORKER_CONFIG_CHANGED,
  rateLimit: Events.RATE_LIMIT_CONFIG_CHANGED,
  indexLimit: Events.INDEX_LIMIT_CONFIG_CHANGED,
  kbRag: Events.KB_RAG_CONFIG_CHANGED,
};
/** Notify runtime consumers about the changed section (hot-reload, no restart). */
async function emitSectionEvents(section: string, key: string, value: unknown): Promise<void> {
  const event = SECTION_EVENTS[section];
  if (event) await bus.emit(event, { section, key, value });
  if (section === 'auth') await emitAuthEvent(section, key, value);
}
/** Auth config changed: hot-reload the Entra verifier config. */
async function emitAuthEvent(section: string, key: string, value: unknown): Promise<void> {
  {
    const envKeyMap: Record<string, string> = {
      ssoEnabled: 'SSO_ENABLED',
      entraTenantId: 'ENTRA_TENANT_ID',
      entraClientId: 'ENTRA_CLIENT_ID',
      entraClientSecret: 'ENTRA_CLIENT_SECRET',
      entraRedirectUri: 'ENTRA_REDIRECT_URI',
      ssoAllowedRedirects: 'SSO_ALLOWED_REDIRECTS',
    };
    const envKey = envKeyMap[key];
    if (envKey) {
      authRuntimeOverrides.set(envKey, String(value));
    }
    await bus.emit(Events.AUTH_CONFIG_CHANGED, { section, key, value });
  }
}
