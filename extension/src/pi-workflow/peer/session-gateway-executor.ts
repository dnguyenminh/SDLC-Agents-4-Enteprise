/**
 * SA4E-369/445 — the peer session executor: it narrows the REAL session host
 * to the peer seam, forwards the abort and retries ONCE after a self-heal
 * rebuild when the provider overflows.
 */
import { ensureSessionHost, evictSessionHost } from '../session-host/registry.js';
import { debugLog } from '../../debug-logger.js';
import { learnNewNCtx } from './session-gateway-state.js';
import {
  isTransientText, peer429DelayMs, transientTagOf, transientExhaustedError, PEER_MAX_429_RETRIES,
} from './peer-transient-policy.js';
import { isPeerStopped } from './peer-stop.js';
import { isPeerCancelled } from './peer-cancel.js';
import type { PeerSessionRequest, PeerSessionTurnExecutor } from './types.js';
import type { SessionHost, SessionHostLlm, SessionTurnOptions, SessionTurnResult } from '../session-host/types.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';

/** The turn call forwarded to the real session host. */
interface PeerTurnCall {
  text: string;
  opts?: SessionTurnOptions;
  onToolEvent?: (e: ToolLiveEvent) => void;
  onThinking?: (text: string) => void;
}

/** The peer-facing session executor (abort forwarding + self-heal retry). */
export class PeerSessionExecutor implements PeerSessionTurnExecutor {
  private host: SessionHost;
  /**
   * SA4E-445 live `9b9af7b5` (P0) — the window the CURRENT host was built with.
   *
   * The race: worker A failed first and healed itself (it learned the real
   * window 16384). Worker B failed 34 ms LATER on the SAME stale 32768 host ⇒
   * `learnNewNCtx` saw `prev === 16384 === learned` ⇒ `isNew === false` ⇒ B
   * was killed instead of healed. The learned value is NOT enough: each
   * executor must compare it with the window ITS OWN host was built with.
   */
  private builtNCtx: number | undefined;
  /** The executor already rebuilt itself once (a second overflow is rethrown). */
  private selfHealed = false;

  constructor(
    private readonly req: PeerSessionRequest,
    private readonly withContext: (req: PeerSessionRequest) => PeerSessionRequest,
    host: SessionHost,
  ) {
    this.host = host;
    this.builtNCtx = this.withContext(this.req).nCtxDetected;
  }

  /** SA4E-445 D1: the dispatch loop aborts the worker when it is stopped
   *  (watchdog timeout / user cancel) — the abort must reach the REAL
   *  session host, not just the promise. */
  async abort(): Promise<void> {
    try { await this.host.abort(); } catch { /* best-effort — the stop flag is the guarantee */ }
  }

  /** SA4E-445: forward the tool-event callback so peer/worker turns emit the
   * same live tool activity the user path emits (chat:toolCall rendering). */
  /**
   * SA4E-445 PHẦN 9 (CC4) — the fail-open LLM of the REAL host.
   *
   * The worker loop uses it for the compaction digest (RUN-LOG #43/#44).
   * Undefined when the provider cannot be resolved → the digest uses the
   * deterministic heuristic (fail-open).
   */
  get compactLlm(): SessionHostLlm | undefined {
    return this.host.compactLlm;
  }

  /** SA4E-454 dot 8.5 Muc 3: the REAL deep compaction of the worker session. */
  async compact(customInstructions?: string): Promise<{ summary?: string; tokensBefore?: number; tokensAfter?: number }> {
    if (!this.host.compact) return {};
    return await this.host.compact(customInstructions);
  }

  async promptTurn(
    text: string,
    opts?: SessionTurnOptions,
    onToolEvent?: (e: ToolLiveEvent) => void,
    onThinking?: (text: string) => void,
  ): Promise<SessionTurnResult> {
    try {
      return await this.host.promptTurn(text, undefined, onToolEvent, onThinking, opts);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      // SA4E-454 dot 8.7.14: a TRANSIENT failure (429 / timeout / network /
      // 5xx) retries THIS prompt call in place — the session host keeps the
      // steps already done, so a recovered call CONTINUES the turn (OpenCode
      // semantics) instead of re-running it from the start. Overflow still
      // goes to the self-heal below.
      if (isTransientText(raw)) {
        return await this.retryTransientPrompt(err, { text, opts, onToolEvent, onThinking });
      }
      return await this.retryAfterSelfHeal(err, { text, opts, onToolEvent, onThinking });
    }
  }

