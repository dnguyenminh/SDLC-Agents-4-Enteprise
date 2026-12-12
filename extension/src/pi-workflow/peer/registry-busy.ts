/**
 * Group C — the ref-counted BUSY state of the PeerRegistry.
 *
 * Extracted from registry.ts (the ≤200-line budget). The busy state has TWO
 * sources: the ref-counted tokens (`acquireBusy`) and the legacy mark
 * (`setStatus('busy')`). The registry owns the `status` field; this module
 * owns the bookkeeping that decides it.
 */

/** Why a tab is busy (diagnostics only). */
export type BusyReason = 'peer-turn' | 'user-turn';

/** The busy bookkeeping of the registry (the tokens + the legacy mark). */
export class BusyTracker {
  private readonly tokens = new Map<string, Map<symbol, string>>();
  private readonly legacy = new Set<string>();

  /** Ref-counted busy. Returns an idempotent release. */
  acquire(tabId: string, reason: BusyReason): () => void {
    const token = Symbol(reason);
    const set = this.tokens.get(tabId) ?? new Map<symbol, string>();
    set.set(token, reason);
    this.tokens.set(tabId, set);
    return () => this.release(tabId, token);
  }

  /** Release ONE token (idempotent). */
  private release(tabId: string, token: symbol): void {
    const set = this.tokens.get(tabId);
    if (!set?.delete(token)) return;
    if (set.size === 0) this.tokens.delete(tabId);
  }

  /** The legacy mark (`setStatus('busy')`). */
  markLegacy(tabId: string, busy: boolean): void {
    if (busy) this.legacy.add(tabId);
    else this.legacy.delete(tabId);
  }

  /** A token-less re-register clears the legacy mark; a busy one keeps it. */
  clearLegacyIfIdle(tabId: string): void {
    if ((this.tokens.get(tabId)?.size ?? 0) === 0) this.legacy.delete(tabId);
  }

  /** True when the tab is busy (a token or the legacy mark). */
  isBusy(tabId: string): boolean {
    return (this.tokens.get(tabId)?.size ?? 0) > 0 || this.legacy.has(tabId);
  }

  /** The busy reasons of a tab (diagnostics only). */
  reasons(tabId: string): string[] {
    const out = [...(this.tokens.get(tabId)?.values() ?? [])];
    if (this.legacy.has(tabId)) out.push('legacy');
    return out;
  }

  /** Forget the tab (it was deregistered). */
  forget(tabId: string): void {
    this.tokens.delete(tabId);
    this.legacy.delete(tabId);
  }
}
