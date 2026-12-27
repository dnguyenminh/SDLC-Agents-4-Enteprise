/**
 * Non-blocking `LESSON_LEARNED` KB Pre-warm Cache.
 * Fires ONE background `mem_search` at session init and exposes a synchronous
 * `0ms` getter for Turn 0 so the agent avoids paying an ~8s sync search every turn.
 * Payload is strictly bounded by `floor(cEff * policy.kbPreBudgetRatio * usable)`.
 */
import {
  deriveBudgetSnapshot,
  resolveBudgetPolicy,
  type BudgetPolicy,
} from '../../pi-agent/parametric-budget.js';

export type LessonSearchFn = (query: string, signal: AbortSignal) => Promise<string>;

export interface KbLessonPrewarmOptions {
  nCtx: number;
  maxTokens?: number;
  cEff?: number;
  query?: string;
  timeoutMs?: number;
  policy?: Partial<BudgetPolicy>;
}

const DEFAULT_PREWARM_QUERY = 'LESSON_LEARNED workflow conventions tool usage';
const DEFAULT_PREWARM_TIMEOUT_MS = 8_000;

const cache = new Map<string, string>();
const inFlight = new Map<string, Promise<void>>();

/** Compute parametric max chars for the pre-warmed lesson block. */
export function resolveKbPrewarmMaxChars(opts: KbLessonPrewarmOptions): number {
  const snap = deriveBudgetSnapshot({
    nCtx: opts.nCtx,
    maxTokens: opts.maxTokens,
    cEff: opts.cEff,
    policy: opts.policy,
  });
  const policy = resolveBudgetPolicy(opts.policy);
  return Math.max(0, Math.floor(snap.cEff * policy.kbPreBudgetRatio * snap.usable));
}

function truncateClean(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (!trimmed || maxChars <= 0) return '';
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars).trimEnd()}…`;
}

/**
 * Start a non-blocking background pre-warm for `sessionKey`.
 * Fail-open: errors or timeouts silently leave the cache empty.
 */
export function startKbLessonPrewarm(
  sessionKey: string,
  searchFn: LessonSearchFn,
  opts: KbLessonPrewarmOptions,
): Promise<void> {
  if (!sessionKey) return Promise.resolve();
  const existing = inFlight.get(sessionKey);
  if (existing) return existing;
  const maxChars = resolveKbPrewarmMaxChars(opts);
  if (maxChars <= 0) return Promise.resolve();
  const timeoutMs = opts.timeoutMs ?? DEFAULT_PREWARM_TIMEOUT_MS;
  const controller = new AbortController();
  const query = opts.query ?? DEFAULT_PREWARM_QUERY;

  const task = (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<string>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve('');
        }, timeoutMs);
      });
      const raw = await Promise.race([
        searchFn(query, controller.signal).catch(() => ''),
        timeoutPromise,
      ]);
      const bounded = truncateClean(typeof raw === 'string' ? raw : '', maxChars);
      if (bounded) cache.set(sessionKey, bounded);
    } catch {
      // fail-open
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      inFlight.delete(sessionKey);
    }
  })();

  inFlight.set(sessionKey, task);
  return task;
}

/** Synchronous 0ms getter for Turn 0 prompt injection. */
export function getPrewarmedLessons(sessionKey: string): string {
  return cache.get(sessionKey) ?? '';
}

/** Clear cached lessons when a session ends. */
export function clearPrewarmedLessons(sessionKey: string): void {
  cache.delete(sessionKey);
  inFlight.delete(sessionKey);
}
