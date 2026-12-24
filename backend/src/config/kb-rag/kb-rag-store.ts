/**
 * SA4E-459 Wave A — synchronous in-memory store for kbRag settings.
 * The hot path (mem_search) is sync, so DB values are loaded once at startup
 * (loadKbRagFromDb) and updated on KB_RAG_CONFIG_CHANGED (applyKbRagChange).
 * Env is re-read on every recompute so the env > admin > default precedence holds.
 */
import { bus, Events } from '../../shared/EventBus.js';
import { KB_RAG_KEYS } from './kb-rag-schema.js';
import { resolveKbRag } from './kb-rag-resolver.js';
import type { KbRagPersisted, KbRagResolution, KbRagSettings } from './models/KbRagSetting.js';

let persisted: KbRagPersisted = {};
let current: KbRagResolution | null = null;
let subscribed = false;

function recompute(): KbRagResolution {
  current = resolveKbRag(process.env, persisted);
  return current;
}

/** Effective settings (sync, safe on hot paths). */
export function getKbRag(): KbRagSettings {
  return (current ?? recompute()).values;
}

/** Effective settings with source/locked/restart metadata for the admin screen. */
export function getKbRagResolution(): KbRagResolution {
  return recompute();
}

/** Replace the persisted layer (startup load). */
export function setKbRagPersisted(next: KbRagPersisted): void {
  persisted = { ...next };
  recompute();
}

/** Apply one admin change (value '' / undefined clears the override). */
export function applyKbRagChange(key: string, value: unknown): void {
  const raw = value === undefined || value === null ? undefined : String(value);
  persisted = { ...persisted, [key]: raw === '' ? undefined : raw };
  recompute();
}

/**
 * Load persisted values using the supplied reader (admin DB `getLatestConfigValue`).
 * DB failures propagate to the caller (startup logs them) — no silent fallback.
 */
export async function loadKbRagFromDb(read: (section: string, key: string) => Promise<string | undefined>): Promise<void> {
  const next: KbRagPersisted = {};
  for (const def of KB_RAG_KEYS) next[def.key] = await read('kbRag', def.key);
  setKbRagPersisted(next);
}

/** Subscribe the store to admin config changes (idempotent). */
export function subscribeKbRagStore(): void {
  if (subscribed) return;
  subscribed = true;
  bus.on(Events.KB_RAG_CONFIG_CHANGED, (p: { key: string; value: unknown }) => applyKbRagChange(p.key, p.value));
}

/** Test helper: set persisted-layer values directly (no DB). */
export function setKbRagForTest(values: KbRagPersisted | null): void {
  persisted = values ?? {};
  current = null;
}
