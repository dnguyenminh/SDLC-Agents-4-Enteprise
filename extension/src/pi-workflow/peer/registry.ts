/**
 * SA4E-369 — PeerRegistry (D3, SEC-08): the single source of truth for tab
 * identity + session-creation inputs. In-memory Map only (BR-12); no locks
 * (C-6 single-threaded host). Invariants: I-1 idempotent register, I-3
 * update-then-emit, I-4 deep-copy snapshots.
 *
 * Group C: `status` is derived. Busy reasons are ref-counted tokens
 * (`acquireBusy`) plus a legacy mark (`setStatus('busy')`); the private
 * `recompute` is the ONLY writer of `status` and `busySince`.
 */
import type { PeerInfo, PeerRegistryEntry, PeerRegistryRegistration, PeerStatus } from './types.js';
import { detectedNCtxForModel } from './registry-context.js';
import { buildPeerIdentityView, buildPeerStateView } from './registry-views.js';
import { BusyTracker, type BusyReason } from './registry-busy.js';
import { resolveTabId } from './registry-resolve.js';
import type { PeerIdentityView, PeerStateView } from './registry-views.js';

export type { PeerIdentityView, PeerStateView } from './registry-views.js';
export type { BusyReason } from './registry-busy.js';

/** Upper bound on remembered closed tab ids. */
const MAX_TOMBSTONES = 1000;

export class PeerRegistry {
  private readonly entries = new Map<string, PeerRegistryEntry>();
  /** SA4E-445 tombstones of closed tabs (bounded FIFO); only `revive` lifts one. */
  private readonly closed = new Set<string>();
  /** Group C: the ref-counted busy tokens + the legacy mark. */
  private readonly busy = new BusyTracker();
  /** Wired by PeerBus — fired AFTER the Map mutation (I-3). */
  onRegistered?: (entry: PeerRegistryEntry) => void;
  onDeregistered?: (tabId: string) => void;

  /** I-1: re-register on the same id is an idempotent in-place update; returns a deep copy. */
  register(tabId: string, info: PeerRegistryRegistration): PeerRegistryEntry {
    if (this.closed.has(tabId)) return this.detachedCopy(tabId, info);
    const existing = this.entries.get(tabId);
    if (existing) this.applyReRegister(existing, info);
    else this.entries.set(tabId, this.createEntry(tabId, info));
    this.recompute(tabId);
    const entry = this.entries.get(tabId)!;
    if (!existing) this.onRegistered?.(structuredClone(entry));
    return structuredClone(entry);
  }

  /** Closed tab: nothing stored, no event; callers keep working with a detached copy. */
  private detachedCopy(tabId: string, info: PeerRegistryRegistration): PeerRegistryEntry {
    const now = new Date().toISOString();
    return { ...structuredClone(info), tabId, registeredAt: now, lastActivityAt: now, status: info.status ?? 'idle' };
  }

  private createEntry(tabId: string, info: PeerRegistryRegistration): PeerRegistryEntry {
    const now = new Date().toISOString();
    if (info.status === 'busy') this.busy.markLegacy(tabId, true);
    return { ...structuredClone(info), tabId, registeredAt: now, lastActivityAt: now, status: info.status ?? 'idle' };
  }

  /** Never copies status/busySince; raises legacy busy, clears only a token-less legacy mark. */
  private applyReRegister(existing: PeerRegistryEntry, info: PeerRegistryRegistration): void {
    const { status, busySince: _ignored, ...rest } = structuredClone(info);
    if (status === 'busy') this.busy.markLegacy(existing.tabId, true);
    else this.busy.clearLegacyIfIdle(existing.tabId);
    Object.assign(existing, rest, {
      tabId: existing.tabId,
      registeredAt: existing.registeredAt,
      lastActivityAt: existing.lastActivityAt,
    });
  }

  /** The ONLY writer of `status` and `busySince`. */
  private recompute(tabId: string): void {
    const e = this.entries.get(tabId);
    if (!e) return;
    const busy = this.busy.isBusy(tabId);
    const was = e.status === 'busy';
    e.status = busy ? 'busy' : 'idle';
    if (busy && !was) e.busySince = new Date().toISOString();
    if (!busy) delete e.busySince;
  }

  /** Ref-counted busy. Returns an idempotent release. No-op on a tombstoned tab. */
  acquireBusy(tabId: string, reason: BusyReason): () => void {
    if (this.closed.has(tabId)) return () => undefined;
    const release = this.busy.acquire(tabId, reason);
    this.recompute(tabId);
    return () => { release(); this.recompute(tabId); };
  }

