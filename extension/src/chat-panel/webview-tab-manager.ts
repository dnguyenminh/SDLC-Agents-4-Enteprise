/**
 * SA4E-445 — production PeerTabManager backed by the WEBVIEW.
 *
 * Previously `setPeerTabManager()` was never called in production, so
 * `peer_spawn_tab` / `peer_spawn_parallel` created a PEER REGISTRY entry but
 * NO UI tab. This manager bridges the peer tool seam to the webview:
 *   createTab → postMessage({ type: 'chat:createTab' }) → tabStore.addTab
 *   closeTab  → postMessage({ type: 'chat:closeTab' })
 *
 * The tab id is generated HERE (host-side) so the peer registry and the webview
 * agree on the same id.
 */
import { v4 as uuidv4 } from 'uuid';
import type { PeerTabManager, PeerSpawnedTab, SpawnTabOptions } from '../pi-workflow/peer/tab-types.js';
import { setPeerTabManager } from '../pi-workflow/peer/runtime.js';

export type WebviewSender = (msg: unknown) => void;

/** Build a webview-backed PeerTabManager (pure — no global side effect). */
/** The chat:createTab payload (title/role/model/parent/round/verifier). */
function buildCreatePayload(tabId: string, opts?: SpawnTabOptions): Record<string, unknown> {
  return {
    tabId,
    title: opts?.title ?? opts?.role,
    role: opts?.role,
    model: opts?.model,
    // SA4E-445: parent (caller) tab — drives the parent↔child nav links.
    ...(opts?.parentTabId ? { parentTabId: opts.parentTabId } : {}),
    // SA4E-454 dot 8.1 Muc 3: round/verifier drive the Left Subagent Rail.
    ...(typeof opts?.round === 'number' ? { round: opts.round } : {}),
    ...(opts?.isVerifier ? { isVerifier: true } : {}),
  };
}

/** The PeerSpawnedTab result of createTab (same fields as the payload). */
function toSpawnedTab(tabId: string, opts?: SpawnTabOptions): PeerSpawnedTab {
  return {
    tabId,
    role: opts?.role ?? '',
    title: opts?.title,
    model: opts?.model,
    headless: opts?.headless,
    ...(opts?.parentTabId ? { parentTabId: opts.parentTabId } : {}),
    ...(typeof opts?.round === 'number' ? { round: opts.round } : {}),
    ...(opts?.isVerifier ? { isVerifier: true } : {}),
  };
}

export function createWebviewTabManager(send: WebviewSender): PeerTabManager {
  return {
    createTab: (opts?: SpawnTabOptions): PeerSpawnedTab => {
      const tabId = uuidv4();
      // SA4E-445: headless workers (peer_spawn_parallel default, auto-delegate)
      // must NOT create a UI tab — only visible tabs (headless:false) do.
      if (!opts?.headless) {
        send({ type: 'chat:createTab', payload: buildCreatePayload(tabId, opts) });
      }
      return toSpawnedTab(tabId, opts);
    },
    closeTab: (tabId: string): void => {
      send({ type: 'chat:closeTab', payload: { tabId } });
    },
    notifyTabCreated: () => undefined,
    notifyTabClosed: () => undefined,
  };
}

/** Build + install the webview-backed PeerTabManager as the process-wide one. */
export function wireWebviewTabManager(send: WebviewSender): PeerTabManager {
  const manager = createWebviewTabManager(send);
  setPeerTabManager(manager);
  return manager;
}