  /**
   * SA4E-454 dot 8.7.14 — the LLM-CALL-level transient retry (aligns OpenCode
   * `packages/core/src/model-retry.ts`: 10 retries, exponential 2s capped
   * 10s/gap, Retry-After honored). The SAME host retries the CURRENT prompt —
   * prior steps' history lives in the SDK session. A stop/cancel during the
   * wait aborts immediately; after the retries the error surfaces tagged
   * (RATE_LIMITED / TRANSIENT_ERROR) with the retry statistics.
   */
  private async retryTransientPrompt(err: unknown, call: PeerTurnCall): Promise<SessionTurnResult> {
    // SA4E-454: track the LATEST transient error so each retry reads the newest
    // Retry-After and an exhausted allowance reports the most recent cause.
    let lastErr = err instanceof Error ? err.message : String(err);
    const tag = transientTagOf(lastErr);
    let waitedMs = 0;
    for (let attempt = 0; ; attempt++) {
      if (attempt >= PEER_MAX_429_RETRIES) {
        throw transientExhaustedError(tag, lastErr, attempt, PEER_MAX_429_RETRIES, waitedMs);
      }
      waitedMs += await this.transientGap(lastErr, attempt, call);
      try {
        return await this.host.promptTurn(call.text, undefined, call.onToolEvent, call.onThinking, call.opts);
      } catch (retryErr) {
        const msg = retryErr instanceof Error ? retryErr.message : String(retryErr);
        if (!isTransientText(msg)) throw retryErr;
        lastErr = msg; // read the newest Retry-After on the next gap
      }
    }
  }

  /** The stop/cancel error of an interrupted transient wait. */
  private transientAbortError(): Error {
    return isPeerCancelled(this.req.tabId)
      ? new Error('WORKER_CANCELLED: worker cancelled by user')
      : new Error(`WORKER_TIMEOUT: worker ${this.req.tabId} stopped`);
  }

  /**
   * SA4E-454: sleep `delayMs` in 250ms chunks, checking stop/cancel EVERY chunk
   * so a Cancel/Stop escapes within ≤250ms — critical when the backoff reaches
   * 64–180s (a single setTimeout would freeze the worker for the whole gap).
   */
  private async sleepTransientGap(delayMs: number): Promise<void> {
    let waited = 0;
    while (waited < delayMs) {
      if (isPeerStopped(this.req.tabId) || isPeerCancelled(this.req.tabId)) throw this.transientAbortError();
      const chunk = Math.min(250, delayMs - waited);
      await new Promise((resolve) => setTimeout(resolve, chunk));
      waited += chunk;
    }
  }

  /** One backoff gap: the stop-guard, the visible notice, the cancel-aware sleep. */
  private async transientGap(raw: string, attempt: number, call: PeerTurnCall): Promise<number> {
    if (isPeerStopped(this.req.tabId) || isPeerCancelled(this.req.tabId)) throw this.transientAbortError();
    const delayMs = peer429DelayMs(raw, attempt);
    const notice = `[transient provider error — waiting ${Math.round(delayMs / 1000)}s before retry ${attempt + 1}/${PEER_MAX_429_RETRIES}]\n`;
    try { call.onThinking?.(notice); } catch { /* the notice must never break the retry */ }
    debugLog(`[SessionGateway] ${this.req.tabId}: transient error — waiting ${delayMs}ms before retry ${attempt + 1}/${PEER_MAX_429_RETRIES}`);
    await this.sleepTransientGap(delayMs);
    return delayMs;
  }

  /**
   * SA4E-445 self-heal: rebuild the host with the learned REAL window and retry ONCE.
   *
   * The rebuild is allowed when the learned window is NEW **or** when it is
   * SMALLER than the window this executor's host was built with (the live
   * race: B's host was 32768, the learned window was 16384 — B must heal too).
   * After the rebuild the executor heals ONCE: a second overflow is rethrown
   * (the delegation retry round owns it — never an endless rebuild loop).
   */
  private async retryAfterSelfHeal(
    err: unknown,
    call: PeerTurnCall,
  ): Promise<SessionTurnResult> {
    const raw = err instanceof Error ? err.message : String(err);
    const { learned, isNew } = learnNewNCtx(this.req, raw);
    const canHeal = learned !== undefined
      && !this.selfHealed
      && (isNew || this.builtNCtx === undefined || learned < this.builtNCtx);
    if (!canHeal) throw err;
    // SA4E-445 self-heal: a worker overflowed on a stale/wrong window
    // (provider registry says 32K/16K, the server enforces 8960). Evict the
    // oversized host, rebuild with the learned REAL window — the budget
    // gate then shrinks the static share so the SAME prompt fits — and
    // retry ONCE in place. A worker no longer has to die and wait for a
    // delegation retry round just because its first window guess was wrong.
    this.selfHealed = true;
    this.builtNCtx = learned;
    evictSessionHost(this.req.workspaceRoot, this.req.tabId);
    debugLog(`[SessionGateway] self-heal ${this.req.tabId}: learned real nCtx=${learned} — rebuild+retry once`);
    this.host = await ensureSessionHost(this.withContext(this.req));
    return await this.host.promptTurn(call.text, undefined, call.onToolEvent, call.onThinking, call.opts);
  }
}