  /** I-8 entry point + I-3: Map.delete BEFORE the deregistered hook fires. */
  deregister(tabId: string): void {
    this.markClosed(tabId);
    this.busy.forget(tabId);
    if (!this.entries.delete(tabId)) return;
    this.onDeregistered?.(tabId);
  }

  /** Tombstone a closed tab id (bounded FIFO, MAX_TOMBSTONES). */
  markClosed(tabId: string): void {
    this.closed.delete(tabId);
    this.closed.add(tabId);
    if (this.closed.size > MAX_TOMBSTONES) {
      const oldest = this.closed.values().next().value;
      if (oldest !== undefined) this.closed.delete(oldest);
    }
  }
  /** Authoritative reopen (webview shows the tab un-archived): lift the tombstone. */
  revive(tabId: string): void {
    this.closed.delete(tabId);
  }
  isClosed(tabId: string): boolean {
    return this.closed.has(tabId);
  }
  /** Ids currently registered (for webview reconcile). */
  ids(): string[] {
    return Array.from(this.entries.keys());
  }
  childrenOf(parentTabId: string): PeerRegistryEntry[] {
    return Array.from(this.entries.values()).filter((e) => e.parentTabId === parentTabId).map((e) => structuredClone(e));
  }
  /** Legacy flip (no event). Production code uses `acquireBusy`; this never cancels a token. */
  setStatus(tabId: string, status: PeerStatus): void {
    this.busy.markLegacy(tabId, status === 'busy');
    this.recompute(tabId);
  }

  /** lastActivityAt refresh on each inbound turn start (§4.2). */
  touchActivity(tabId: string): void {
    const entry = this.entries.get(tabId);
    if (entry) entry.lastActivityAt = new Date().toISOString();
  }

  has(tabId: string): boolean {
    return this.entries.has(tabId);
  }

  /**
   * SA4E-445 AA4 — resolve an EXACT tab id OR a unique >= 8-char prefix
   * (the short id the coordinator reads from the findings index).
   */
  resolveTabId(idOrPrefix: string): string | undefined {
    return resolveTabId(this.entries.keys(), idOrPrefix);
  }

  /** I-4 + SEC-08: deep copy — the ONLY source dispatch reads for session inputs. */
  getEntry(tabId: string): PeerRegistryEntry | undefined {
    const entry = this.entries.get(tabId);
    return entry ? structuredClone(entry) : undefined;
  }

  /** Cheap state read for admission (primitives only, no clone). */
  peekState(tabId: string): PeerStateView | undefined {
    const e = this.entries.get(tabId);
    if (!e) return undefined;
    return buildPeerStateView(e, this.busy.reasons(tabId), Date.now());
  }

  /** Cheap identity read for admission (primitives only, no clone). */
  peekIdentity(tabId: string): PeerIdentityView | undefined {
    const e = this.entries.get(tabId);
    if (!e) return undefined;
    return buildPeerIdentityView(e);
  }

  /**
   * SA4E-445 / A8 — the detected context window of a tab that runs `model`.
   * (The rule lives in registry-context.ts — the registry file stays small.)
   */
  detectedNCtxForModel(model: string): number | undefined {
    return detectedNCtxForModel(this.entries.values(), model);
  }

  /** peer_list snapshot: deep copies + self flag relative to the caller (I-4). */
  snapshot(callerTabId: string): PeerInfo[] {
    return Array.from(this.entries.values()).map((entry) => ({
      tabId: entry.tabId,
      agentName: entry.agentName,
      role: entry.role,
      capabilities: [...entry.capabilities],
      // SA4E-391: surface the capability blurb so peers choose the right one.
      ...(entry.advertise ? { advertise: entry.advertise } : {}),
      model: entry.model,
      status: entry.status,
      self: entry.tabId === callerTabId,
    }));
  }

  /** Test/diagnostic accessor — count only, no entries escape. */
  get size(): number {
    return this.entries.size;
  }

  /** SA4E-445 fix #6: find an IDLE child tab by role and parentTabId for reuse. */
  findIdleChild(parentTabId: string, role: string): PeerRegistryEntry | undefined {
    for (const entry of this.entries.values()) {
      if (entry.parentTabId === parentTabId && entry.role === role && entry.status === 'idle') {
        return structuredClone(entry);
      }
    }
    return undefined;
  }
}
