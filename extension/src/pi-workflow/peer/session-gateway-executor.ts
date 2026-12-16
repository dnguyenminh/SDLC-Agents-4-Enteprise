/**
 * SA4E-369/445 — the peer session executor: it narrows the REAL session host
 * to the peer seam, forwards the abort and retries ONCE after a self-heal
 * rebuild when the provider overflows.
 */
import { ensureSessionHost, evictSessionHost } from '../session-host/registry.js';
import { debugLog } from '../../debug-logger.js';
import { learnNewNCtx } from './session-gateway-state.js';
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
      return await this.retryAfterSelfHeal(err, { text, opts, onToolEvent, onThinking });
    }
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
