/**
 * SA4E-369 / SA4E-401 — Peer tab management interfaces for peer_spawn_tab and peer_close_tab.
 * Enables autonomous sub-agent tab spawning, context isolation, capability routing, and tab lifecycle cleanup.
 */
import type { ModelCapability } from './model-capability-router.js';

export interface SpawnTabOptions {
  role: string;
  title?: string;
  task?: string;
  model?: string;
  requiredCapability?: ModelCapability;
  async?: boolean;
  headless?: boolean;
  /** SA4E-445 P2 (§11.9): read-only review worker (no write/edit/shell). */
  readOnly?: boolean;
  /** SA4E-445: the tab that spawned this one — drives the parent↔child nav links. */
  parentTabId?: string;
  /** SA4E-454 dot 8.1 Muc 3: delegation round (drives the Left Subagent Rail groups). */
  round?: number;
  /** SA4E-454 dot 8.1 Muc 3: verifier worker (round-2 label on the rail). */
  isVerifier?: boolean;
}

export interface ParallelWorkerConfig {
  role: string;
  task: string;
  title?: string;
  headless?: boolean;
  timeoutMs?: number;
  model?: string;
  requiredCapability?: ModelCapability;
  /** SA4E-445 P2 (§11.9): read-only review worker (no write/edit/shell). */
  readOnly?: boolean;
}

export interface PeerSpawnedTab {
  tabId: string;
  title?: string;
  role: string;
  model?: string;
  headless?: boolean;
  /** SA4E-445: the parent (caller) tab id — propagated to the webview for nav links. */
  parentTabId?: string;
  /** SA4E-454 dot 8.1 Muc 3: delegation round + verifier flag (forwarded to chat:createTab). */
  round?: number;
  isVerifier?: boolean;
}

export interface PeerTabManager {
  createTab(opts?: SpawnTabOptions): Promise<PeerSpawnedTab> | PeerSpawnedTab;
  closeTab(tabId: string): Promise<void> | void;
  notifyTabCreated?(tab: PeerSpawnedTab): void;
  notifyTabClosed?(tabId: string): void;
}
