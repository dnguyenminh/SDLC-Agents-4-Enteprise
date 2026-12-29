/**
 * SA4E-445 — the FAILURE surface of the dispatch loop: the curated reason that
 * crosses tabs (SEC-04), the governance classification and the failure marker
 * in the pair thread.
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import { logger } from '../../logger.js';
import { CURATED_FALLBACK_REASON, PEER_MESSAGES, peerError } from './errors.js';
import { classifyFailure, categorySummary, retryGuidance, type WorkerFailureCategory } from './failure-category.js';
import type { PeerBus } from './bus.js';
import { recordFailureMarker } from './dispatch-thread.js';

/** AC5: governance rejection → PEER_007 (verbatim reason); other → PEER_003. */
export function failTask(bus: PeerBus, taskId: string, tabId: string, err: unknown): void {
  const raw = err instanceof Error ? err.message : String(err);
  const category = classifyFailure(raw);
  const reason = curateReason(raw, category);
  const details: Record<string, unknown> = { tabId, failureCategory: category, retryGuidance: retryGuidance(category) };
  const error = isGovernanceRejection(raw)
    ? peerError('PEER_007', PEER_MESSAGES.PEER_007(tabId, reason), details)
    : peerError('PEER_003', PEER_MESSAGES.PEER_003(tabId, reason), details);
  // Fix 2 (SA4E-369 review): a one-shot failure event log has no duration —
  // Date.now() as `durationMs` was meaningless; it is a terminal timestamp.
  logger.warn('peer task failed', {
    taskId,
    code: error.code,
    tabId,
    failureCategory: category,
    rawPreview: redactRawForLog(raw),
    endedAt: new Date().toISOString(),
  });
  bus.deps.tasks.setFailed(taskId, error);
  recordFailureMarker(bus, taskId, tabId, error.code);
  // AC4: the receiving tab's transcript shows the failed turn (curated copy
  // only — the same error surface the sender sees, never raw internals).
  bus.emit('peer:turn-settled', { tabId, taskId, ok: false, error: { code: error.code, message: error.message } });
}

/**
 * SEC-04: raw internals (paths, stacks) never cross tabs — curated surface.
 * SA4E-445 Bug #3: the CATEGORY is always safe to expose (fixed vocabulary,
 * no paths/credentials) and is prepended so the coordinator can decide
 * whether/how to retry instead of guessing from a generic message.
 */
function curateReason(raw: string, category: WorkerFailureCategory): string {
  const overflow = extractContextOverflow(raw);
  if (overflow) return `CONTEXT_OVERFLOW — ${overflow}`;
  const compact = raw.split('\n')[0] ?? '';
  const internal = compact.includes('/') || compact.includes('\\') || compact.length > 160
    || SECRET_PATTERNS.some((pattern) => pattern.test(compact)); // PEN-6a fix
  const safe = internal ? CURATED_FALLBACK_REASON : compact;
  // Always append `safe`: for internal lines it is the fallback (the caller
  // still sees WHY it was curated), for benign lines the verbatim reason.
  // Dropping it left `safe` dead and lost CURATED_FALLBACK_REASON (PEN-6b).
  return `${category} — ${categorySummary(category)} (${safe})`;
}

/**
 * SA4E-445: provider context-overflow 400 → "exceed_context_size_error: 18515 > 16384".
 * Only the error code and two integers are emitted (rebuilt, never copied from
 * the raw text), so no path/credential in the provider message can leak.
 */
function extractContextOverflow(raw: string): string | undefined {
  if (!/exceed_context_size_error/.test(raw)) return undefined;
  const prompt = /n_prompt_tokens"?\s*:\s*(\d+)/.exec(raw)?.[1] ?? /request \((\d+) tokens\)/.exec(raw)?.[1];
  const ctx = /n_ctx"?\s*:\s*(\d+)/.exec(raw)?.[1] ?? /context size \((\d+) tokens\)/.exec(raw)?.[1];
  return prompt && ctx ? `exceed_context_size_error: ${prompt} > ${ctx}` : 'exceed_context_size_error';
}

/**
 * PEN-6a fix (SEC-04, review batch SA4E-369): credential-shaped text in a raw
 * error first line is exactly the same user, but it must never traverse tabs.
 * Any match ⇒ the whole reason degrades to CURATED_FALLBACK_REASON.
 * `token`-family words use word boundaries so benign governance copy
 * ("PI_BUDGET_EXCEEDED tokens 200000 > 150000") keeps its verbatim reason.
 */
const SECRET_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9]{8,}/, // provider-style API keys ("sk-…")
  /api[\s_-]?key/i, // "api key", "api_key", "API-KEY", "apikey"
  /\btoken\b/i,
  /\bpassword\b/i,
  /\bbearer\b/i,
  /\bauthorization\b/i,
  /\bsecret\b/i,
  /[0-9a-fA-F]{32,}/, // hex material ≥32 chars (digests / hashed credentials)
];

function redactRawForLog(raw: string): string {
  const firstLine = (raw.split('\n')[0] ?? '').slice(0, 300);
  if (SECRET_PATTERNS.some((p) => p.test(firstLine))) return '[REDACTED — matched SECRET_PATTERNS]';
  return firstLine;
}

/** Governance-shaped rejections carry allowlisted PI_* / governance prefixes or circuit-breaker trips. */
function isGovernanceRejection(raw: string): boolean {
  if (raw.startsWith('PI_') || raw.includes('governance') || raw.includes('budget')) return true;
  // SA4E-445 Bug #3: circuit-breaker trips are governance rejections too —
  // they must surface as PEER_007 (not PEER_003) so the coordinator sees
  // the category and can change strategy before retrying.
  const cat = classifyFailure(raw);
  return cat.startsWith('CIRCUIT_BREAKER_') || cat === 'CONTEXT_OVERFLOW';
}
